import { catalogRequest } from "./auth-fixture.mjs";
import { register } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, PDFName } from 'pdf-lib';
import { testBagImages } from './factory-fixtures.mjs';
register('./alias-loader.mjs', import.meta.url);
process.env.CATALOG_DATA_SOURCE = 'local'; process.env.CATALOG_TEST_DATA = 'true';
const root = await mkdtemp(path.join(os.tmpdir(), 'rovon-category-prices-'));
process.env.CATALOG_LOCAL_ROOT = root;
const model = await import('../../src/lib/catalog/factoryCatalog.js');
const tax = await import('../../src/lib/catalog/factoryTaxonomy.js');
const taxRepo = await import('../../src/lib/catalog/factoryTaxonomyRepository.js');
const repo = await import('../../src/lib/catalog/factoryRepository.js');
const pdf = await import('../../src/lib/catalog/factoryPdf.js');
const { prepareFactoryExport } = await import('../../src/lib/catalog/factoryExport.js');
const { GET } = await import('../../src/app/api/catalog/factory/products/route.js');
const { POST } = await import('../../src/app/api/catalog/factory/pdf/route.js');
const registry = tax.defaultTaxonomy();
registry.categories.push({ key: 'backpack', zh: '双肩包', en: 'Backpacks', active: true });
await taxRepo.saveTaxonomySettings({ registry, updatedAt: null });
await mkdir(path.join(root, 'public/uploads'), { recursive: true });
await mkdir(path.join(root, 'pdf'));
await writeFile(path.join(root, 'public/uploads/test.png'), (await testBagImages())[0]);
await writeFile(path.join(root, 'catalog-settings.json'), JSON.stringify({ exchangeRate: 6.6 }));
const product = (sku, category, prices, patch = {}) => ({ ...model.emptyProduct(category, 'pu'), id: randomUUID(), sku, images: ['/uploads/test.png'], mainImage: '/uploads/test.png', colors: ['black'], variants: prices.map((priceCny, i) => ({ name: prices.length > 1 ? ['Small', 'Large'][i] : '', l: 30, h: 20, w: 12, priceCny, image: '' })), ...patch });
const products = [
  product('TEST-CHEST-13', 'chest_waist', [13]), product('TEST-CHEST-20', 'chest_waist', [20]), product('TEST-CHEST-21', 'chest_waist', [21]),
  product('TEST-TRAVEL-DUAL', 'travel', [12, 18]), product('TEST-TRAVEL-25', 'travel', [25]), product('TEST-TRAVEL-13', 'travel', [13]),
  product('TEST-SHOULDER-15', 'shoulder', [15]), product('TEST-SHOULDER-22', 'shoulder', [22]), product('TEST-SHOULDER-23', 'shoulder', [23]),
  product('TEST-BACKPACK', 'backpack', [19]), product('TEST-UNLISTED', 'travel', [20], { listed: false }),
  product('TEST-EXCLUDED-BAD', 'backpack', [20], { mainImage: '' }),
  product('TEST-FEMALE', 'travel', [20], { gender: 'female', material: 'nylon' }),
  product('TEST-PENDING', 'travel', [20], { deletionPending: true })
];
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(products));
const settings = await repo.readFactorySettings();
const row = (min, max, enabled = true) => ({ enabled, priceMin: min, priceMax: max });
const filters = { category: '', priceMode: 'perCategory', priceMin: 'bad hidden draft', priceMax: '-2', categoryPrices: { chest_waist: row('13', '20'), travel: row('18', '25'), shoulder: row('15', '22'), backpack: row('invalid disabled draft', '-1', false) }, materials: ['pu'], genders: ['male'] };
const skus = items => items.map(p => p.sku);
const expected = ['TEST-CHEST-13', 'TEST-CHEST-20', 'TEST-TRAVEL-DUAL', 'TEST-TRAVEL-25', 'TEST-SHOULDER-15', 'TEST-SHOULDER-22'];
assert.deepEqual(skus(model.selectCatalogProducts(products, filters, registry)), expected);
const normalized = model.normalizeFactoryFilters(filters, registry);
assert.deepEqual(model.normalizeFactoryFilters(normalized, registry), normalized, 'normalization must be idempotent');
assert.deepEqual(normalized.categoryPrices.travel, row(18, 25));
assert.equal(normalized.priceMin, null);
assert.equal(model.factoryFiltersForCategory(filters, 'travel', registry).priceMin, 18);
assert.equal(model.factoryFiltersForCategory(filters, 'backpack', registry).materials.length, 0);
assert.deepEqual(model.catalogTargets(products, filters, registry).map(c => c.key), ['travel', 'shoulder', 'chest_waist']);
assert.deepEqual(prepareFactoryExport(products, settings, filters).targets.map(c => c.key), ['travel', 'shoulder', 'chest_waist']);
const travelItems = model.catalogPlan(products, 'travel', 3, filters, registry).flatMap(c => c.items);
assert.deepEqual(skus(travelItems), ['TEST-TRAVEL-DUAL', 'TEST-TRAVEL-25']);
assert.deepEqual(travelItems[0].variants.map(v => v.priceCny), [12, 18], 'keep out-of-range specification');
assert.deepEqual(model.catalogIssues(products, 'travel', settings, filters), { errors: [], warnings: [] });
assert.equal(model.selectCatalogProducts(products, { ...filters, categoryPrices: {} }, registry).length, 0);
assert.equal(model.selectCatalogProducts(products, { ...filters, categoryPrices: { chest_waist: row('', '') } }, registry).length, 3);
assert.equal(model.selectCatalogProducts(products, { ...filters, categoryPrices: { chest_waist: row('', 13) } }, registry).length, 1);
assert.equal(model.selectCatalogProducts(products, { ...filters, categoryPrices: { chest_waist: row(20, '') } }, registry).length, 2);
assert.equal(model.selectCatalogProducts(products, { ...filters, categoryPrices: { travel: row(13.01, 17.99) } }, registry).length, 0, 'quote gap is not a match');
assert.equal(model.selectCatalogProducts(products, { ...filters, materials: [] }, registry).length, 0);
assert.equal(model.selectCatalogProducts(products, { ...filters, genders: [] }, registry).length, 0);
const single = { ...filters, category: 'travel', priceMin: 13, priceMax: 13 };
assert.deepEqual(skus(model.selectCatalogProducts(products, single, registry)), ['TEST-TRAVEL-13']);
assert.equal(model.normalizeFactoryFilters(single, registry).priceMode, 'uniform');
assert.equal(model.normalizeFactoryFilters({ ...single, categoryPrices: null }, registry).categoryPrices, null);
assert.deepEqual(skus(model.selectCatalogProducts(products, { ...single, category: '', priceMode: 'uniform' }, registry)), ['TEST-CHEST-13', 'TEST-TRAVEL-13']);
assert.match(model.factoryFilterSummary(filters, registry), /胸腰包 13.00–20.00/);
assert.doesNotMatch(model.factoryFilterSummary(filters, registry), /双肩包/);
for (const patch of [{ priceMode: 'invalid' }, { categoryPrices: null }, { categoryPrices: [] }, { categoryPrices: { bogus: row(0, 1) } }, { categoryPrices: { travel: { enabled: 'true' } } }, { categoryPrices: { travel: row(25, 18) } }, ...['-1', '1e2', '1.234', true].map(min => ({ categoryPrices: { travel: row(min, '') } }))]) assert.throws(() => model.normalizeFactoryFilters({ ...filters, ...patch }, registry));
const expanded = structuredClone(registry); expanded.categories.reverse(); expanded.categories.find(c => c.key === 'travel').zh = '旅行袋'; expanded.categories.push({ key: 'new_bag', zh: '新包', en: 'New Bags', active: true });
const reconciled = tax.reconcileFactoryFilters(filters, registry, expanded);
assert.deepEqual(reconciled.categoryPrices.travel, filters.categoryPrices.travel);
assert.equal(reconciled.categoryPrices.new_bag.enabled, false);
assert.match(model.factoryFilterSummary(reconciled, expanded), /旅行袋 18.00–25.00/);
assert.equal(tax.reconcileFactoryFilters(model.defaultFactoryFilters(registry), registry, expanded).categoryPrices, null);
const removed = structuredClone(registry); removed.categories = removed.categories.filter(c => c.key !== 'backpack');
assert.equal(Object.hasOwn(tax.reconcileFactoryFilters(filters, registry, removed).categoryPrices, 'backpack'), false);
const request = (url, body) => { const r = catalogRequest('http://localhost' + url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); r.cookies = { get: () => undefined }; return r; };
const query = new URLSearchParams({ priceMode: filters.priceMode, categoryPrices: JSON.stringify(filters.categoryPrices), materials: JSON.stringify(filters.materials), genders: JSON.stringify(filters.genders), status: 'listed' });
const get = await GET(request('/api/catalog/factory/products?' + query)); assert.equal(get.status, 200);
// The management endpoint keeps pending rows visible; catalog selection excludes them.
assert.deepEqual(skus(await get.json()), [...expected, 'TEST-PENDING']);
assert.equal((await GET(request('/api/catalog/factory/products?priceMode=perCategory&categoryPrices=bad'))).status, 400);
for (const invalid of [{ ...filters, categoryPrices: { travel: row(25, 18) } }, { ...filters, categoryPrices: { bogus: row(0, 1) } }]) assert.equal((await POST(request('/api/catalog/factory/pdf', { filters: invalid }))).status, 400);
assert.equal((await POST(request('/api/catalog/factory/pdf', { filters: { ...filters, categoryPrices: {} } }))).status, 422);
const bad = products.map(p => p.sku === 'TEST-SHOULDER-22' ? { ...p, mainImage: '' } : p);
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(bad));
assert.equal((await POST(request('/api/catalog/factory/pdf', { filters }))).status, 422, 'all targets checked before streaming');
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(products));
const hash = async name => createHash('sha256').update(await readFile(path.join(root, name))).digest('hex');
const before = await hash('factory-products.json'), taxonomyBefore = await hash('factory-taxonomy.json');
for (const exportMode of ['separate', 'combined']) {
  const response = await POST(request('/api/catalog/factory/pdf', { filters, exportMode, templateCategory: 'travel', products: bad, plan: [] }));
  assert.equal(response.status, 200);
  const events = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(events.some(e => e.type === 'error'), false);
  const done = events.filter(e => e.type === 'done'); assert.equal(done.length, exportMode === 'combined' ? 1 : 3);
  assert.equal(events.at(-1).count, done.length);
  for (const file of done) {
    const bytes = Buffer.concat(events.filter(e => e.type === 'chunk' && e.category === file.category).map(e => Buffer.from(e.data, 'base64')));
    assert.ok((await PDFDocument.load(bytes)).getPageCount() >= 5);
    assert.match(file.fileName, exportMode === 'combined' ? /_CNY_by-category/ : file.category === 'travel' ? /_CNY_18.00-25.00/ : file.category === 'shoulder' ? /_CNY_15.00-22.00/ : /_CNY_13.00-20.00/);
    await writeFile(path.join(root, 'pdf', file.fileName), bytes);
  }
}
const combined = await pdf.createCombinedFactoryPdf(products, settings, { filters, testData: true, templateCategory: 'travel' });
const doc = await PDFDocument.load(combined.bytes);
assert.deepEqual(skus(combined.plan.flatMap(c => c.items)), ['TEST-TRAVEL-DUAL', 'TEST-TRAVEL-25', 'TEST-SHOULDER-15', 'TEST-SHOULDER-22', 'TEST-CHEST-13', 'TEST-CHEST-20']);
assert.equal(combined.plan[0].items[0].variants.length, 2);
for (const c of combined.plan) {
  const toc = doc.getPage(2 + (c.tocPageIndex || 0));
  const links = Array.from({ length: toc.node.Annots().size() }, (_, i) => doc.context.lookup(toc.node.Annots().get(i)));
  assert.ok(links.some(link => link.get(PDFName.of('Dest')).get(0).toString() === doc.getPage(c.startPage - 1).ref.toString()));
}
assert.equal(await hash('factory-products.json'), before); assert.equal(await hash('factory-taxonomy.json'), taxonomyBefore);
await writeFile(path.join(root, 'results.json'), JSON.stringify({ root, expected, filters, checks: 'PASS' }, null, 2));
console.log('PASS category ranges/bounds/gaps, disabled/unlimited/empty, single/legacy compatibility, hidden drafts, materials/styles, dynamic taxonomy, preflight, GET/POST, separate/combined actual PDFs and TOC links; data unchanged');
console.log('ISOLATED_CATEGORY_PRICE_ROOT=' + root);
