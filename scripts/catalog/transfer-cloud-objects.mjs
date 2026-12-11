import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs, parseEnv } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { catalogBuckets, planCatalogSnapshot } from './catalog-transfer.mjs';

const { values: args } = parseArgs({ options: {
  'snapshot': { type: 'string' },
  'approval': { type: 'string' },
  'business-env': { type: 'string' },
  'expect-business': { type: 'string' },
  'upload': { type: 'boolean' },
} });
const { snapshot: snapshotFile, approval: approvalFile, 'business-env': envFile, 'expect-business': ref } = args;
assert.ok(snapshotFile && approvalFile && envFile && /^[a-z0-9]{20}$/.test(ref || ''), 'Specify a snapshot, approval, business env and expected project ref.');
const [snapshot, approval, env] = await Promise.all([
  readFile(snapshotFile, 'utf8').then(JSON.parse),
  readFile(approvalFile, 'utf8').then(JSON.parse),
  readFile(envFile, 'utf8').then(parseEnv),
]);
const origin = 'https://' + ref + '.supabase.co';
assert.equal(snapshot.businessRef, ref, 'Wrong business project for this snapshot.');
assert.equal(new URL(env.NEXT_PUBLIC_SUPABASE_URL).origin, origin, 'Wrong business credentials for this snapshot.');
assert.ok(env.SUPABASE_SERVICE_ROLE_KEY, 'The business service credential is required.');
const plan = planCatalogSnapshot(snapshot, origin, approval);
const bucketNames = new Set(Object.values(catalogBuckets));
const keyPrefix = '/storage/v1/object/';
const isCatalogObject = pathname => [...bucketNames].some(bucket => pathname.startsWith(keyPrefix + bucket + '/'));
const client = createClient(origin, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch(input, init = {}) {
    const url = new URL(input);
    if (url.origin !== origin || !isCatalogObject(url.pathname) || init.method !== 'POST' || !args.upload ||
        new Headers(init.headers).get('x-upsert') !== 'false') {
      throw new Error('Blocked a request outside the append-only catalog object upload.');
    }
    return fetch(input, { ...init, redirect: 'error', signal: AbortSignal.timeout(30000) });
  } },
});
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function matchesPublicObject(object) {
  const key = object.name.split('/').map(encodeURIComponent).join('/');
  const url = origin + keyPrefix + 'public/' + object.bucket + '/' + key;
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (response.status === 404) return false;
  // The hosted public Storage endpoint also uses this JSON error for missing keys.
  if (response.status === 400) {
    const error = await response.json().catch(() => null);
    if (String(error?.statusCode) === '404' || error?.error === 'not_found') return false;
  }
  assert.ok(response.ok, 'Public Storage returned HTTP ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length === object.size && hash(bytes) === object.sha256, true, 'Existing target object has different bytes.');
  assert.equal(response.headers.get('content-type')?.split(';', 1)[0] === object.mime, true, 'Existing target object has a different content type.');
  return true;
}

let uploaded = 0;
let verified = 0;
let cursor = 0;
await Promise.all(Array.from({ length: Math.min(8, plan.files.length) }, async () => {
  for (let i; (i = cursor++) < plan.files.length;) {
    const object = plan.files[i];
    try {
      const bytes = await readFile(path.join(path.dirname(snapshotFile), 'objects', object.file));
      assert.equal(bytes.length === object.size && hash(bytes) === object.sha256, true, 'Local object differs from the manifest.');
      if (!(await matchesPublicObject(object))) {
        assert.ok(args.upload, 'An expected object is missing.');
        const { error } = await client.storage.from(object.bucket).upload(object.name, bytes, {
          contentType: object.mime, upsert: false,
        });
        // A concurrent upload or a disconnect can leave the object present. Read it back in either case.
        const matched = await matchesPublicObject(object);
        assert.ok(matched, 'The object was not readable after upload (' + (error?.statusCode || error?.status || 'missing') + ').');
        if (!error) uploaded++;
      }
      verified++;
    } catch (error) {
      throw new Error(`Object ${i + 1} in ${object.bucket}: ${error.message}`);
    }
  }
}));
console.log(JSON.stringify({ target: ref, uploaded, verified, bytes: plan.files.reduce((sum, object) => sum + object.size, 0) }));
