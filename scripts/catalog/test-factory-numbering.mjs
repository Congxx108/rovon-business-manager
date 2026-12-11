import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { register } from 'node:module';
import { mkdir, mkdtemp, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { testBagImages } from './factory-fixtures.mjs';

register('./alias-loader.mjs', import.meta.url);
process.env.CATALOG_DATA_SOURCE = 'local';
process.env.CATALOG_LOCAL_ROOT = await mkdtemp(path.join(tmpdir(), 'rovon-numbering-'));
const root = process.env.CATALOG_LOCAL_ROOT;
const repo = await import('../../src/lib/catalog/factoryRepository.js');
const taxonomy = await import('../../src/lib/catalog/factoryTaxonomy.js');
const config = await import('../../src/lib/catalog/factoryTaxonomyRepository.js');
const { emptyProduct, filterFactoryProducts, catalogIssuesForItems } = await import('../../src/lib/catalog/factoryCatalog.js');
const { factoryOrderCode, factorySkuReserved, factorySpecsLocked, isFactorySku, nextFactorySku } = await import('../../src/lib/catalog/factorySku.js');
const { createFactoryPdf, createCombinedFactoryPdf } = await import('../../src/lib/catalog/factoryPdf.js');
const { resolveFactoryExportScope } = await import('../../src/lib/catalog/factorySelection.js');
const { prepareFactoryExport } = await import('../../src/lib/catalog/factoryExport.js');

assert.equal(isFactorySku('1000'), false);
assert.equal(isFactorySku('1001'), true);
assert.equal(isFactorySku('1001-1'), false);
const fullRange = new Set(Array.from({ length: 999 }, (_, i) => String(1001 + i)));
assert.throws(() => nextFactorySku(1, fullRange), /已用满/);

const image = '/uploads/numbering-test.png';
await mkdir(path.join(root,'public/uploads'), { recursive: true });
await writeFile(path.join(root,'public',image), (await testBagImages())[0]);
const make = (category, title, extra = {}) => ({ ...emptyProduct(category), title, images: [image], mainImage: image, colors: ['black'],
  variants: [{ name:'', l:30, w:8, h:20, priceCny:31 }], ...extra });
const draft = await repo.saveFactoryProduct(make('shoulder','旧号样例',{ sku:'6003', listed:false }));
let saved = await config.saveTaxonomySettings({ registry: taxonomy.seedFactoryNumbering(taxonomy.defaultTaxonomy()), updatedAt: null });
const duplicate = structuredClone(saved.registry);
duplicate.categories.find(c => c.key === 'travel').skuRanges.push(3);
assert.throws(() => taxonomy.normalizeTaxonomy(duplicate), /只能分配给一个品类/);
const initialSettings = await repo.readFactorySettings();
const settings = await repo.saveFactorySettings({ ...initialSettings, exchangeRate: 7 });

const newRequest = { ...emptyProduct('backpack'), issueSku:true, issueRequestId:randomUUID() };
assert.equal(newRequest.listed,true);
const [early, retry] = await Promise.all([repo.saveFactoryProduct(newRequest), repo.saveFactoryProduct(newRequest)]);
assert.equal(early.id,retry.id);
assert.equal(early.sku,'2001');
assert.equal(early.listed,false);
assert.equal(factorySpecsLocked(early),false);
assert.equal(factoryOrderCode(early,early.variants[0]),'');
const draftWithSizes = await repo.saveFactoryProduct({
  ...early, variants:[{ name:'Old H' }, { name:'Old V' }]
}, early.id);
await assert.rejects(repo.saveFactoryProduct({ ...draftWithSizes, listed:true },early.id), /确认规格类型/);
const ready = await repo.saveFactoryProduct({
  ...draftWithSizes, listed:true, variantType:'orientation',
  variants:[{ name:'', suffix:1, l:123.45, weightKg:0.385 }, { name:'', suffix:2 }]
}, early.id);
assert.equal(factorySpecsLocked(ready),true);
assert.equal(ready.variants[0].l,123.45);
assert.equal(ready.variants[0].weightKg,0.385);
assert.equal(factoryOrderCode(ready,ready.variants[0]),'2001-1');
const unlisted = await repo.saveFactoryProduct({ ...ready, listed:false },ready.id);
await assert.rejects(repo.saveFactoryProduct({ ...unlisted, variants:[{ name:'' }] },ready.id), /已锁定/);
await repo.deleteFactoryProducts([{ id:unlisted.id, updatedAt:unlisted.updatedAt }]);
await assert.rejects(repo.saveFactoryProduct(newRequest), /发号请求已使用/);

const newReservation = (extra = {}) => ({ ...emptyProduct('chest_waist'), ...extra, issueSku:true, issueRequestId:randomUUID() });
const remove = p => repo.deleteFactoryProducts([{ id:p.id, updatedAt:p.updatedAt }]);
const abandonedRequest = newReservation();
const hold1 = await repo.saveFactoryProduct(abandonedRequest);
const hold2 = await repo.saveFactoryProduct(newReservation());
const hold3 = await repo.saveFactoryProduct(newReservation());
assert.deepEqual([hold1.sku,hold2.sku,hold3.sku],['4001','4002','4003']);
assert.equal(factorySkuReserved(hold1),true);
const finalized = await repo.saveFactoryProduct({ ...hold3, listed:true },hold3.id);
assert.equal(factorySkuReserved(finalized),false);
assert.deepEqual((await remove(hold1)).deleted,[hold1.id]);
assert.deepEqual((await remove(hold2)).deleted,[hold2.id]);
await assert.rejects(repo.saveFactoryProduct(abandonedRequest), /发号请求已使用/);

const brokenImage = '/uploads/reclaim-check.jpg';
const brokenPath = path.join(root,'public',brokenImage);
await mkdir(brokenPath);
const blocked = await repo.saveFactoryProduct(newReservation({ images:[brokenImage], mainImage:brokenImage }));
assert.equal(blocked.sku,'4001');
assert.equal((await remove(blocked)).failed.length,1);
const otherHold = await repo.saveFactoryProduct(newReservation());
assert.equal(otherHold.sku,'4002');
await rmdir(brokenPath);
const pending = (await repo.readFactoryProducts()).find(p => p.id === blocked.id);
assert.deepEqual((await remove(pending)).deleted,[blocked.id]);
assert.equal((await repo.saveFactoryProduct(newReservation())).sku,'4001');
assert.equal((await repo.readFactoryProducts()).find(p => p.id === finalized.id).sku,'4003');
const offline = await repo.saveFactoryProduct({ ...finalized, listed:false },finalized.id);
assert.deepEqual((await remove(offline)).deleted,[finalized.id]);
assert.equal((await repo.saveFactoryProduct(newReservation())).sku,'4004');

const [single, dual, unissued] = await Promise.all([
  repo.saveFactoryProduct(make('travel','单规格')),
  repo.saveFactoryProduct(make('shoulder','双规格',{ variants: [
    { name:'Large', l:40, w:12, h:28, priceCny:42, weightKg:0.5 },
    { name:'Small', l:26, w:8, h:16, priceCny:22, weightKg:0.24 }
  ] })),
  repo.saveFactoryProduct(make('chest_waist','待发号'))
]);
assert.equal(single.sku,'');
assert.equal(dual.sku,'');
assert.match(catalogIssuesForItems([unissued], settings).errors[0].message,/待分配/);
await assert.rejects(repo.saveFactoryProduct({ ...unissued, sku:'4001' },unissued.id), /系统分配/);
await assert.rejects(repo.saveFactoryProduct({ ...dual, issueSku:true },dual.id), /规格/);

const numberedSingle = await repo.saveFactoryProduct({ ...single, issueSku:true },single.id);
const [numberedDual, old] = await Promise.all([
  repo.saveFactoryProduct({ ...dual, issueSku:true, variantType:'size', variants:dual.variants.map((v,i) => ({ ...v, suffix:2-i })) },dual.id),
  repo.saveFactoryProduct({ ...draft, issueSku:true },draft.id)
]);
assert.equal(numberedSingle.sku,'1001');
assert.equal(numberedDual.sku,'3001');
assert.equal(old.sku,'3002');
assert.equal(old.legacySku,'6003');
await assert.rejects(repo.saveFactoryProduct({ ...numberedDual, category:'travel' },dual.id), /已锁定/);
await assert.rejects(repo.saveFactoryProduct({ ...numberedDual, variants:[numberedDual.variants[0]] },dual.id), /已锁定/);
const reordered = await repo.saveFactoryProduct({ ...numberedDual, variants: numberedDual.variants.slice().reverse().map(({ weightKg, ...v }) => v) },dual.id);
assert.deepEqual(reordered.variants.map(v => [factoryOrderCode(reordered,v),v.name,v.priceCny,v.weightKg]), [['3001-1','Small',22,0.24],['3001-2','Large',42,0.5]]);
for (const search of ['SC-3001','SC 3001','3001','3001-2','SC-3001-2']) {
  assert.equal(filterFactoryProducts([reordered,old],{search,status:'all'},settings)[0].id, dual.id);
}
assert.equal(filterFactoryProducts([reordered,old],{ search:'6003',status:'all' },settings)[0].id,draft.id);
assert.deepEqual(filterFactoryProducts([numberedSingle],{ search:'1001-2',status:'all' },settings),[]);

const travelNext = await repo.saveFactoryProduct(make('travel','第二款旅行包'));
await repo.deleteFactoryProducts([{ id:numberedSingle.id, updatedAt:numberedSingle.updatedAt }]);
const numberedNext = await repo.saveFactoryProduct({ ...travelNext, issueSku:true },travelNext.id);
assert.equal(numberedNext.sku,'1002');
const registry = structuredClone(saved.registry);
const travel = registry.categories.find(c => c.key === 'travel');
travel.skuRanges = [1,7]; travel.skuActiveRange = 7;
saved = await config.saveTaxonomySettings({ registry, updatedAt:saved.updatedAt });
const oldRangeRemoved = structuredClone(registry);
oldRangeRemoved.categories.find(c => c.key === 'travel').skuRanges = [7];
await assert.rejects(config.saveTaxonomySettings({ registry:oldRangeRemoved, updatedAt:saved.updatedAt }),/不能移除/);
const travelSeven = await repo.saveFactoryProduct(make('travel','扩展号段'));
const extended = await repo.saveFactoryProduct({ ...travelSeven, issueSku:true },travelSeven.id);
assert.equal(extended.sku,'7001');

const current = await repo.readFactorySettings();
const full = await createCombinedFactoryPdf([numberedNext,extended,reordered],current,{ testData:true });
const separate = await createFactoryPdf([reordered],current,'shoulder',{ testData:true });
const scope = resolveFactoryExportScope([numberedNext,extended,reordered,unissued],current,{ source:'selected', productIds:[extended.id,reordered.id] });
const selected = prepareFactoryExport(scope.products,current,scope.filters);
const selectedPdf = await createCombinedFactoryPdf(scope.products,current,{ ...selected, selectionSource:scope.source, testData:true });
assert.equal(selectedPdf.plan.flatMap(chapter => chapter.items).length,2);
assert.throws(() => prepareFactoryExport([unissued],current,scope.filters), e => e.status === 422 && e.errors.some(issue => issue.message.includes('待分配')));
await writeFile(path.join(root,'combined.pdf'),full.bytes);
await writeFile(path.join(root,'shoulder.pdf'),separate.bytes);
await writeFile(path.join(root,'selected.pdf'),selectedPdf.bytes);
console.log(`PASS idempotent issuance, reservation reuse after successful deletion, retention after listing, stable suffixes and quotes, search and actual PDF.\nNUMBERING_TEST_ROOT=${root}`);
