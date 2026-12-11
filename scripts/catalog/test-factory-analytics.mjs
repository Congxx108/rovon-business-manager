import { catalogRequest, getCurrentUser, setFixtureUser } from "./auth-fixture.mjs";
import { register } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
register('./alias-loader.mjs', import.meta.url);
process.env.CATALOG_DATA_SOURCE = 'local';
process.env.CATALOG_LOCAL_ROOT = await mkdtemp(path.join(os.tmpdir(), 'rovon-analytics-test-'));
const model = await import('../../src/lib/catalog/factoryCatalog.js');
const stats = await import('../../src/lib/catalog/factoryAnalytics.js');
const store = await import('../../src/lib/catalog/factoryAnalyticsRepository.js');
const repo = await import('../../src/lib/catalog/factoryRepository.js');
const api = await import('../../src/app/api/catalog/factory/analytics-settings/route.js');
const product = (id, category, prices, extras = {}) => ({ ...model.emptyProduct(category), id, sku: id, variants: prices.map(priceCny => ({ priceCny })), ...extras });
const config = stats.defaultPriceBands();
const fixtures = [
  product('DUAL', 'travel', [45, 85]), product('CHEST-HIGH', 'chest_waist', [20]),
  product('TRAVEL-LOW', 'travel', [20], { gender: 'female', material: 'nylon' }),
  product('BOUNDARY', 'travel', [30]), product('DECIMAL', 'travel', [29.99]),
  product('PARTIAL', 'travel', [60, null]), product('EMPTY', 'travel', [null, '']),
  product('OFF', 'travel', [20], { listed: false }), product('PENDING', 'travel', [20], { deletionPending: true }),
  product('DELETED', 'travel', [20], { deletedAt: '2026-10-01' }),
  product('LEGACY', 'travel', [20], { businessLine: 'legacy' })
];
const original = JSON.stringify(fixtures);
assert.equal(stats.listedFactoryProducts([...fixtures, fixtures[0]]).length, 7);
assert.equal(stats.quoteInfo(fixtures[0], config).band, 1);
assert.equal(stats.quoteInfo(fixtures[0], config).crossBand, true);
assert.equal(stats.quoteInfo(fixtures[1], config).band, 2);
assert.equal(stats.quoteInfo(fixtures[2], config).band, 0);
assert.equal(stats.quoteInfo(fixtures[3], config).band, 1);
assert.equal(stats.quoteInfo(fixtures[4], config).band, 0);
assert.equal(stats.quoteInfo(fixtures[5], config).incomplete, true);
assert.equal(stats.quoteInfo(fixtures[6], config).min, null);
assert.equal(stats.quoteInfo(product('BAD', 'travel', [0, -1, 'Infinity', false]), config).min, null);
const old = { ...fixtures[0] }; delete old.gender;
assert.equal(model.factoryGender(old), 'male');
assert.equal(model.factoryGender({ gender: '' }), 'unspecified');
assert.throws(() => model.normalizeFactoryProduct({ ...model.emptyProduct(), gender: 'invalid' }));
const filtered = patch => stats.filterAnalyticsProducts(fixtures, { ...stats.defaultAnalyticsFilters(), ...patch }, config);
assert.deepEqual(filtered({ priceMin: '80' }), [], 'range filters use starting price, not another variant');
assert.equal(filtered({ priceMin: '30', priceMax: '45' }).length, 2);
assert.equal(filtered({ priceMin: '0', priceMax: '0' }).length, 0);
assert.equal(filtered({ gender: 'female', category: 'travel', material: 'nylon', priceMax: '20' }).length, 1);
assert.equal(filtered({ search: ' chest-high ' }).length, 1);
for (const patch of [{ priceMin: '-1' }, { priceMax: '1e2' }, { priceMin: '1.234' }, { priceMin: '30', priceMax: '20' }]) assert.throws(() => filtered(patch));
const known = stats.listedFactoryProducts(fixtures);
for (const c of model.FACTORY_CATEGORIES) {
  const items = known.filter(p => p.category === c.key);
  const counts = Array.from({ length: config[c.key].length }, (_, i) => items.filter(p => stats.quoteInfo(p, config).band === i).length);
  const unpriced = items.filter(p => stats.quoteInfo(p, config).min === null).length;
  assert.equal(counts.reduce((a, b) => a + b, 0) + unpriced, items.length);
}
assert.equal(stats.share(0, 0), '0.0%');
assert.equal(stats.share(1, 4), '25.0%');
const future = product('FUTURE', 'backpack', [35], { material: 'canvas' });
assert.ok(stats.analyticsDimensions([future]).categories.some(c => c.key === 'backpack'));
assert.ok(stats.analyticsDimensions([future]).materials.some(c => c.key === 'canvas'));
assert.equal(stats.quoteInfo(future, config).band, 0);
for (const mutate of [
  c => { c.travel[0].max = 30.001; }, c => { c.travel[1].min = 31; },
  c => { c.travel[0].max = null; }, c => { c.travel.at(-1).max = 100; },
  c => { c.travel[1].label = '低价'; }, c => { c.travel[1].max = 20; },
  c => { c.travel[0].min = 1; }, c => { c.travel = []; }, c => { delete c.travel; }
]) { const next = structuredClone(config); mutate(next); assert.throws(() => stats.normalizePriceBands(next)); }
assert.equal(JSON.stringify(fixtures), original, 'statistics do not mutate products');
console.log('PASS listed-only unique styles, category-specific prices, exclusive edges, cross-band, partial/unpriced, starting-price filters, gender and future dimension fallback');

const root = process.env.CATALOG_LOCAL_ROOT;
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(fixtures));
await writeFile(path.join(root, 'factory-settings.json'), JSON.stringify({ exchangeRate: 7.2, custom: 'preserve', templates: { travel: { cover: '/uploads/original.png' } } }));
await writeFile(path.join(root, 'catalog-settings.json'), JSON.stringify({ legacy: true }));
const before = await Promise.all(['factory-products.json', 'factory-settings.json', 'catalog-settings.json'].map(f => readFile(path.join(root, f), 'utf8')));
const request = (body, method = 'PUT') => catalogRequest('http://localhost/api/catalog/factory/analytics-settings', { method, headers: { Authorization: 'Bearer isolated-local-test', 'Content-Type': 'application/json' }, ...(method === 'GET' ? {} : { body: JSON.stringify(body) }) });
const initial = await store.readAnalyticsSettings(); assert.equal(initial.updatedAt, null); assert.equal(initial.isExample, true);
const changed = structuredClone(config); changed.travel[0].max = 25; changed.travel[1].min = 25;
const response = await api.PUT(request({ priceBands: changed, updatedAt: initial.updatedAt })); assert.equal(response.status, 200);
const saved = await response.json(); assert.equal(saved.isExample, false);
assert.deepEqual((await store.readAnalyticsSettings()).priceBands, changed);
assert.equal((await api.PUT(request({ priceBands: config, updatedAt: null }))).status, 409);
assert.equal((await api.PUT(request({ priceBands: {}, updatedAt: saved.updatedAt }))).status, 400);
const second = await api.PUT(request({ priceBands: config, updatedAt: saved.updatedAt })); assert.equal(second.status, 200);
assert.equal((await api.GET(request(null, 'GET'))).status, 200);
assert.deepEqual(await Promise.all(['factory-products.json', 'factory-settings.json', 'catalog-settings.json'].map(f => readFile(path.join(root, f), 'utf8'))), before);
let female = await repo.saveFactoryProduct({ ...model.emptyProduct(), sku: 'FEMALE', gender: 'female' });
const { gender: omitted, ...oldEditor } = female;
female = await repo.saveFactoryProduct(oldEditor, female.id); assert.equal(female.gender, 'female', 'old clients preserve existing gender');
console.log('PASS Local settings persistence, API validation, stale-save rejection, unchanged product/brand/legacy data and old editor compatibility');

process.env.CATALOG_DATA_SOURCE = 'supabase';
process.env.CATALOG_SUPABASE_URL = 'https://analytics-fixture.invalid';
process.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
const originalFetch = globalThis.fetch;
let cloudRow = null, race = false;
const calls = [], pages = [];
const cloudProducts = Array.from({ length: 1205 }, (_, i) => ({ id: `ID-${i}`, sku: `CLOUD-${i}`, category: 'travel', material: 'pu', listed: true, data: product(`ID-${i}`, 'travel', [20]), created_at: '2026-10-01', updated_at: '2026-10-01' }));
globalThis.fetch = async (url, options = {}) => {
  const u = new URL(url), method = options.method || 'GET'; calls.push({ path: u.pathname, method });
  if (u.pathname === '/auth/v1/user') return Response.json({ id: 'active-user' });
  if (u.pathname === '/rest/v1/profiles') return Response.json([{ id: 'active-user', active: true, role: 'owner' }]);
  if (u.pathname === '/rest/v1/factory_products') {
    const offset = Number(u.searchParams.get('offset') || 0), limit = Number(u.searchParams.get('limit'));
    pages.push({ offset, limit }); return Response.json(cloudProducts.slice(offset, offset + limit));
  }
  if (u.pathname !== '/rest/v1/catalog_settings') throw new Error(`Unexpected test request: ${u.pathname}`);
  if (method === 'GET') return Response.json(cloudRow ? [structuredClone(cloudRow)] : []);
  assert.equal(JSON.parse(options.body).id, 'factory:analytics');
  if (method === 'POST') {
    if (cloudRow) return new Response('23505 duplicate key', { status: 409 });
    cloudRow = JSON.parse(options.body);
  } else if (method === 'PATCH') {
    if (race || u.searchParams.get('updated_at') !== `eq.${cloudRow.updated_at}`) return Response.json([]);
    cloudRow = JSON.parse(options.body);
  } else throw new Error(`Unexpected method: ${method}`);
  // Simulate Supabase trigger overriding client timestamps, including microseconds.
  cloudRow.updated_at = new Date(Date.now() + calls.length * 1000).toISOString().replace('Z', '123Z');
  return Response.json([structuredClone(cloudRow)]);
};
try {
  const staff = await getCurrentUser();
  setFixtureUser(null);
  const unauthorized = catalogRequest('http://localhost/api/catalog/factory/analytics-settings'); unauthorized.cookies = { get: () => undefined };
  assert.equal((await api.GET(unauthorized)).status, 401);
  setFixtureUser(staff);
  const firstCloud = await store.saveAnalyticsSettings({ priceBands: config, updatedAt: null });
  assert.equal(firstCloud.updatedAt, cloudRow.updated_at);
  const nextCloud = await store.saveAnalyticsSettings({ priceBands: changed, updatedAt: firstCloud.updatedAt });
  assert.equal(nextCloud.updatedAt, cloudRow.updated_at);
  assert.deepEqual((await store.readAnalyticsSettings()).priceBands, changed);
  await assert.rejects(store.saveAnalyticsSettings({ priceBands: config, updatedAt: firstCloud.updatedAt }), e => e.status === 409);
  race = true; await assert.rejects(store.saveAnalyticsSettings({ priceBands: config, updatedAt: nextCloud.updatedAt }), e => e.status === 409);
  race = false;
  assert.equal((await api.GET(request(null, 'GET'))).status, 200);
  assert.equal((await repo.readFactoryProducts()).length, 1205);
  assert.deepEqual(pages, [{ offset: 0, limit: 500 }, { offset: 500, limit: 500 }, { offset: 1000, limit: 500 }]);
  assert.ok(calls.filter(c => c.method !== 'GET').every(c => c.path === '/rest/v1/catalog_settings'));
} finally { globalThis.fetch = originalFetch; }
console.log('PASS simulated Supabase isolated settings row, authorization, trigger timestamps, compare-and-set conflicts and pagination over 1000 products');
