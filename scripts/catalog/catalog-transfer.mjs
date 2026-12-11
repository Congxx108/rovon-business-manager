import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export const catalogBuckets = {
  products: 'catalog-product-images',
  templates: 'catalog-template-assets',
};
const roles = ['assistant', 'admin', 'owner'];
const tables = ['catalog_staff', 'products', 'catalog_settings', 'factory_products', 'factory_sku_ledger'];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const objectKey = (bucket, name) => bucket + '\0' + name;

function resolveStaff(snapshot, approval) {
  const source = new Map(snapshot.rows.profiles.map(profile => [profile.id, profile]));
  assert.equal(source.size, snapshot.accounts.length, 'Staff mapping must cover the source profiles');
  assert.equal(new Set(snapshot.accounts.map(account => account.source_id)).size, source.size, 'Repeated source account in the mapping');
  const confirmed = new Map(snapshot.accounts.filter(a => a.user_id).map(a => [a.user_id, a.email]));
  if (approval) {
    assert.ok(confirmed.has(approval.ownerBusinessUserId), 'The approved owner must match a confirmed business account');
    assert.ok(snapshot.accounts.some(a => a.source_id === approval.ownerSourceId && a.role === 'owner' && a.active && !a.user_id),
      'The approved source profile must be an unmatched active owner');
  }
  const groups = new Map();
  for (const account of snapshot.accounts) {
    const row = source.get(account.source_id);
    assert.ok(row && row.active === account.active && row.role === account.role && roles.includes(account.role));
    const userId = account.source_id === approval?.ownerSourceId ? approval.ownerBusinessUserId : account.user_id;
    if (!userId) {
      assert.ok(!account.active, 'An active catalog account needs an approved business identity');
      continue;
    }
    const group = groups.get(userId) || [];
    group.push(account);
    groups.set(userId, group);
  }
  return [...groups].map(([userId, group]) => {
    assert.ok(group.length === 1 || group.some(a => a.source_id === approval?.ownerSourceId),
      'Multiple source profiles require an explicit owner assignment');
    group.sort((a, b) => Number(b.active) - Number(a.active) || roles.indexOf(b.role) - roles.indexOf(a.role));
    const record = source.get(group[0].source_id);
    return {
      user_id: userId, source_profile_ids: group.map(a => a.source_id),
      email: confirmed.get(userId), role: record.role, active: record.active,
      full_name: record.full_name, created_at: record.created_at, updated_at: record.updated_at,
    };
  });
}

export function planCatalogSnapshot(snapshot, target, approval) {
  assert.equal(snapshot.version, 1, 'Unknown snapshot format');
  const url = new URL(target);
  assert.equal(url.origin, target, 'Supply the target origin without a path');
  assert.notEqual(target, snapshot.catalog.origin, 'The catalog source cannot be the target');
  assert.ok((url.hostname === '127.0.0.1' && url.protocol === 'http:') ||
    target === 'https://' + snapshot.businessRef + '.supabase.co', 'Target must be the rehearsing server or the reviewed business project');

  const bucketMap = new Map(Object.entries(snapshot.catalog.buckets).map(([kind, name]) => [name, catalogBuckets[kind]]));
  const objects = new Map(snapshot.objects.map(object => [objectKey(object.bucket, object.name), object]));
  assert.equal(objects.size, snapshot.objects.length, 'Duplicate storage keys in the snapshot');
  const files = snapshot.objects.map(source => {
    assert.ok(bucketMap.has(source.bucket), 'Unknown source bucket in the snapshot');
    assert.match(source.file, /^[a-f0-9]{64}$/);
    assert.match(source.sha256, /^[a-f0-9]{64}$/);
    return { ...source, sourceBucket: source.bucket, bucket: bucketMap.get(source.bucket) };
  });
  const missingArchived = new Set();
  const prefix = snapshot.catalog.origin + '/storage/v1/object/public/';
  function rewrite(value, allowArchivedAbsence = false) {
    if (Array.isArray(value)) return value.map(item => rewrite(item, allowArchivedAbsence));
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rewrite(item, allowArchivedAbsence)]));
    }
    if (typeof value !== 'string' || !value.startsWith(prefix)) return value;
    const rest = value.slice(prefix.length);
    const slash = rest.indexOf('/');
    const bucket = rest.slice(0, slash);
    const suffix = rest.slice(slash + 1);
    const key = decodeURIComponent(suffix.split(/[?#]/, 1)[0]);
    assert.ok(slash > 0 && bucketMap.has(bucket), 'Unknown bucket in a catalog file reference');
    if (!objects.has(objectKey(bucket, key))) {
      assert.ok(allowArchivedAbsence, 'A current catalog product or setting references a missing object');
      missingArchived.add(objectKey(bucket, key));
    }
    return target + '/storage/v1/object/public/' + bucketMap.get(bucket) + '/' + suffix;
  }

  const taxonomy = snapshot.rows.catalog_settings.find(row => row.id === 'factory:taxonomy');
  assert.ok(taxonomy, 'Missing factory taxonomy snapshot');
  for (const material of taxonomy.settings.registry.materials) {
    if (material.texture?.type !== 'custom') continue;
    for (const [id, file] of [[material.texture.id, 'swatch.png'], [material.texture.sourceId, 'source.jpg']]) {
      assert.ok(objects.has(objectKey(snapshot.catalog.buckets.products, 'factory/textures/' + id + '/' + file)),
        'A configured custom texture references a missing file');
    }
  }
  const rows = {
    catalog_staff: resolveStaff(snapshot, approval),
    products: snapshot.rows.products.map(row => rewrite(row, row.deleted_at !== null)),
    catalog_settings: snapshot.rows.catalog_settings.map(row => rewrite(row)),
    factory_products: snapshot.rows.factory_products.map(row => rewrite(row)),
    factory_sku_ledger: snapshot.rows.factory_sku_ledger,
  };
  return { rows, files, missingArchivedReferences: missingArchived.size };
}

export async function copyCatalogObjects(sourceDir, targetDir, files) {
  const directory = path.join(targetDir, 'objects');
  await mkdir(directory, { recursive: true });
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(10, files.length) }, async () => {
    for (let index; (index = cursor++) < files.length;) {
      const file = files[index];
      const source = path.join(sourceDir, 'objects', file.file);
      const target = path.join(directory, file.file);
      try { await copyFile(source, target, constants.COPYFILE_EXCL); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      const bytes = await readFile(target);
      assert.ok(bytes.length === file.size && digest(bytes) === file.sha256, 'A copied object differs from its snapshot');
    }
  }));
}

export function catalogImportSql(plan) {
  const payload = Buffer.from(JSON.stringify(plan.rows)).toString('base64');
  const createStages = tables.map(table => [
    'create temp table staged_' + table + ' on commit drop as',
    "select * from jsonb_populate_recordset(null::public." + table + ", (select data->'" + table + "' from catalog_import_payload));",
  ].join('\n')).join('\n');
  const hasData = tables.map(table => 'exists (select 1 from public.' + table + ')').join(' or\n     ');
  const differs = tables.map(table =>
    'exists ((select * from public.' + table + ' except all select * from staged_' + table + ') union all ' +
    '(select * from staged_' + table + ' except all select * from public.' + table + '))').join(' or\n       ');
  const inserts = tables.map(table => 'insert into public.' + table + ' select * from staged_' + table + ';').join('\n  ');
  return [
    '-- Load the checked snapshot into a prepared, empty catalog. Keep this file private.',
    'begin;',
    "set local timezone = 'UTC';",
    'lock table ' + tables.map(table => 'public.' + table).join(', ') + ' in share row exclusive mode;',
    'create temp table catalog_import_payload(data jsonb not null) on commit drop;',
    "insert into catalog_import_payload values (convert_from(decode('" + payload + "','base64'),'UTF8')::jsonb);",
    createStages,
    'do $$',
    'begin',
    '  if ' + hasData + ' then',
    '    if ' + differs + ' then',
    "      raise exception 'Target catalog differs from the snapshot; no records were overwritten';",
    '    end if;',
    '    return;',
    '  end if;',
    '  if exists (select 1 from staged_factory_products p where p.data->\'numbered\' = \'true\'::jsonb and not exists (',
    '    select 1 from staged_factory_sku_ledger l where l.product_id = p.id and l.sku = p.sku and',
    '      l.category = p.category and l.released_at is null',
    '  )) then',
    "    raise exception 'A numbered product is missing its active ledger entry';",
    '  end if;',
    '  -- Historical rows already contain assigned numbers and confirmed timestamps.',
    '  alter table public.factory_products disable trigger user;',
    '  alter table public.catalog_settings disable trigger user;',
    '  ' + inserts,
    '  alter table public.factory_products enable trigger user;',
    '  alter table public.catalog_settings enable trigger user;',
    'end $$;',
    'commit;',
    '',
  ].join('\n');
}
