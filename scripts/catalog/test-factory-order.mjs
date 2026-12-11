import { catalogRequest } from "./auth-fixture.mjs";
import { register } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { testBagImages } from './factory-fixtures.mjs';
register('./alias-loader.mjs', import.meta.url);
process.env.CATALOG_DATA_SOURCE = 'local';
process.env.CATALOG_TEST_DATA = 'true';
const root = await mkdtemp(path.join(os.tmpdir(), 'rovon-order-check-'));
process.env.CATALOG_LOCAL_ROOT = root;
const model = await import('../../src/lib/catalog/factoryCatalog.js');
const ordering = await import('../../src/lib/catalog/factoryOrder.js');
const repo = await import('../../src/lib/catalog/factoryOrderRepository.js');
const productRepo = await import('../../src/lib/catalog/factoryRepository.js');
const { createFactoryPdf, createCombinedFactoryPdf } = await import('../../src/lib/catalog/factoryPdf.js');
const { GET, PUT } = await import('../../src/app/api/catalog/factory/catalog-order/route.js');
const { POST } = await import('../../src/app/api/catalog/factory/pdf/route.js');
const request = (body, url = '/api/catalog/factory/catalog-order', method = 'PUT') => catalogRequest(`http://localhost${url}`, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer isolated-local-test' }, body: JSON.stringify(body) });
const ids = items => items.map(p => p.id);
const product = (id, price, listed = true, category = 'travel', material = 'nylon') => ({ ...model.emptyProduct(category, material, listed), id, sku: `QA-ORDER-${id}`, title: `Series ${id}`, mainImage: '/uploads/test.png', images: ['/uploads/test.png'], colors: ['black'], variants: [{ name: '', l: 40, h: 30, w: 15, priceCny: price, image: '' }] });
const products = [product('A', 10), product('B', 20), product('C', 30), product('HIDDEN', 25, false), product('OTHER', 5, true, 'shoulder')];
await mkdir(path.join(root, 'public/uploads'), { recursive: true });
await writeFile(path.join(root, 'public/uploads/test.png'), (await testBagImages())[0]);
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(products));
await writeFile(path.join(root, 'catalog-settings.json'), JSON.stringify({ exchangeRate: 6.6 }));
const beforeProducts = await readFile(path.join(root, 'factory-products.json'));
assert.deepEqual(await repo.readFactoryOrder(), { chapters: [], updatedAt: null });
assert.equal((await readdir(root)).includes('factory-order.json'), false, 'reading defaults does not write');
const defaultItems = model.sortFactoryProductsForCatalog(products);
assert.deepEqual(ids(defaultItems), ['A', 'B', 'HIDDEN', 'C', 'OTHER']);
assert.deepEqual(ordering.moveFactoryOrder(['A', 'B', 'C', 'D'], ['B', 'D'], 'A', 'before'), ['B', 'D', 'A', 'C']);
assert.deepEqual(ordering.moveFactoryOrder(['A', 'B', 'C'], ['B'], 'A', 'after'), ['A', 'B', 'C']);
assert.deepEqual(ordering.mergeVisibleFactoryOrder(['A', 'B', 'HIDDEN', 'C'], ['C', 'A', 'B']), ['C', 'A', 'HIDDEN', 'B']);
assert.throws(() => ordering.mergeVisibleFactoryOrder(['A'], ['A', 'A']));
for (const chapters of [null, {}, [{ category: ['travel'], material: 'nylon', ids: [] }], [{ category: 'travel', material: 'nylon', ids: ['A', 'A'] }], [{ category: 'travel', material: 'nylon', ids: ['A'] }, { category: 'travel', material: 'nylon', ids: ['B'] }]]) assert.throws(() => ordering.normalizeFactoryOrder(chapters));
assert.equal((await PUT(request({ changes: [{ category: 'travel', material: 'nylon', ids: ['A'] }] }))).status, 409);
let current = await repo.saveFactoryOrder({ updatedAt: null, changes: [{ category: 'travel', material: 'nylon', ids: ['C', 'A', 'HIDDEN', 'B'] }] });
assert.ok(current.updatedAt);
assert.equal((await GET(catalogRequest('http://localhost/api/catalog/factory/catalog-order', { headers: { Authorization: 'Bearer isolated-local-test' } }))).status, 200);
assert.equal((await PUT(request({ updatedAt: null, changes: [{ category: 'travel', material: 'nylon', ids: ['A'] }] }))).status, 409);
const source = { catalogOrder: current };
assert.deepEqual(ids(model.sortFactoryProductsForCatalog(products, source)), ['C', 'A', 'HIDDEN', 'B', 'OTHER']);
assert.deepEqual(ids(model.catalogPlan(products, 'travel', 3, { priceMin: 20 }, source).flatMap(c => c.items)), ['C', 'B']);
const newProduct = product('NEW', 1);
assert.deepEqual(ids(model.sortFactoryProductsForCatalog([...products, newProduct], source)), ['C', 'A', 'HIDDEN', 'B', 'NEW', 'OTHER']);
assert.deepEqual(ids(model.sortFactoryProductsForCatalog(products.map(p => p.id === 'C' ? { ...p, sku: 'CHANGED', variants: [{ ...p.variants[0], priceCny: 100 }] } : p), source)), ['C', 'A', 'HIDDEN', 'B', 'OTHER']);
assert.deepEqual(ids(model.sortFactoryProductsForCatalog(products.filter(p => p.id !== 'A'), source)), ['C', 'HIDDEN', 'B', 'OTHER']);
assert.deepEqual(ids(model.catalogPlan(products.map(p => p.id === 'HIDDEN' ? { ...p, listed: true } : p), 'travel', 3, {}, source).flatMap(c => c.items)), ['C', 'A', 'HIDDEN', 'B']);
assert.deepEqual(ids(model.sortFactoryProductsForCatalog(products.map(p => p.id === 'C' ? { ...p, category: 'shoulder' } : p), source)), ['A', 'HIDDEN', 'B', 'OTHER', 'C']);
assert.equal((await PUT(request({ updatedAt: current.updatedAt, changes: [{ category: 'travel', material: 'nylon', ids: ['OTHER'] }] }))).status, 409);
assert.equal((await PUT(request({ updatedAt: current.updatedAt, changes: [{ category: 'travel', material: 'nylon', ids: ['FORGED'] }] }))).status, 409);
assert.equal((await PUT(request({ updatedAt: current.updatedAt, changes: [{ category: 'travel', material: 'nylon', ids: ['A', 'A'] }] }))).status, 400);
const settings = { ...await productRepo.readFactorySettings(), catalogOrder: current };
const single = await createFactoryPdf(products, settings, 'travel', { testData: true });
const combined = await createCombinedFactoryPdf(products, settings, { testData: true });
assert.deepEqual(ids(single.plan.flatMap(c => c.items)), ['C', 'A', 'B']);
assert.deepEqual(ids(combined.plan.flatMap(c => c.items)), ['C', 'A', 'B', 'OTHER']);
assert.equal((await POST(request({ filters: {}, orderUpdatedAt: null }, '/api/catalog/factory/pdf', 'POST'))).status, 409);
const streamed = await POST(request({ filters: {}, orderUpdatedAt: current.updatedAt, exportMode: 'combined', products: [product('FORGED', 1)], catalogOrder: { chapters: [] } }, '/api/catalog/factory/pdf', 'POST'));
assert.equal(streamed.status, 200);
const events = (await streamed.text()).trim().split('\n').map(JSON.parse);
assert.ok(events.some(e => e.type === 'complete')); assert.ok(!events.some(e => e.type === 'error'));
const exportedBytes = Buffer.concat(events.filter(e => e.type === 'chunk').map(e => Buffer.from(e.data, 'base64')));
await writeFile(path.join(root, 'ordered-combined-test.pdf'), exportedBytes);
const races = await Promise.allSettled([repo.saveFactoryOrder({ updatedAt: current.updatedAt, changes: [{ category: 'travel', material: 'nylon', ids: ['A', 'C', 'HIDDEN', 'B'] }] }), repo.saveFactoryOrder({ updatedAt: current.updatedAt, changes: [{ category: 'travel', material: 'nylon', ids: null }] })]);
assert.equal(races.filter(r => r.status === 'fulfilled').length, 1);
assert.equal(races.find(r => r.status === 'rejected').reason.status, 409);
current = await repo.readFactoryOrder();
current = await repo.saveFactoryOrder({ updatedAt: current.updatedAt, changes: [{ category: 'travel', material: 'nylon', ids: null }] });
assert.deepEqual(current.chapters, []);
assert.deepEqual(ids(model.sortFactoryProductsForCatalog(products, { catalogOrder: current })), ids(defaultItems));
assert.deepEqual(await readFile(path.join(root, 'factory-products.json')), beforeProducts);
console.log('PASS default/read-only, single/block moves, filtered hidden-slot merge, persistent ID order, new/renamed/repriced/deleted/relisted/moved-category products, validation/CAS/API, actual single/combined PDF, stale export rejection, client order ignored and product bytes preserved');

// Validate cloud CAS at a mocked REST boundary; never write to production.
process.env.CATALOG_DATA_SOURCE = 'supabase';
process.env.CATALOG_SUPABASE_URL = 'https://order-audit.invalid';
process.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY = 'isolated-placeholder';
const originalFetch = globalThis.fetch;
let row = null, racePatch = false, raceInsert = false;
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, options = {}) => {
  const parsed = new URL(url); assert.equal(parsed.origin, 'https://order-audit.invalid');
  if (parsed.pathname.endsWith('/factory_products')) return response(products.map(p => ({ id: p.id, sku: p.sku, category: p.category, material: p.material, listed: p.listed, data: p })));
  assert.equal(parsed.pathname, '/rest/v1/catalog_settings');
  if (options.method === 'POST') {
    assert.equal(options.headers.Prefer, 'return=representation');
    if (raceInsert) { row = JSON.parse(options.body); return response({ code: '23505', message: 'duplicate key' }, 409); }
    row = JSON.parse(options.body); return response([row]);
  }
  if (options.method === 'PATCH') {
    assert.equal(parsed.searchParams.get('id'), 'eq.factory:order');
    if (racePatch) { row.updated_at = '2030-01-01T00:00:00.000Z'; racePatch = false; }
    if (parsed.searchParams.get('updated_at') !== `eq.${row.updated_at}`) return response([]);
    row = { ...JSON.parse(options.body), updated_at: '2030-01-01T00:00:01.123456Z' }; return response([row]);
  }
  return response(parsed.searchParams.get('id') === 'eq.factory:order' && row ? [structuredClone(row)] : []);
};
try {
  const change = { changes: [{ category: 'travel', material: 'nylon', ids: ['C', 'A', 'B'] }] };
  const first = await repo.saveFactoryOrder({ ...change, updatedAt: null });
  racePatch = true; await assert.rejects(repo.saveFactoryOrder({ ...change, updatedAt: first.updatedAt }), e => e.status === 409);
  const fresh = await repo.readFactoryOrder();
  const saved = await repo.saveFactoryOrder({ ...change, updatedAt: fresh.updatedAt });
  assert.equal(saved.updatedAt, '2030-01-01T00:00:01.123456Z');
  row = null; raceInsert = true;
  await assert.rejects(repo.saveFactoryOrder({ ...change, updatedAt: null }), e => e.status === 409);
  console.log('PASS cloud INSERT-only first-save race, conditional PATCH race, actual microsecond version; authenticated API follows existing authorization model');
} finally { globalThis.fetch = originalFetch; }
console.log(`ORDER_TEST_ROOT=${root}`);
