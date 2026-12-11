import { catalogRequest } from "./auth-fixture.mjs";
import { register } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, PDFName } from 'pdf-lib';
import { testBagImages } from './factory-fixtures.mjs';
register('./alias-loader.mjs', import.meta.url);
process.env.CATALOG_DATA_SOURCE = 'local'; process.env.CATALOG_TEST_DATA = 'true';
const root = await mkdtemp(path.join(os.tmpdir(), 'rovon-selection-'));
process.env.CATALOG_LOCAL_ROOT = root;
const model = await import('../../src/lib/catalog/factoryCatalog.js');
const selection = await import('../../src/lib/catalog/factorySelection.js');
const repo = await import('../../src/lib/catalog/factoryRepository.js');
const orderRepo = await import('../../src/lib/catalog/factoryOrderRepository.js');
const pdf = await import('../../src/lib/catalog/factoryPdf.js');
const { prepareFactoryExport } = await import('../../src/lib/catalog/factoryExport.js');
const { POST } = await import('../../src/app/api/catalog/factory/pdf/route.js');
await mkdir(path.join(root, 'public/uploads'), { recursive: true });
await mkdir(path.join(root, 'pdf'));
await writeFile(path.join(root, 'public/uploads/test.png'), (await testBagImages())[0]);
await writeFile(path.join(root, 'catalog-settings.json'), JSON.stringify({ exchangeRate: 6.6 }));
const categories = model.FACTORY_CATEGORIES, materials = model.MATERIALS;
const products = Array.from({ length: 48 }, (_, i) => ({
  ...model.emptyProduct(categories[i % categories.length].key, materials[Math.floor(i / categories.length) % materials.length].key),
  id: `selection-${String(i + 1).padStart(3, '0')}`, sku: `TEST-SELECT-${String(i + 1).padStart(3, '0')}`, title: `Test style ${i + 1}`,
  mainImage: '/uploads/test.png', images: ['/uploads/test.png'], colors: ['black'],
  variants: [{ name: '', l: 30, h: 20, w: 12, priceCny: 10 + i, image: '' }],
  updatedAt: '2026-10-16T00:00:00Z', createdAt: '2026-10-16T00:00:00Z'
}));
products.push({ ...products[0], id: 'OFF', sku: 'TEST-OFF', listed: false }, { ...products[0], id: 'PENDING', sku: 'TEST-PENDING', deletionPending: true }, { ...products[0], id: 'BAD', sku: 'TEST-BAD', mainImage: '' });
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(products));
const chosen = products.slice(0, 35).map(p => p.id);
const chapter = products.filter(p => chosen.includes(p.id) && p.category === products[0].category && p.material === products[0].material);
const order = await orderRepo.saveFactoryOrder({ updatedAt: null, changes: [{ category: products[0].category, material: products[0].material, ids: chapter.map(p => p.id).reverse() }] });
const settings = { ...await repo.readFactorySettings(), catalogOrder: order };
const before = await readFile(path.join(root, 'factory-products.json'));
const orderBefore = await readFile(path.join(root, 'factory-order.json'));
const chosenSet = new Set(chosen);
const unrelatedFilters = { category: 'invalid-hidden-category', priceMin: 'invalid hidden draft', materials: [] };
for (const count of [1, 7, 35, 37, 48]) {
  const scope = selection.resolveFactoryExportScope(products, settings, { source: 'selected', productIds: products.slice(0, count).map(p => p.id), filters: unrelatedFilters });
  assert.equal(scope.products.length, count);
  assert.equal(model.selectCatalogProducts(scope.products, scope.filters, settings).length, count);
  assert.equal(prepareFactoryExport(scope.products, settings, scope.filters).targets.length, Math.min(categories.length, count));
}
assert.deepEqual(selection.normalizeProductIds([...chosen, chosen[0]]), chosen, 'duplicate choices count once');
for (const value of [undefined, null, {}, 'selection-001', [null], [''], [' '.repeat(2)], [1], ['x'.repeat(129)]]) assert.throws(() => selection.normalizeProductIds(value));
assert.throws(() => selection.resolveFactoryExportScope(products, settings, { source: 'selected', productIds: [] }), e => e.status === 422);
for (const id of ['MISSING', 'OFF', 'PENDING']) assert.throws(() => selection.resolveFactoryExportScope(products, settings, { source: 'selected', productIds: [...chosen, id] }), e => e.status === 422 && e.errors.some(x => x.id === id));
assert.equal(selection.selectionProblem({ ...products[0], businessLine: 'legacy' }, settings), '不属于工厂产品');
assert.equal(selection.selectionProblem({ ...products[0], material: 'gone' }, settings), '品类或材质已失效');
const memory = new Map(), storage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: k => memory.delete(k) };
assert.equal(selection.persistFactorySelection(storage, 'owner-a', chosen), true);
assert.deepEqual(selection.restoreFactorySelection(storage, 'owner-a'), chosen);
assert.deepEqual(selection.restoreFactorySelection(storage, 'owner-b'), [], 'account switch clears the previous account list');
assert.equal(memory.size, 0);
storage.setItem(selection.SELECTION_STORAGE_KEY, '{broken'); assert.deepEqual(selection.restoreFactorySelection(storage, 'owner-a'), []);
selection.persistFactorySelection(storage, 'owner-a', chosen); selection.clearFactorySelection(storage); assert.equal(memory.size, 0);
assert.equal(selection.persistFactorySelection({ setItem() { throw new Error('blocked'); } }, 'owner-a', chosen), false);
const req = body => catalogRequest('http://localhost/api/catalog/factory/pdf', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer isolated-local' }, body: JSON.stringify(body) });
for (const body of [{ source: 'bogus' }, { source: null }, { productIds: chosen }, { source: 'selected', productIds: 'bad' }, { source: 'selected' }, { filters: null }]) assert.equal((await POST(req(body))).status, 400);
for (const id of ['MISSING', 'OFF', 'PENDING']) {
  const response = await POST(req({ source: 'selected', productIds: [...chosen, id] }));
  assert.equal(response.status, 422); assert.match(response.headers.get('content-type'), /application\/json/);
}
assert.equal((await POST(req({ source: 'selected', productIds: [] }))).status, 422);
assert.equal((await POST(req({ source: 'selected', productIds: ['BAD'] }))).status, 422, 'selected bad data stops the entire batch before streaming');
assert.equal((await POST(req({ source: 'selected', productIds: chosen, orderUpdatedAt: null }))).status, 409);
const warningProduct = { ...products[1], variants: [{ ...products[1].variants[0], l: '' }] };
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(products.map(p => p.id === warningProduct.id ? warningProduct : p)));
assert.equal((await POST(req({ source: 'selected', productIds: [warningProduct.id] }))).status, 422, 'missing dimensions need explicit confirmation');
await writeFile(path.join(root, 'factory-products.json'), before);
const scope = selection.resolveFactoryExportScope(products, settings, { source: 'selected', productIds: [...chosen].reverse(), filters: unrelatedFilters });
const expectedOrder = model.sortFactoryProductsForCatalog(products, settings).filter(p => chosenSet.has(p.id)).map(p => p.id);
const combined = await pdf.createCombinedFactoryPdf(scope.products, settings, { filters: scope.filters, templateCategory: categories[0].key, testData: true, selectionSource: 'selected' });
assert.deepEqual(combined.plan.flatMap(c => c.items).map(p => p.id), expectedOrder, 'click order does not replace existing chapter order');
assert.equal(new Set(combined.plan.flatMap(c => c.items).map(p => p.id)).size, 35);
const doc = await PDFDocument.load(combined.bytes);
for (const chapter of combined.plan) {
  const annotations = doc.getPage(2 + (chapter.tocPageIndex || 0)).node.Annots();
  assert.ok(Array.from({ length: annotations.size() }, (_, i) => doc.context.lookup(annotations.get(i))).some(link => link.get(PDFName.of('Dest')).get(0).toString() === doc.getPage(chapter.startPage - 1).ref.toString()));
}
await writeFile(path.join(root, 'pdf', 'selected-35-combined.pdf'), combined.bytes);
for (const exportMode of ['combined', 'separate']) {
  const response = await POST(req({ source: 'selected', productIds: [...chosen, chosen[0]], filters: unrelatedFilters, exportMode, templateCategory: categories[0].key, orderUpdatedAt: order.updatedAt, products: [products.at(-1)], plan: [] }));
  assert.equal(response.status, 200);
  const events = (await response.text()).trim().split('\n').map(JSON.parse);
  assert.equal(events.some(e => e.type === 'error'), false);
  const files = events.filter(e => e.type === 'done');
  assert.equal(files.length, exportMode === 'combined' ? 1 : categories.length);
  assert.equal(events.at(-1).count, files.length);
  for (const file of files) {
    const bytes = Buffer.concat(events.filter(e => e.type === 'chunk' && e.category === file.category).map(e => Buffer.from(e.data, 'base64')));
    assert.ok((await PDFDocument.load(bytes)).getPageCount() > 3);
    const count = file.category === 'combined' ? 35 : scope.products.filter(p => p.category === file.category).length;
    assert.ok(file.fileName.includes(`_Selected_${count}_`));
    await writeFile(path.join(root, 'pdf', file.fileName), bytes);
  }
}
assert.deepEqual(await readFile(path.join(root, 'factory-products.json')), before);
assert.deepEqual(await readFile(path.join(root, 'factory-order.json')), orderBefore);
await writeFile(path.join(root, 'results.json'), JSON.stringify({ root, chosen, expectedOrder, skus: products.slice(0, 35).map(p => p.sku), pages: combined.pageCount, checks: 'PASS' }, null, 2));
console.log('PASS variable counts 1/7/35/37/48, cross-category/material, deduplication, filter independence, account-scoped restoration/clear/storage failure, invalidation, API validation, preflight, saved order, actual combined/separate PDF and TOC links; data unchanged');
console.log('ISOLATED_SELECTION_ROOT=' + root);
