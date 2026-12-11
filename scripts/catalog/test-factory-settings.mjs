import { catalogRequest } from "./auth-fixture.mjs";
import { register } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
register('./alias-loader.mjs', import.meta.url);
process.env.CATALOG_DATA_SOURCE = 'local';
const root = await mkdtemp(path.join(os.tmpdir(), 'rovon-settings-cas-'));
process.env.CATALOG_LOCAL_ROOT = root;
await writeFile(path.join(root, 'catalog-settings.json'), JSON.stringify({ exchangeRate: 6.6 }));
const repo = await import('../../src/lib/catalog/factoryRepository.js');
const { PUT } = await import('../../src/app/api/catalog/factory/settings/route.js');
const { POST, DELETE } = await import('../../src/app/api/catalog/factory/images/route.js');
const conflict = error => error.status === 409;
const request = (body, method = 'PUT') => catalogRequest('http://localhost/api/catalog/factory/settings', { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer isolated-local-test' }, body: JSON.stringify(body) });

// Historical settings have no version until their first actual save.
const original = await repo.readFactorySettings();
assert.equal(original.updatedAt, null);
assert.equal((await readdir(root)).includes('factory-settings.json'), false);
const first = await repo.saveFactorySettings({ ...original, moq: '100' });
assert.ok(first.updatedAt);
await assert.rejects(repo.saveFactorySettings({ ...original, email: 'old@example.invalid' }), conflict);
assert.equal((await repo.readFactorySettings()).moq, '100');
assert.equal((await PUT(request({ ...original, email: 'old@example.invalid' }))).status, 409);
const { updatedAt: discarded, ...noVersion } = first;
assert.equal((await PUT(request(noVersion))).status, 409);

// Only one of two submissions based on the same version can win, including Local.
const results = await Promise.allSettled([repo.saveFactorySettings({ ...first, moq: '200' }), repo.saveFactorySettings({ ...first, email: 'second@example.invalid' })]);
assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
assert.equal(results.find(x => x.status === 'rejected').reason.status, 409);
let current = await repo.readFactorySettings();
assert.equal(current.moq, '200');
assert.equal(current.email, '');
assert.ok(Date.parse(current.updatedAt) > Date.parse(first.updatedAt));

const sharp = (await import('sharp')).default;
const png = await sharp({ create: { width: 60, height: 80, channels: 3, background: '#eeeeee' } }).png().toBuffer();
const image = () => new File([png], 'test.png', { type: 'image/png' });
await assert.rejects(repo.saveFactoryTemplate('travel', 'cover', image(), first.updatedAt), conflict);
assert.equal((await readdir(root)).includes('public'), false, 'stale template is rejected before upload');
const beforeTemplate = current;
current = await repo.saveFactoryTemplate('travel', 'cover', image(), current.updatedAt);
const template = current.templates.travel.cover;
await assert.rejects(repo.saveFactorySettings({ ...beforeTemplate, moq: '300' }), conflict);
assert.equal((await DELETE(request({ category: 'travel', slot: 'cover', updatedAt: beforeTemplate.updatedAt }, 'DELETE'))).status, 409);
assert.equal((await repo.readFactorySettings()).templates.travel.cover, template);
const staleForm = new FormData(); staleForm.append('image', image()); staleForm.append('category', 'travel'); staleForm.append('slot', 'cover'); staleForm.append('updatedAt', JSON.stringify(beforeTemplate.updatedAt));
assert.equal((await POST(catalogRequest('http://localhost/api/catalog/factory/images', { method: 'POST', headers: { Authorization: 'Bearer isolated-local-test' }, body: staleForm }))).status, 409);
current = await repo.clearFactoryTemplate('travel', 'cover', current.updatedAt);
assert.equal(current.templates.travel.cover, '');
assert.ok((await readFile(path.join(root, 'public', template.slice(1)))).length, 'clear association retains original template');
console.log('PASS Local stale/missing versions, API 409, concurrent writes, template CAS, monotonic version and original preservation');

// Mock the REST boundary: never connect to the real Supabase project.
process.env.CATALOG_DATA_SOURCE = 'supabase';
process.env.CATALOG_SUPABASE_URL = 'https://settings-audit.invalid';
process.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY = 'isolated-placeholder';
const originalFetch = globalThis.fetch;
let row = { id: 'factory:global', settings: first, updated_at: first.updatedAt }, racePatch = false, raceInsert = false, uploadedPath = '', erasedPaths = [];
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, options = {}) => {
  assert.ok(String(url).startsWith('https://settings-audit.invalid/'));
  const parsed = new URL(url);
  if (parsed.pathname.startsWith('/storage/v1/object/')) {
    if (options.method === 'POST') {
      uploadedPath = parsed.pathname.slice('/storage/v1/object/product-images/'.length);
      row = { ...row, settings: { ...row.settings, moq: '888' }, updated_at: '2030-01-01T00:00:05.000Z' };
    } else {
      assert.equal(options.method, 'DELETE');
      erasedPaths = JSON.parse(options.body).prefixes;
    }
    return json({});
  }
  if (options.method === 'PATCH') {
    assert.equal(parsed.searchParams.get('id'), 'eq.factory:global');
    if (racePatch) { row = { ...row, settings: { ...row.settings, moq: '999' }, updated_at: '2030-01-01T00:00:00.000Z' }; racePatch = false; }
    if (parsed.searchParams.get('updated_at') !== `eq.${row.updated_at}`) return json([]);
    row = { ...JSON.parse(options.body), updated_at: '2030-01-01T00:00:01.123456Z' };
    assert.equal(Object.hasOwn(row.settings, 'updatedAt'), false);
    assert.equal(Object.hasOwn(row.settings, 'registry'), false);
    return json([row]);
  }
  if (options.method === 'POST') {
    assert.equal(options.headers.Prefer.includes('merge-duplicates'), false, 'first save is INSERT, never upsert');
    if (raceInsert) { row = { ...JSON.parse(options.body), settings: { ...original, moq: '777' } }; return json({ code: '23505', message: 'duplicate key' }, 409); }
    row = JSON.parse(options.body); return json([row]);
  }
  if (parsed.pathname.endsWith('/factory_products')) return json([]);
  const id = parsed.searchParams.get('id');
  if (id === 'eq.default') return json([{ id: 'default', settings: { exchangeRate: 6.6 } }]);
  return json(id === 'eq.factory:global' ? row ? [structuredClone(row)] : [] : []);
};
try {
  const snapshot = await repo.readFactorySettings();
  racePatch = true;
  await assert.rejects(repo.saveFactorySettings({ ...snapshot, moq: '300' }), conflict);
  assert.equal(row.settings.moq, '999', 'another instance wins without being overwritten');
  const fresh = await repo.readFactorySettings();
  const saved = await repo.saveFactorySettings({ ...fresh, email: 'fresh@example.invalid' });
  assert.equal(saved.updatedAt, row.updated_at, 'return database timestamp including microseconds');
  assert.equal(saved.moq, '999');
  row = null; raceInsert = true;
  const empty = await repo.readFactorySettings();
  await assert.rejects(repo.saveFactorySettings(empty), conflict);
  assert.equal(row.settings.moq, '777', 'concurrent first INSERT cannot overwrite');
  raceInsert = false;
  const beforeUpload = await repo.readFactorySettings();
  await assert.rejects(repo.saveFactoryTemplate('travel', 'cover', image(), beforeUpload.updatedAt), conflict);
  assert.match(uploadedPath, /^factory\/[0-9a-f-]{36}\.png$/);
  assert.deepEqual(erasedPaths, [uploadedPath], 'post-upload conflict cleans only its new object');
  assert.equal(row.settings.moq, '888');
  assert.equal(row.settings.templates.travel?.cover || '', '');
  console.log('PASS Supabase conditional PATCH race, actual row version, INSERT-only first save, post-upload conflict and exact cleanup; all network calls mocked');
} finally { globalThis.fetch = originalFetch; }
console.log(`SETTINGS_TEST_ROOT=${root}`);
