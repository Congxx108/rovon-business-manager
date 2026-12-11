import { catalogRequest } from "./auth-fixture.mjs";
import { register } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
import { testTemplate, testBagImages } from './factory-fixtures.mjs';
register('./alias-loader.mjs', import.meta.url);
process.env.CATALOG_DATA_SOURCE = 'local';
process.env.CATALOG_TEST_DATA = 'true';
const root = await mkdtemp(path.join(os.tmpdir(), 'rovon-filter-check-'));
process.env.CATALOG_LOCAL_ROOT = root;
const model = await import('../../src/lib/catalog/factoryCatalog.js');
const repo = await import('../../src/lib/catalog/factoryRepository.js');
const { createFactoryPdf, createCombinedFactoryPdf } = await import('../../src/lib/catalog/factoryPdf.js');
const { prepareFactoryExport } = await import('../../src/lib/catalog/factoryExport.js');
const { GET } = await import('../../src/app/api/catalog/factory/products/route.js');
const { POST } = await import('../../src/app/api/catalog/factory/pdf/route.js');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
await writeFile(path.join(root, 'products.json'), JSON.stringify([{ id: '001', priceRmb: 20 }]));
const evidence = ['products.json', 'catalog-settings.json'].map(name => path.join(root, name));

await mkdir(path.join(root, 'public/uploads'), { recursive: true });
try { await copyFile('tmp/aesthetic-handoff/ROVON_Aesthetic_Design_Handoff/sample/product-original.png', path.join(root, 'public/uploads/filter-photo.png')); }
catch (e) { if (e.code !== 'ENOENT') throw e; await writeFile(path.join(root, 'public/uploads/filter-photo.png'), (await testBagImages())[0]); }
const image = '/uploads/filter-photo.png';
const product = (sku, category, material, prices, listed = true) => ({ ...model.emptyProduct(category, material, listed), id: sku, sku, images: [image], mainImage: image, colors: ['black', 'grey'], variants: prices.map((priceCny, i) => ({ name: prices.length === 2 ? ['Small', 'Large'][i] : '', l: 48+i*5, h: 28, w: 24, priceCny, image: '' })) });
const dual = product('QA-FILTER-DUAL', 'travel', 'coated_oxford', [12, 18]);
const products = [dual,
  ...[10, 11, 14.5, 15].map((v,i) => product(`QA-COATED-${i+1}`, 'travel', 'coated_oxford', [v])),
  product('QA-PU-1', 'travel', 'pu', [12.25]), product('QA-OXFORD-1', 'travel', 'oxford', [30]), product('QA-NYLON-1', 'travel', 'nylon', [16]),
  product('QA-SHOULDER-COATED', 'shoulder', 'coated_oxford', [14.25]), product('QA-SHOULDER-PU', 'shoulder', 'pu', [21]),
  product('QA-CHEST-COATED', 'chest_waist', 'coated_oxford', [50]), product('QA-CHEST-NYLON', 'chest_waist', 'nylon', [12]),
  product('QA-UNLISTED', 'travel', 'coated_oxford', [12], false),
  { ...product('QA-EXCLUDED-BAD', 'travel', 'nylon', [200]), mainImage: '' },
  product('QA-NO-PRICE', 'travel', 'coated_oxford', [null]),
];
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(products));
await writeFile(path.join(root, 'catalog-settings.json'), JSON.stringify({ exchangeRate: 6.6 }));
const before = Object.fromEntries(await Promise.all(evidence.map(async f => [f, sha(await readFile(f))])));
let settings = await repo.readFactorySettings();
settings.categoryOptions.shoulder.autoContents = false;
await repo.saveFactorySettings(settings);
for (const [i,c] of model.FACTORY_CATEGORIES.entries()) for (const slot of ['cover', 'about', 'backCover']) settings = await repo.saveFactoryTemplate(c.key, slot, new File([await testTemplate(c.key, slot, i)], 'template.png', { type: 'image/png' }), (await repo.readFactorySettings()).updatedAt);
const ids = items => items.map(p => p.id);
const selected = f => model.selectCatalogProducts(products, f);
for (const [min,max,hit] of [[10,15,true],[15,20,true],[13,17,false],[12,18,true],[12,12,true],[18,18,true],[12.01,17.99,false]]) assert.equal(model.selectCatalogProducts([dual], { priceMin:min, priceMax:max }).length, Number(hit));
assert.deepEqual(model.selectCatalogProducts([dual], { priceMin:15 })[0], dual);
assert.equal(selected({ category:'shoulder' }).length, 2);
assert.equal(selected({ priceMin:'14.25', priceMax:'14.50' }).length, 2);
assert.equal(selected({ materials:['oxford'] }).length, 1);
assert.deepEqual(ids(selected({category:'travel',materials:['coated_oxford'],priceMin:15,priceMax:20})), ['QA-FILTER-DUAL','QA-COATED-4']);
assert.equal(selected({materials:['coated_oxford']}).length, 8);
assert.equal(selected({materials:['coated_oxford'],priceMin:10,priceMax:15}).length, 6);
assert.equal(selected({priceMin:18}).some(p=>p.id===dual.id), true);
assert.equal(selected({priceMax:11}).length, 2);
assert.equal(selected({priceMin:0,priceMax:0}).length, 0);
assert.equal(model.normalizeFactoryFilters({priceMin:''}).priceMin, null);
assert.equal(model.normalizeFactoryFilters({priceMin:'0'}).priceMin, 0);
assert.equal(selected({materials:[]}).length, 0);
assert.deepEqual(ids(selected({materials:model.MATERIALS.map(m=>m.key)})),ids(selected({})));
assert.equal(selected({priceMin:999}).length, 0);
assert.equal(selected({}).some(p=>p.id==='QA-NO-PRICE'), true);
assert.equal(selected({priceMin:0}).some(p=>p.id==='QA-NO-PRICE'), false);
for (const invalid of [{priceMin:-1},{priceMax:'abc'},{priceMin:'NaN'},{priceMin:'Infinity'},{priceMin:'1e2'},{priceMin:'0x10'},{priceMin:'1.234'},{priceMax:true},{priceMin:18,priceMax:12},{materials:null},{materials:['bogus']},{category:'bogus'}]) assert.throws(()=>model.normalizeFactoryFilters(invalid));
assert.throws(()=>model.normalizeFactoryFilters(null));
assert.equal(model.filterFactoryProducts(products,{status:'unlisted',materials:['coated_oxford'],priceMin:12,priceMax:12}).length,1);
assert.deepEqual(model.catalogTargets(products,{materials:['coated_oxford'],priceMin:10,priceMax:15}).map(c=>c.key),['travel','shoulder']);
assert.deepEqual(model.catalogTargets(products,{materials:['coated_oxford']}).map(c=>c.key),['travel','shoulder','chest_waist']);
const filters={category:'',priceMin:'10',priceMax:'15',materials:['pu','coated_oxford']};
// A reusable selected snapshot preserves full-product quotes and preflight rules.
const snapshot = selected(filters), snapshotBefore = JSON.stringify(snapshot);
const travelSnapshot = snapshot.filter(p => p.category === 'travel');
assert.equal(travelSnapshot.find(p => p.id === dual.id).variants.length, 2);
assert.deepEqual(model.catalogPlanForItems(travelSnapshot, 4).map(c => ({ material: c.material.key, start: c.startPage, pages: c.pages.length, skus: c.items.map(p => p.sku) })), [
  { material: 'pu', start: 4, pages: 1, skus: ['QA-PU-1'] },
  { material: 'coated_oxford', start: 5, pages: 2, skus: ['QA-COATED-1', 'QA-COATED-2', 'QA-FILTER-DUAL', 'QA-COATED-3', 'QA-COATED-4'] }
]);
assert.deepEqual(model.catalogIssuesForItems(travelSnapshot, settings), { errors: [], warnings: [] });
assert.equal(JSON.stringify(snapshot), snapshotBefore);
// The management order must match a full export, including custom registry order.
const registry = { categories: [...model.FACTORY_CATEGORIES].reverse(), materials: [...model.MATERIALS].reverse() };
const tieA = { ...product('QA-TIE', 'shoulder', 'pu', [12]), id: 'tie-a' };
const tieB = { ...tieA, id: 'tie-b' };
const legacy = product('QA-LEGACY', 'unregistered', 'pu', [1]);
const mixed = [legacy, tieB, ...products.slice().reverse(), tieA];
const mixedBefore = JSON.stringify(mixed);
const ordered = model.sortFactoryProductsForCatalog(mixed, registry);
const expectedOrder = registry.categories.flatMap(c => model.catalogPlanForItems(mixed.filter(p => p.category === c.key), 3, registry).flatMap(chapter => chapter.items));
assert.deepEqual(ids(ordered), [...ids(expectedOrder), legacy.id]);
assert.ok(ordered.indexOf(tieA) < ordered.indexOf(tieB));
assert.ok(ordered.some(p => !p.listed));
assert.equal(JSON.stringify(mixed), mixedBefore);
const blankA = { ...product('', 'shoulder', 'pu', [12]), id: 'blank-a' }, blankB = { ...blankA, id: 'blank-b' };
const lowDual = { ...product('QA-LOW-DUAL', 'shoulder', 'pu', [30, 11]), id: 'low-dual' };
const noPrice = { ...product('QA-NO-PRICE', 'shoulder', 'pu', [null]), id: 'no-price' };
assert.deepEqual(ids(model.sortFactoryProductsForCatalog([tieB, noPrice, blankB, lowDual, tieA, blankA], registry)), ['low-dual', 'blank-a', 'blank-b', 'tie-a', 'tie-b', 'no-price']);
const exported = prepareFactoryExport(snapshot, settings, {});
assert.deepEqual(ids(model.sortFactoryProductsForCatalog(snapshot, settings)), exported.targets.flatMap(category => model.catalogPlanForItems(snapshot.filter(p => p.category === category.key), 3, settings).flatMap(chapter => ids(chapter.items))));
console.log('PASS management/full-export order, runtime registry order, price/SKU/ID ties, drafts, legacy fallback and immutable input');
assert.deepEqual(prepareFactoryExport(products,settings,filters).targets.map(c=>c.key),['travel','shoulder']);
assert.throws(()=>prepareFactoryExport(products,settings,{materials:[]}),/没有匹配/);
const brokenDual={...structuredClone(dual),variants:[dual.variants[0],{...dual.variants[1],priceCny:null}]};
assert.equal(model.selectCatalogProducts([brokenDual],{priceMin:12,priceMax:12}).length,1);
assert.ok(model.catalogIssues([brokenDual],'travel',settings,{priceMin:12,priceMax:12}).errors.some(x=>/每个尺寸/.test(x.message)));
assert.throws(()=>prepareFactoryExport([dual,{...product('QA-LATER-BAD','shoulder','coated_oxford',[12]),mainImage:''}],settings,filters),e=>e.status===422&&e.errors.some(x=>x.category==='shoulder'));
const omissions={...structuredClone(dual),colors:[],variants:dual.variants.map(v=>({...v,l:null}))};
assert.throws(()=>prepareFactoryExport([omissions],settings,filters),e=>e.warnings.length>0);
assert.equal(prepareFactoryExport([omissions],settings,filters,true).targets.length,1);
console.log('PASS independent/composed filters, 12/18 gaps/boundaries/decimals, empty ≠ 0, materials none/all, unchanged full product, exclusions and full preflight');
const request = (url, body) => {const r=catalogRequest(`http://localhost${url}`,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});r.cookies={get:()=>undefined};return r;};
for(const f of [{category:'travel'}, {priceMin:15,priceMax:20}, {materials:['coated_oxford']}, filters, {materials:[]}, {priceMin:13,priceMax:17,materials:['coated_oxford']}]) {
  const params=new URLSearchParams({category:f.category||'',priceMin:String(f.priceMin??''),priceMax:String(f.priceMax??''),materials:JSON.stringify(f.materials??model.MATERIALS.map(m=>m.key)),status:'listed'});
  const r=await GET(request(`/api/catalog/factory/products?${params}`));assert.equal(r.status,200);assert.deepEqual(ids(await r.json()),ids(selected(f)));
}
for (const f of [{materials:[]},{priceMin:999}]) {const r=await POST(request('/api/catalog/factory/pdf',{filters:f}));assert.equal(r.status,422);assert.match((await r.json()).error,/没有匹配/);}
for (const f of [{priceMin:-1},{priceMin:20,priceMax:10},{materials:'coated_oxford'},null]) {const r=await POST(request('/api/catalog/factory/pdf',{filters:f}));assert.equal(r.status,400);}
assert.equal((await GET(request('/api/catalog/factory/products?priceMin=-1'))).status,400);
// Real endpoint preflight across the whole batch, including missing second quote.
await writeFile(path.join(root,'factory-products.json'),JSON.stringify([dual,{...product('QA-LATER-BAD','shoulder','coated_oxford',[12]),mainImage:''}]));
const laterBad=await POST(request('/api/catalog/factory/pdf',{filters}));assert.equal(laterBad.status,422);assert.match(laterBad.headers.get('Content-Type'),/application\/json/);assert.ok((await laterBad.json()).errors.some(e=>e.category==='shoulder'));
await writeFile(path.join(root,'factory-products.json'),JSON.stringify([brokenDual]));
const secondBad=await POST(request('/api/catalog/factory/pdf',{filters:{priceMin:12,priceMax:12},allowOmissions:true}));assert.equal(secondBad.status,422);
const completeProducts=products.filter(p=>p.sku!=='QA-NO-PRICE');
await writeFile(path.join(root,'factory-products.json'),JSON.stringify(completeProducts));
const unlimited=await POST(request('/api/catalog/factory/pdf',{filters:{materials:['coated_oxford']}}));assert.equal(unlimited.status,200);
const unlimitedEvents=(await unlimited.text()).trim().split('\n').map(JSON.parse);assert.deepEqual(unlimitedEvents.filter(e=>e.type==='done').map(e=>e.category),['travel','shoulder','chest_waist']);assert.ok(!unlimitedEvents.some(e=>e.type==='error'));
await writeFile(path.join(root,'factory-products.json'),JSON.stringify(products));
// Ignore a forged client product list: only authoritative repository data enters PDFs.
const response=await POST(request('/api/catalog/factory/pdf',{filters,products:[{sku:'FORGED-CLIENT'}]}));assert.equal(response.status,200);
// A disk change after the request starts must not change later category PDFs.
await writeFile(path.join(root,'factory-products.json'),JSON.stringify(products.map(p=>p.id==='QA-SHOULDER-COATED'?{...p,variants:[{...p.variants[0],priceCny:99}]}:p)));
const events=(await response.text()).trim().split('\n').map(JSON.parse);
assert.ok(!events.some(e=>e.type==='error'));assert.deepEqual(events.filter(e=>e.type==='done').map(e=>e.category),['travel','shoulder']);assert.equal(events.at(-1).type,'complete');
await writeFile(path.join(root,'factory-products.json'),JSON.stringify(products));
const decoded=(doc,i)=>{const cs=doc.getPage(i).node.Contents();return cs.asArray().map(ref=>Buffer.from(decodePDFRawStream(doc.context.lookup(ref)).decode()).toString('latin1')).join('\n');};
const outputs=[],output=process.argv.includes('--review')?'output/pdf':path.join(root,'pdf');await mkdir(output,{recursive:true});
for(const event of events.filter(e=>e.type==='done')){
  const bytes=Buffer.concat(events.filter(e=>e.type==='chunk'&&e.category===event.category).map(e=>Buffer.from(e.data,'base64'))),doc=await PDFDocument.load(bytes);
  const direct=await createFactoryPdf(products,settings,event.category,{filters,testData:true});
  assert.equal(doc.getPageCount(),direct.pageCount);assert.deepEqual(direct.plan.map(c=>c.material.key),event.category==='travel'?['pu','coated_oxford']:['coated_oxford']);
  assert.match(event.fileName,/_CNY_10.00-15.00_MAT_pu-coated_oxford_TEST.pdf$/);
  for(const [slot,index] of [['cover',0],['about',1],['backCover',doc.getPageCount()-1]]){
    assert.doesNotMatch(decoded(doc,index),/\b(BT|Tj|TJ)\b/);
    const resource=doc.getPage(index).node.Resources().lookup(PDFName.of('XObject')),ref=resource.entries()[0][1],actual=doc.context.lookup(ref);
    const png=await repo.readFactoryImage(settings.templates[event.category][slot]);
    const templateDoc=await PDFDocument.create(),embedded=await templateDoc.embedPng(png);await templateDoc.flush();
    assert.equal(sha(actual.contents),sha(templateDoc.context.lookup(embedded.ref).contents));
  }
  if(event.category==='travel')for(const [i,c] of direct.plan.entries())assert.equal(doc.context.lookup(doc.getPage(2).node.Annots().get(i)).get(PDFName.of('Dest')).get(0).toString(),doc.getPage(c.startPage-1).ref.toString());
  else assert.match(decoded(doc,2),/TEXTURE|BT/);
  const file=path.join(output,`ROVON_Filter_${event.category}_CNY10-15_TEST.pdf`);await writeFile(file,bytes);outputs.push({category:event.category,file,pageCount:doc.getPageCount(),chapters:direct.plan.map(c=>({material:c.material.key,count:c.items.length,startPage:c.startPage,pages:c.pages.length})),skus:direct.plan.flatMap(c=>c.items.map(p=>p.sku))});
}
const storedBefore=sha(await readFile(path.join(root,'factory-products.json'))),settingsBefore=sha(await readFile(path.join(root,'factory-settings.json')));
// Combined output keeps one authoritative selection and one template set.
for (const body of [{exportMode:'bogus',filters},{exportMode:null,filters},{exportMode:'combined',filters:{category:'travel'}},{exportMode:'combined',filters,templateCategory:'bogus'}]) assert.equal((await POST(request('/api/catalog/factory/pdf',body))).status,400);
for (const f of [{materials:[]},{priceMin:999}]) assert.equal((await POST(request('/api/catalog/factory/pdf',{filters:f,exportMode:'combined'}))).status,422);
await writeFile(path.join(root,'factory-products.json'),JSON.stringify([dual,{...product('QA-COMBINED-BAD','shoulder','coated_oxford',[12]),mainImage:''}]));
const combinedBad=await POST(request('/api/catalog/factory/pdf',{filters,exportMode:'combined'}));assert.equal(combinedBad.status,422);assert.match(combinedBad.headers.get('Content-Type'),/application\/json/);
await writeFile(path.join(root,'factory-products.json'),JSON.stringify(products));
const combinedResponse=await POST(request('/api/catalog/factory/pdf',{filters,exportMode:'combined',templateCategory:'travel',products:[{sku:'FORGED-CLIENT'}]}));assert.equal(combinedResponse.status,200);
await writeFile(path.join(root,'factory-products.json'),JSON.stringify(products.map(p=>p.id==='QA-SHOULDER-COATED'?{...p,variants:[{...p.variants[0],priceCny:99}]}:p)));
const combinedEvents=(await combinedResponse.text()).trim().split('\n').map(JSON.parse);
assert.ok(!combinedEvents.some(e=>e.type==='error'));assert.deepEqual(combinedEvents.filter(e=>e.type==='done').map(e=>e.category),['combined']);assert.deepEqual(combinedEvents.at(-1),{type:'complete',count:1});
assert.equal(combinedEvents.filter(e=>e.type==='progress').at(-1).done,7);
const combinedBytes=Buffer.concat(combinedEvents.filter(e=>e.type==='chunk').map(e=>Buffer.from(e.data,'base64'))),combinedDoc=await PDFDocument.load(combinedBytes);
assert.match(combinedEvents.find(e=>e.type==='done').fileName,/^ROVON_Combined_Collection_.*_CNY_10.00-15.00_MAT_pu-coated_oxford_TEST.pdf$/);
const directCombined=await createCombinedFactoryPdf(products,settings,{filters,templateCategory:'travel',testData:true});
assert.deepEqual(directCombined.plan.map(c=>[c.category.key,c.material.key,c.chapterNumber]),[['travel','pu',1],['travel','coated_oxford',2],['shoulder','coated_oxford',1]]);
assert.equal(directCombined.plan.flatMap(c=>c.items).find(p=>p.sku===dual.sku).variants.length,2);
assert.equal(combinedDoc.getPageCount(),directCombined.pageCount);
for (const [i,c] of directCombined.plan.entries()) assert.equal(combinedDoc.context.lookup(combinedDoc.getPage(2).node.Annots().get(i)).get(PDFName.of('Dest')).get(0).toString(),combinedDoc.getPage(c.startPage-1).ref.toString());
for(const [slot,index] of [['cover',0],['about',1],['backCover',combinedDoc.getPageCount()-1]]){
  assert.doesNotMatch(decoded(combinedDoc,index),/\b(BT|Tj|TJ)\b/);
  const resource=combinedDoc.getPage(index).node.Resources().lookup(PDFName.of('XObject')),image=combinedDoc.context.lookup(resource.entries()[0][1]);
  const templateDoc=await PDFDocument.create(),embedded=await templateDoc.embedPng(await repo.readFactoryImage(settings.templates.travel[slot]));await templateDoc.flush();
  assert.equal(sha(image.contents),sha(templateDoc.context.lookup(embedded.ref).contents));
}
await writeFile(path.join(root,'factory-products.json'),JSON.stringify(products));
const noToc=await createCombinedFactoryPdf(products,settings,{filters,templateCategory:'shoulder',testData:true});assert.equal(noToc.contentsPageCount,0);assert.equal(noToc.pageCount,directCombined.pageCount-1);assert.equal(noToc.plan[0].startPage,3);
const materialOnly=await createCombinedFactoryPdf(completeProducts,settings,{filters:{materials:['coated_oxford']},testData:true});assert.deepEqual(materialOnly.plan.map(c=>c.category.key),['travel','shoulder','chest_waist']);assert.equal(materialOnly.plan.flatMap(c=>c.items).some(p=>p.sku==='QA-CHEST-COATED'),true);
const fullProducts=model.FACTORY_CATEGORIES.flatMap(c=>model.MATERIALS.map((m,i)=>product(`QA-MERGED-${c.key.toUpperCase()}-${i+1}`,c.key,m.key,[20+i])));
const fullBefore=JSON.stringify(fullProducts),full=await createCombinedFactoryPdf(fullProducts,settings,{filters:{},templateCategory:'travel',testData:true}),fullDoc=await PDFDocument.load(full.bytes);
assert.deepEqual(ids(model.sortFactoryProductsForCatalog(fullProducts.slice().reverse(), settings)), ids(full.plan.flatMap(chapter => chapter.items)));
assert.equal(JSON.stringify(fullProducts),fullBefore);assert.equal(full.contentsPageCount,2);assert.equal(full.pageCount,17);assert.equal(fullDoc.getPageCount(),17);
assert.deepEqual(full.plan.map(c=>c.startPage),Array.from({length:12},(_,i)=>i+5));
for(const [index,page] of [fullDoc.getPage(2),fullDoc.getPage(3)].entries()){
  const chapters=full.plan.filter(c=>c.tocPageIndex===index);assert.equal(page.node.Annots().size(),chapters.length);
  for(const [i,c] of chapters.entries())assert.equal(fullDoc.context.lookup(page.node.Annots().get(i)).get(PDFName.of('Dest')).get(0).toString(),fullDoc.getPage(c.startPage-1).ref.toString());
}
await writeFile(path.join(root,'pdf/ROVON_Combined_Filter_TEST.pdf'),combinedBytes);
await writeFile(path.join(root,'pdf/ROVON_Combined_All_Materials_TEST.pdf'),full.bytes);
console.log('PASS one combined stream/PDF, filtered full variants, server snapshot, one chosen template set, all-category material-only, repeated materials, 12 chapters/two-page TOC links, omitted TOC, no empty/invalid/partial export');
const none=await POST(request('/api/catalog/factory/pdf',{filters:{materials:[]}}));assert.equal(none.status,422);
assert.equal(sha(await readFile(path.join(root,'factory-products.json'))),storedBefore);assert.equal(sha(await readFile(path.join(root,'factory-settings.json'))),settingsBefore);
for(const [f,hash] of Object.entries(before))if(!process.argv.includes('--review')||!/^output\/pdf\/ROVON_Filter_/.test(f))assert.equal(sha(await readFile(f)),hash,`preserve ${f}`);
const report=JSON.stringify({root,filters,outputs,preservedEvidence:Object.keys(before),checks:'PASS'},null,2);
await writeFile(path.join(root,'results.json'),report);
if(process.argv.includes('--review')){await mkdir('tmp/pdfs/filter-20261004',{recursive:true});await writeFile('tmp/pdfs/filter-20261004/results.json',report);}
console.log('PASS query/API equality, invalid/no-match rejection, batch authority/snapshot, material chapters/physical links, independent image-only templates, original/historical hashes');
console.log(`ISOLATED_FILTER_ROOT=${root}`);
console.log(JSON.stringify(outputs));
