import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs, parseEnv } from 'node:util';

const { values: args } = parseArgs({ options: {
  'catalog-env': { type: 'string' }, 'business-env': { type: 'string' },
  'expect-catalog': { type: 'string' }, 'expect-business': { type: 'string' },
  'output-parent': { type: 'string' },
} });
const pageSize = 500;
const tables = { profiles: 'id', products: 'id', catalog_settings: 'id', factory_products: 'id', factory_sku_ledger: 'entry_id' };
const fingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const hashBytes = bytes => createHash('sha256').update(bytes).digest('hex');
const outputParent = args['output-parent'];
const outputRelative = outputParent ? path.relative(process.cwd(), outputParent) : '';
if (!outputParent || !path.isAbsolute(outputParent) ||
    (!path.isAbsolute(outputRelative) && outputRelative.split(path.sep)[0] !== '..')) {
  throw new Error('Choose an existing absolute output directory outside the checkout.');
}

async function sourceClient(file, expected, canReadStorage) {
  if (!file || !/^[a-z0-9]{20}$/.test(expected || '')) throw new Error('Each source needs an explicit project ref and environment file.');
  const env = parseEnv(await readFile(file, 'utf8'));
  const origin = new URL(env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL);
  if (origin.origin !== 'https://' + expected + '.supabase.co' || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('The environment project does not match the expected source ref.');
  }
  const client = createClient(origin.origin, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch(input, init = {}) {
      const url = new URL(input);
      const method = init.method || 'GET';
      const listing = canReadStorage && method === 'POST' && /^\/storage\/v1\/object\/list\/[^/]+$/.test(url.pathname);
      if (url.origin !== origin.origin || (method !== 'GET' && !listing)) {
        throw new Error('Blocked a request outside the read-only snapshot operations.');
      }
      return fetch(input, { ...init, redirect: 'error', signal: init.signal ?? AbortSignal.timeout(40000) });
    } },
  });
  return { client, origin: origin.origin, ref: expected, buckets: {
    products: env.SUPABASE_PRODUCTS_BUCKET || 'product-images',
    templates: env.SUPABASE_TEMPLATES_BUCKET || 'catalog-assets',
  } };
}

function checked(result, operation) {
  if (result.error) throw new Error(operation + ' failed (' + (result.error.code || result.error.status || 'API') + ').');
  return result.data;
}

async function readRows(client, table, key) {
  const all = [];
  for (let offset = 0; ; offset += pageSize) {
    const chunk = checked(await client.from(table).select('*').order(key).range(offset, offset + pageSize - 1), table);
    all.push(...chunk);
    if (chunk.length < pageSize) return all;
  }
}

async function scanBucket(client, bucket) {
  const paths = [];
  const prefixes = [''];
  for (const prefix of prefixes) {
    for (let offset = 0; ; offset += pageSize) {
      const rows = checked(await client.storage.from(bucket).list(prefix, {
        limit: pageSize, offset, sortBy: { column: 'name', order: 'asc' },
      }), 'List catalog Storage');
      for (const entry of rows) {
        const name = prefix ? prefix + '/' + entry.name : entry.name;
        if (!entry.id && !entry.metadata) prefixes.push(name);
        else paths.push({
          bucket, name, objectId: entry.id, updatedAt: entry.updated_at,
          size: entry.metadata?.size ?? null, mime: entry.metadata?.mimetype ?? 'application/octet-stream',
          etag: entry.metadata?.eTag ?? null,
        });
      }
      if (rows.length < pageSize) break;
    }
  }
  return paths.sort((a, b) => a.name.localeCompare(b.name));
}

async function staffMapping(client, profiles) {
  const members = [];
  for (let page = 1; ; page++) {
    const { users } = checked(await client.auth.admin.listUsers({ page, perPage: 200 }), 'Read business account identifiers');
    for (const user of users) if (user.email && user.email_confirmed_at) {
      members.push({ id: user.id, email: user.email.trim().toLowerCase() });
    }
    if (users.length < 200) break;
  }
  const seenSource = new Set();
  return profiles.map(profile => {
    const email = profile.email.trim().toLowerCase();
    if (seenSource.has(email)) throw new Error('Repeated normalized email in the catalog staff list.');
    seenSource.add(email);
    const matches = members.filter(member => member.email === email);
    return { source_id: profile.id, user_id: matches.length === 1 ? matches[0].id : null,
      email, role: profile.role, active: profile.active };
  });
}

const catalog = await sourceClient(args['catalog-env'], args['expect-catalog'], true);
const business = await sourceClient(args['business-env'], args['expect-business'], false);
if (catalog.ref === business.ref) throw new Error('Expected two distinct source projects for this transition.');
const tableRows = async () => Object.fromEntries(await Promise.all(Object.entries(tables)
  .map(async ([table, key]) => [table, await readRows(catalog.client, table, key)])));
const listObjects = async () => (await Promise.all(Object.values(catalog.buckets)
  .map(bucket => scanBucket(catalog.client, bucket)))).flat();
const [rows, inventory] = await Promise.all([tableRows(), listObjects()]);
const accounts = await staffMapping(business.client, rows.profiles);
const output = await mkdtemp(path.join(outputParent, 'rovon-catalog-snapshot-'));
const objects = path.join(output, 'objects');
await mkdir(objects);
const downloaded = [];
let cursor = 0;
await Promise.all(Array.from({ length: Math.min(inventory.length, 10) }, async () => {
  for (let i; (i = cursor++) < inventory.length;) {
    const object = inventory[i];
    const blob = checked(await catalog.client.storage.from(object.bucket).download(object.name), 'Download catalog object');
    const bytes = Buffer.from(await blob.arrayBuffer());
    if (object.size !== null && bytes.length !== object.size) throw new Error('A catalog object changed size while reading.');
    const digest = hashBytes(bytes);
    const file = hashBytes(Buffer.from(object.bucket + '\0' + object.name));
    await writeFile(path.join(objects, file), bytes, { flag: 'wx' });
    downloaded[i] = { ...object, size: bytes.length, sha256: digest, file };
  }
}));
const [verifiedRows, verifiedInventory, verifiedAccounts] = await Promise.all([tableRows(), listObjects(), staffMapping(business.client, rows.profiles)]);
if (fingerprint(rows) !== fingerprint(verifiedRows) || fingerprint(inventory) !== fingerprint(verifiedInventory) ||
    fingerprint(accounts) !== fingerprint(verifiedAccounts)) {
  throw new Error('The source changed during the snapshot. Capture a fresh snapshot before loading the target.');
}

const manifest = { version: 1, capturedAt: new Date().toISOString(), catalog: {
  ref: catalog.ref, origin: catalog.origin, buckets: catalog.buckets,
}, businessRef: business.ref, rows, accounts, objects: downloaded };
await writeFile(path.join(output, 'snapshot.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({
  snapshot: output, rows: Object.fromEntries(Object.entries(rows).map(([table, list]) => [table, list.length])),
  objects: downloaded.length, bytes: downloaded.reduce((sum, o) => sum + o.size, 0),
  mappedStaff: accounts.filter(a => a.user_id).length, unmatchedActiveStaff: accounts.filter(a => a.active && !a.user_id).length,
}, null, 2));
