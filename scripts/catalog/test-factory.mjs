import { register } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { testBagImages, testTemplate } from './factory-fixtures.mjs';
register('./alias-loader.mjs', import.meta.url);
process.env.CATALOG_DATA_SOURCE = 'local';
const temporary = await mkdtemp(path.join(os.tmpdir(), 'rovon-factory-check-'));
process.env.CATALOG_LOCAL_ROOT = temporary;
await writeFile(path.join(temporary, 'catalog-settings.json'), JSON.stringify({ exchangeRate: 8, whatsapp: '', email: '' }));
await writeFile(path.join(temporary, 'products.json'), JSON.stringify([{ id: '001', priceRmb: 20, image: '/uploads/fixture.png' }]));
const legacyBefore = createHash('sha256').update(await readFile(path.join(temporary, 'products.json'))).digest('hex');
const legacySettingsBefore = createHash('sha256').update(await readFile(path.join(temporary, 'catalog-settings.json'))).digest('hex');
const model = await import('../../src/lib/catalog/factoryCatalog.js');
const repo = await import('../../src/lib/catalog/factoryRepository.js');
const { createFactoryPdf } = await import('../../src/lib/catalog/factoryPdf.js');
assert.throws(()=>model.usd(100,1e-310),/美元价格超出/);
assert.throws(()=>model.usd(100,1e-25),/美元价格超出/);
const { PDFDocument, PDFName, decodePDFRawStream } = await import('pdf-lib');
const appearance = await import('../../src/lib/catalog/factoryAppearance.js');
const sharp = (await import('sharp')).default;
const testImage = (await testBagImages())[0];
const uploadBytes = await sharp(testImage).rotate().resize(1600,1600,{fit:'inside'}).jpeg({quality:88}).toBuffer();
const file = new File([uploadBytes], 'check.jpg', { type: 'image/jpeg' });
const main = await repo.uploadFactoryImage(file);
const detail = await repo.uploadFactoryImage(file);
let settings = await repo.readFactorySettings();
assert.equal(settings.exchangeRate, 8, 'inherit actual local setting');
let p = await repo.saveFactoryProduct({ ...model.emptyProduct('travel', 'coated_oxford'), sku: ' qa-actual-001 ', images: [main, detail], mainImage: main, variants: [{ name: '', l: 48, h: 28, w: 24, priceCny: 70, image: '' }], colors: ['black','grey'], feature: { text: 'Detachable Strap', icon: 'strap' }, listed: true });
assert.equal(p.sku, 'QA-ACTUAL-001');
assert.equal((await repo.readFactoryProducts())[0].variants[0].h, 28);
const identity = p.id, created = p.createdAt;
await assert.rejects(repo.saveFactoryProduct({ ...p, id: undefined }), /货号重复/);
p = await repo.saveFactoryProduct({ ...p, sku: 'QA-EDITED-001', mainImage: detail, material: 'nylon', colors: ['white','beige'], variants: [{ name: 'Small', l: 45, h: 26, w: 22, priceCny: 62 }, { name: 'Large', l: 55, h: 32, w: 27, priceCny: 84, image: main }] }, p.id);
assert.equal(p.id, identity); assert.equal(p.createdAt, created); assert.equal((await repo.readFactoryProducts()).length, 1);
assert.equal(p.images.length, 2); assert.equal(p.mainImage, detail); assert.equal(model.usd(p.variants[0].priceCny, 8), '7.75');
await assert.rejects(repo.saveFactoryProduct({ ...p, updatedAt: 'stale', title: 'old' }, p.id), /其他窗口/);
p = await repo.saveFactoryProduct({ ...p, listed: false }, p.id);
assert.equal(model.catalogPlan(await repo.readFactoryProducts(), 'travel').length, 0);
p = await repo.saveFactoryProduct({ ...p, listed: true, variants: [p.variants[0]] }, p.id);
assert.equal(p.id, identity); assert.equal(p.variants.length, 1);
assert.equal(model.filterFactoryProducts([p], { search: 'edited', category: 'travel', material: 'nylon', status: 'listed' }).length, 1);
assert.equal(model.filterFactoryProducts([p], { status: 'unlisted' }).length, 0);
const next = model.emptyProduct(p.category, p.material, p.listed);
assert.equal(next.sku, ''); assert.equal(next.images.length, 0); assert.equal(next.variants[0].priceCny, ''); assert.equal(next.listed, true);
await assert.rejects(repo.saveFactorySettings({ ...settings, exchangeRate: 0 }), /汇率/);
settings = await repo.saveFactorySettings({ ...settings, exchangeRate: 6.6, colors: [...settings.colors, { key: 'olive', zh: '橄榄绿', en: 'Olive', hex: '#7A8061' }] });
assert.equal((await repo.readFactorySettings()).exchangeRate, 6.6);
await assert.rejects(repo.saveFactorySettings({ ...settings, colors: settings.colors.filter(c => c.key !== 'white') }), /不能移除/);
settings = await repo.saveFactoryTemplate('travel', 'cover', file, (await repo.readFactorySettings()).updatedAt);
assert.ok(settings.templates.travel.cover);
assert.deepEqual((await repo.readFactorySettings()).templates, settings.templates);
settings = await repo.clearFactoryTemplate('travel','cover', (await repo.readFactorySettings()).updatedAt);
assert.equal(settings.templates.travel.cover,'');
assert.equal(createHash('sha256').update(await readFile(path.join(temporary, 'products.json'))).digest('hex'), legacyBefore);
assert.equal(createHash('sha256').update(await readFile(path.join(temporary, 'catalog-settings.json'))).digest('hex'), legacySettingsBefore);
console.log('PASS persistent identity, edits, images, single/double, relisting, conflicts, filters, settings, legacy hashes');

const geometry = await testBagImages();
const images = await Promise.all(geometry.map((bytes,i)=>repo.uploadFactoryImage(new File([bytes],`test-geometry-${i}.png`,{type:'image/png'}))));
const base = { ...model.emptyProduct('travel','coated_oxford'), mainImage: images[0], images, colors: ['black','grey'], listed: true };
const fixtures = Array.from({ length: 6 }, (_, i) => ({ ...base, id: `test-${i}`, sku: `QA-TEST-${String(i+1).padStart(3,'0')}`, mainImage:images[i%4], material: i === 5 ? 'nylon' : 'coated_oxford', variants: [{ name: '', l: 48+i, h: 28, w: 24, priceCny: 60+i*5 }], feature: { text: model.FEATURES[i].en, icon: model.FEATURES[i].key } }));
fixtures[3].variants = [{ name:'Small', l:45,h:26,w:22,priceCny:75 },{ name:'Large', l:55,h:32,w:27,priceCny:84 }];
const plan = model.catalogPlan([...fixtures].reverse(), 'travel');
assert.deepEqual(plan.map(c => [c.startPage,c.pages.length]), [[3,2],[5,1]]);
assert.deepEqual(plan[0].pages[0].map(p => p.sku), fixtures.slice(0,4).map(p => p.sku));
assert.equal(model.catalogIssues(fixtures,'travel',settings).errors.length,0);
await assert.rejects(createFactoryPdf([{...fixtures[0], mainImage:'/uploads/no-image.jpg'}],settings,'travel'), /图片读取失败/);
await assert.rejects(createFactoryPdf([{...fixtures[0], colors:[],variants:[{priceCny:22}]}],settings,'travel'), /目录资料/);
const omitPdf = await createFactoryPdf([{...fixtures[0], colors:[],variants:[{priceCny:22}]}],settings,'travel',{allowOmissions:true,testData:true});
assert.ok(omitPdf.bytes.length);
// Regression artifacts stay isolated; never overwrite historical review evidence.
const output = path.join(temporary,'pdf'); await mkdir(output,{recursive:true});
const result = await createFactoryPdf(fixtures,settings,'travel',{testData:true,versionDate:'2026-10-02'});
const scratch=path.join(temporary,'scratch');await mkdir(scratch,{recursive:true});
const pdfPath = path.join(scratch,'pagination_TEST.pdf'); await writeFile(pdfPath,result.bytes);
const doc = await PDFDocument.load(result.bytes); assert.equal(doc.getPageCount(),result.pageCount); assert.equal(result.pageCount,7); assert.deepEqual([doc.getPage(3).getWidth(),doc.getPage(3).getHeight()],[600,800]);
console.log('PASS PDF 3:4, four cards, 5+1 chapter pagination, omission opt-in and image errors');
const stress = fixtures.slice(0,4).map(p=>structuredClone(p));
stress[0].sku='QA-LONG-SKU-32-CHARACTERS-000001';
stress[0].feature={text:'Custom feature with a long English name!',icon:'generic'};
stress[0].colors=settings.colors.map(c=>c.key);
stress[1].variants[0]={name:'',l:123.45,h:234.56,w:345.67,priceCny:123.45};
stress[3].variants[0].name='Custom Small'; stress[3].variants[1].name='Custom Large';
const edge = await createFactoryPdf(stress,settings,'travel',{testData:true,versionDate:'2026-10-02'});
await writeFile(path.join(scratch,'Layout_Edges_TEST.pdf'),edge.bytes);
const imageSmall = await sharp(testImage).resize(900,900,{fit:'inside'}).jpeg({quality:90}).toBuffer();
const large = Array.from({length:300},(_,i)=>({ ...fixtures[i%5], id:`load-${i}`, sku:`QA-LOAD-${String(i).padStart(3,'0')}`, material:model.MATERIALS[Math.floor(i/75)].key, mainImage:`test-memory-${i}`, variants:[{name:'',l:48,h:28,w:24,priceCny:50+i}] }));
let progress=0; const start=Date.now();
const many = await createFactoryPdf(large,settings,'travel',{testData:true,versionDate:'2026-10-02',imageLoader:async()=>imageSmall,onProgress:()=>progress++});
assert.equal(progress,300); assert.equal(many.pageCount,80);
const manyDoc=await PDFDocument.load(many.bytes),textureRefs=new Set();
for(const chapter of many.plan){
  const refs=new Set();
  for(let i=chapter.startPage-1;i<chapter.startPage-1+chapter.pages.length;i++){
    const xobjects=manyDoc.getPage(i).node.Resources().lookup(PDFName.of('XObject'));
    const textures=xobjects.entries().filter(([,ref])=>{const image=manyDoc.context.lookup(ref);return image.dict.get(PDFName.of('Width'))?.asNumber()===405&&image.dict.get(PDFName.of('Height'))?.asNumber()===80;});
    assert.equal(textures.length,1,'exactly one decorative strip on each body page');
    refs.add(textures[0][1].toString());textureRefs.add(textures[0][1].toString());
  }
  assert.equal(refs.size,1,'all pages of a chapter share one texture image object');
}
assert.equal(textureRefs.size,4,'80-page book embeds four texture image objects total');
assert.ok(manyDoc.catalog.get(PDFName.of('Names')),'texture attribution attached to actual export');
await writeFile(path.join(scratch,'300_Styles_TEST.pdf'),many.bytes);
console.log(`PASS 300 unique image URLs, ${many.pageCount} pages, ${(many.bytes.length/1024/1024).toFixed(2)} MB, ${Date.now()-start} ms`);
const {embedFactoryFonts}=await import('../../src/lib/catalog/factoryFonts.js');
const {skuLines,measureBodyHeader,planBodyPages}=await import('../../src/lib/catalog/factoryBody.js');
const measuredDoc=await PDFDocument.create(),measuredFonts=await embedFactoryFonts(measuredDoc,'lato');
for(const m of model.MATERIALS){
  const font=measuredFonts.materials[m.key].sku,size=settings.typography.roles.sku.size;
  for(const value of ['QA-LONG-SKU-32-CHARACTERS-000001','ABCDEFGHIJKLMNOPQRSTUV0123456789','QA/ALPHA.BETA_LONG-SKU-000001']){
    const lines=skuLines(font,value,size,266);
    assert.equal(lines.join(''),value,'SKU separator/digit preservation');
    assert.ok(lines.every(line=>font.widthOfTextAtSize(line,size)<=266));
    assert.ok(!/^\d{1,4}$/.test(lines.at(-1)),'no short numeric tail');
    if(value.startsWith('QA-'))assert.ok(lines.slice(0,-1).every(line=>/[-._/]$/.test(line)),'meaningful break positions');
  }
  const pair=stress.slice(0,2).map(p=>({...structuredClone(p),material:m.key}));
  const body=planBodyPages(pair,settings,measuredFonts,model.FACTORY_CATEGORIES[1],m,1)[0];
  const [left,right]=body.rows[0].cells;
  assert.equal(left.sku.r.size,15.5);assert.equal(left.materialY,right.materialY);
  assert.equal(left.rows[0].sizeY,right.rows[0].sizeY);
  for(const k of ['priceY','cnyY'])assert.equal(left.quote[k],right.quote[k]);
  assert.equal(left.colorsY,right.colorsY);
  assert.equal(body.header.title.lines.length,1);
  assert.ok(body.header.title.r.font.widthOfTextAtSize(body.header.title.lines[0],body.header.title.r.size)<=408);
  assert.equal(body.header.ruleY,77);assert.equal(body.header.top,93);
  assert.equal(body.header.title.r.size,31,'the category uses one title size across its material chapters');
  const mixed=stress.slice(0,2).map(p=>({...structuredClone(p),material:m.key}));
  mixed[1].variants=[{name:'Custom Small',l:48,h:28,w:24,priceCny:38},{name:'Custom Large',l:55,h:32,w:27,priceCny:48}];
  for(const page of planBodyPages(mixed,settings,measuredFonts,model.FACTORY_CATEGORIES[1],m,1))for(const row of page.rows)for(const cell of row.cells){
    for(let i=1;i<cell.rows.length;i++)assert.ok(cell.rows[i].sizeY>=cell.rows[i-1].sizeY+cell.rows[i-1].size.height+16,'the next spec starts after all lines of the previous spec');
    if(cell.p.variants.length===2){
      assert.match(cell.rows[0].size.lines.join(' '),/^Custom Small.*L48\s*×\s*H28\s*×\s*W24\s+cm$/);
      assert.match(cell.rows[1].size.lines.join(' '),/^Custom Large.*L55\s*×\s*H32\s*×\s*W27\s+cm$/);
      assert.deepEqual(cell.quote.c.lines,['CNY 38.00 & 48.00 / pc']);
    }
    if(cell.p.variants.length===2&&!cell.wideSpecifications&&!cell.fullMaterial&&!cell.stacked){
      assert.ok(cell.mat.lines.every(line=>cell.mat.r.font.widthOfTextAtSize(line,cell.mat.r.size)<=cell.dividerX-6));
    }
    if(cell.p.colors.length>2)assert.ok(cell.colorBlock.rows.some(colors=>colors.some(color=>color.x>cell.dividerX)),'colors use the quote-side width too');
  }
  console.log('PASS '+m.key+' semantic SKU '+JSON.stringify(left.sku.lines)+', long heading and paired specification/price alignment');
}
const demoCategory=model.FACTORY_CATEGORIES[0], demoMaterial=model.MATERIALS[1];
const dualSample = (sku, material, variants) => ({
  ...fixtures[0], sku, material, variants, colors:['black'], feature:{text:'',icon:'generic'},
});
const orientation = [
  {name:'Vertical',l:29,h:35,w:7,priceCny:27},
  {name:'Horizontal',l:39,h:29,w:8,priceCny:28},
];
const leather = model.MATERIALS[0];
const fourWide = ['SC-3037','SC-3038','SC-3039','SC-3040'].map(sku=>dualSample(sku,leather.key,orientation));
const widePage = planBodyPages(fourWide,settings,measuredFonts,demoCategory,leather,1);
assert.equal(widePage.length,1,'four orientation products with long labels share one page');
for(const row of widePage[0].rows)for(const cell of row.cells){
  assert.ok(cell.wideSpecifications);
  assert.deepEqual(cell.rows.map(spec=>spec.size.lines.join(' ').replaceAll('\u00a0',' ')),[
    'Vertical L29×H35×W7 cm','Horizontal L39×H29×W8 cm',
  ]);
  assert.equal(cell.quote.priceY,cell.materialY);
  assert.equal(cell.quote.cnyY,cell.rows[0].sizeY);
  assert.equal(cell.ih,settings.layout.imageHeight);
}
const pack = dualSample('SC-3049',demoMaterial.key,[
  {name:'Small',l:24,h:15,w:10,priceCny:19},{name:'Large',l:29,h:17,w:10,priceCny:20},
]);
const extraLong = dualSample('SC-3072',demoMaterial.key,[
  {name:'Small',l:16,h:20,w:7.5,priceCny:26},{name:'Large',l:20,h:25,w:8,priceCny:28},
]);
const [inline,quoteBelow] = planBodyPages([pack,extraLong],settings,measuredFonts,demoCategory,demoMaterial,2)[0].rows[0].cells;
assert.ok(inline.wideSpecifications);
assert.equal(inline.quote.priceY,inline.rows[0].sizeY);
assert.equal(inline.quote.cnyY,inline.rows[1].sizeY);
assert.ok(quoteBelow.wideSpecifications);
assert.ok(quoteBelow.quote.priceY>quoteBelow.rows[1].sizeY);
assert.equal(quoteBelow.quote.priceY,quoteBelow.quote.cnyY);
assert.ok(quoteBelow.quote.primaryRight<quoteBelow.width,'fallback quotes have separate horizontal space');
const plain=fixtures.slice(0,5).map(product=>({...product,variants:product.variants.slice(0,1),feature:{text:'',icon:'generic'},colors:['black']}));
const pages=planBodyPages(plain,settings,measuredFonts,demoCategory,demoMaterial,2);
assert.deepEqual(pages.map(page=>page.rows.map(row=>row.cells.length)),[[2,2],[1]]);
assert.deepEqual(pages.flatMap(page=>page.rows.flatMap(row=>row.cells.map(cell=>cell.p.sku))),fixtures.slice(0,5).map(product=>product.sku));
assert.ok(pages.every(page=>page.rows.every(row=>row.cells.every(cell=>cell.ih===settings.layout.imageHeight))));
const tail=pages.at(-1).rows[0];
assert.equal(tail.left+tail.cells[0].width/2,300,'the chapter tail is horizontally centered');
assert.ok(tail.top>pages.at(-1).header.top,'a one-row page is vertically centered');
const fallback=planBodyPages(fixtures.slice(0,5),settings,measuredFonts,demoCategory,demoMaterial,2);
assert.deepEqual(fallback.map(page=>page.rows.map(row=>row.cells.length)),[[2,1],[2]],'a taller card can leave the chapter split into three plus two');
const three=planBodyPages(fixtures.slice(0,3),settings,measuredFonts,demoCategory,demoMaterial,2)[0];
assert.deepEqual(three.rows.map(row=>row.cells.length),[2,1]);
assert.equal(three.rows[1].left+three.rows[1].cells[0].width/2,300);
const dual=structuredClone(fixtures[3]);
dual.variants[1].priceCny=dual.variants[0].priceCny;
const equalQuote=planBodyPages([dual],settings,measuredFonts,demoCategory,demoMaterial,2)[0].rows[0].cells[0];
assert.deepEqual(equalQuote.quote.c.lines,['CNY 75.00 / pc']);
const longHeader=measureBodyHeader(settings,measuredFonts,
  {...demoCategory,en:'Extra Long Custom English Category Name for Large Travel Bags'},
  {...demoMaterial,en:'Extra Long Material Name with a Chapter Title That Needs Wrapping'},2);
assert.ok(longHeader.title.lines.length>1&&longHeader.chapterBlock.lines.length>1);
assert.ok(longHeader.titleY+(longHeader.title.lines.length-1)*longHeader.title.r.leading<longHeader.ruleY);
assert.ok(longHeader.chapterY+(longHeader.chapterBlock.lines.length-1)*longHeader.chapterBlock.r.leading<longHeader.ruleY);
await writeFile(path.join(temporary,'factory-products.json'),JSON.stringify(fixtures));
await writeFile(path.join(temporary,'factory-settings.json'),JSON.stringify(settings));
await writeFile(path.join(temporary,'fixture-info.json'),JSON.stringify({temporary,pdfPath,main,detail}));
console.log('ISOLATED_TEST_ROOT='+temporary);

// Inspect actual page drawing streams, not merely page count.
const decodedPage=(d,index)=>{
  const entries=d.getPage(index).node.Contents();
  if(!entries)return '';
  const refs=typeof entries.asArray==='function'?entries.asArray():[entries];
  return refs.map(ref=>Buffer.from(decodePDFRawStream(d.context.lookup(ref)).decode()).toString('latin1')).join('\n');
};
function assertBlank(d,index){assert.equal(decodedPage(d,index).trim(),'','blank page must have zero drawing operators');assert.equal(d.getPage(index).node.Annots()?.size()||0,0);}
for(const index of [0,1,result.pageCount-1])assertBlank(doc,index);
assert.deepEqual(result.plan.map(c=>c.startPage),[4,6]);
assert.deepEqual(result.plan.flatMap(c=>c.pages.flat().map(p=>p.sku)),fixtures.map(p=>p.sku));
const firstDest=doc.context.lookup(doc.getPage(2).node.Annots().get(0)).get(PDFName.of('Dest'));
assert.equal(firstDest.get(0).toString(),doc.getPage(3).ref.toString(),'TOC destination is physical page 4');
const oldAccent=appearance.normalizeAppearance({exchangeRate:8,themes:{pu:'#123456'}});
assert.equal(oldAccent.materialThemes.pu.accent,appearance.DEFAULT_THEMES.pu.accent);assert.equal(oldAccent.exchangeRate,8);assert.equal(oldAccent.schemaVersion,4);
assert.equal(oldAccent.materialThemes.pu.page,appearance.DEFAULT_THEMES.pu.page);
const previousAppearance=appearance.normalizeAppearance({
  schemaVersion:3, layout:{headerHeight:90,marginTop:25,brandTracking:2,imageHeight:211},
  typography:{roles:{brand:{size:10.5},category:{size:46},sku:{size:18}}},
  materialThemes:{pu:{accent:'#123456'}},
});
assert.deepEqual([previousAppearance.layout.headerHeight,previousAppearance.layout.marginTop,previousAppearance.layout.brandTracking],[77,23,1.5]);
assert.deepEqual([previousAppearance.typography.roles.brand.size,previousAppearance.typography.roles.category.size],[9.5,39]);
assert.deepEqual([previousAppearance.layout.imageHeight,previousAppearance.typography.roles.sku.size,previousAppearance.materialThemes.pu.accent],[211,18,'#123456']);
assert.equal(appearance.normalizeAppearance({...previousAppearance,layout:{...previousAppearance.layout,headerHeight:90}}).layout.headerHeight,90);

const fourThemes=model.MATERIALS.flatMap((m,mi)=>fixtures.slice(0,4).map((p,i)=>({...structuredClone(p),id:'theme-'+mi+'-'+i,sku:'QA-'+String(mi+1)+String(i+1),material:m.key,feature:{text:'',icon:'generic'},variants:[{name:'',l:48,h:28,w:24,priceCny:70}]})));
const original=await createFactoryPdf(fourThemes,settings,'travel',{testData:true,versionDate:'2026-10-03'});
await writeFile(path.join(output,'ROVON_Four_Themes_TEST.pdf'),original.bytes);
const originalDoc=await PDFDocument.load(original.bytes);assert.equal(original.pageCount,8);
for(const index of [0,1,7])assertBlank(originalDoc,index);
assert.deepEqual(original.plan.map(c=>c.startPage),[4,5,6,7]);
const without=structuredClone(settings);without.categoryOptions.travel.autoContents=false;
const noToc=await createFactoryPdf(fourThemes,without,'travel',{testData:true,versionDate:'2026-10-03'});
await writeFile(path.join(output,'ROVON_No_Contents_TEST.pdf'),noToc.bytes);
assert.equal(noToc.pageCount,7);assert.deepEqual(noToc.plan.map(c=>c.startPage),[3,4,5,6]);
assert.equal((await PDFDocument.load(noToc.bytes)).getPage(1).node.Annots()?.size()||0,0);

const changed=structuredClone(settings);
changed.typography.font='lato';
for(const key of Object.keys(changed.typography.roles)){
  if(['brand','category','chapter'].includes(key))changed.typography.roles[key].size+=1;
  else changed.typography.roles[key].size+=0.5;
  changed.typography.roles[key].weight=key==='material'?'bold':changed.typography.roles[key].weight;
}
changed.layout.columnGap=16;changed.layout.rowGap=2;changed.layout.imagePadding=4;changed.layout.dotDiameter=10;changed.layout.iconSize=16;changed.layout.headerHeight=92;
for(const m of model.MATERIALS){changed.materialThemes[m.key].page='#FFF9F0';changed.materialThemes[m.key].image='#FFF3DC';changed.materialThemes[m.key].card='#FFFEF9';changed.materialThemes[m.key].border='#CEB49A';changed.materialThemes[m.key].divider='#BE9C78';changed.materialThemes[m.key].text='#493C34';changed.materialThemes[m.key].secondary='#78665A';changed.materialThemes[m.key].usd='#7F4335';changed.materialThemes[m.key].cny='#756C60';}
settings=await repo.saveFactorySettings(changed);
assert.deepEqual((await repo.readFactorySettings()).typography,settings.typography);
assert.deepEqual((await repo.readFactorySettings()).materialThemes,settings.materialThemes);
assert.equal((await repo.readFactorySettings()).layout.columnGap,16);
const modified=await createFactoryPdf(fourThemes,settings,'travel',{testData:true,versionDate:'2026-10-03'});
await writeFile(path.join(output,'ROVON_Font_Layout_Changed_TEST.pdf'),modified.bytes);
assert.notEqual(createHash('sha256').update(modified.bytes).digest('hex'),createHash('sha256').update(original.bytes).digest('hex'));
const modifiedDoc=await PDFDocument.load(modified.bytes);for(const index of [0,1,modified.pageCount-1])assertBlank(modifiedDoc,index);
// Reset appearance, keeping business fields and all saved template associations.
settings=await repo.saveFactorySettings({...settings,typography:structuredClone(appearance.DEFAULT_TYPOGRAPHY),layout:structuredClone(appearance.DEFAULT_LAYOUT),materialThemes:structuredClone(appearance.DEFAULT_THEMES)});
await assert.rejects(repo.saveFactorySettings({...settings,layout:{...settings.layout,iconSize:100}}),/图标尺寸/);
await assert.rejects(repo.saveFactorySettings({...settings,materialThemes:{...settings.materialThemes,pu:{...settings.materialThemes.pu,accent:'wrong'}}}),/HEX/);
const hugeInfo=structuredClone(settings);for(const k of ['sku','material','size','color','feature'])hugeInfo.typography.roles[k].size=appearance.TEXT_ROLES[k][4];
hugeInfo.layout.lineHeight=1.8;hugeInfo.layout.blockGap=10;hugeInfo.layout.headerHeight=120;
await assert.rejects(createFactoryPdf(stress,hugeInfo,'travel',{testData:true}),/容量/);
console.log('PASS actual blank drawing streams, independent TOC, physical links, legacy accent migration, persisted font/palette/layout, explicit overflow');
const largePrices=fixtures.slice(0,4).map(p=>({...structuredClone(p),variants:p.variants.map(v=>({...v,priceCny:999999}))}));
await writeFile(path.join(scratch,'Large_Prices_TEST.pdf'),(await createFactoryPdf(largePrices,settings,'travel',{testData:true})).bytes);

const categoryProducts=model.FACTORY_CATEGORIES.flatMap((c,ci)=>fixtures.slice(0,4).map((p,i)=>({...structuredClone(p),id:'category-'+ci+'-'+i,category:c.key,sku:'QA-C'+ci+'-'+i})));
for(const [ci,c] of model.FACTORY_CATEGORIES.entries())for(const slot of ['cover','about','backCover']){
  const bytes=await testTemplate(c.key,slot,ci);
  settings=await repo.saveFactoryTemplate(c.key,slot,new File([bytes],'template.png',{type:'image/png'}), (await repo.readFactorySettings()).updatedAt);
  assert.equal(settings.templateInfo[c.key][slot].width,1200);
  assert.equal(settings.templateInfo[c.key][slot].height,1600);
}
settings=await repo.readFactorySettings(); // Crucial: export the post-upload saved snapshot.
const imageFingerprint=(d,index)=>{
  const resource=d.getPage(index).node.Resources().lookup(PDFName.of('XObject'));
  return resource.entries().map(([,ref])=>{const im=d.context.lookup(ref);return createHash('sha256').update(im.contents).digest('hex');}).join('|');
};
const switched=await PDFDocument.create(),fingerprints=new Map();
for(const key of ['travel','shoulder','chest_waist','travel']){
  const out=await createFactoryPdf(categoryProducts,settings,key,{testData:true,versionDate:'2026-10-03'});
  const d=await PDFDocument.load(out.bytes);
  await writeFile(path.join(scratch,key+'_Templates_TEST.pdf'),out.bytes);
  const all=[];
  for(const index of [0,1,d.getPageCount()-1]){
    const stream=decodedPage(d,index);
    assert.doesNotMatch(stream,/\b(BT|Tj|TJ|re)\b/,'template page must contain only the image operation');
    assert.match(stream,/600 0 0 800/,'3:4 image fills entire page');
    assert.equal(d.getPage(index).node.Annots()?.size()||0,0);
    const resource=d.getPage(index).node.Resources().lookup(PDFName.of('XObject'));
    const im=d.context.lookup(resource.entries()[0][1]);
    assert.equal(im.dict.get(PDFName.of('Width')).asNumber(),1200);
    assert.equal(im.dict.get(PDFName.of('Height')).asNumber(),1600);
    all.push(imageFingerprint(d,index));
  }
  if(fingerprints.has(key))assert.deepEqual(all,fingerprints.get(key),'returning category must recover same templates');
  else {for(const old of fingerprints.values())assert.ok(all.every((hash,i)=>hash!==old[i]),'no cross-category fallback');fingerprints.set(key,all);}
  const offset=switched.getPageCount();
  for(const p of await switched.copyPages(d,d.getPageIndices()))switched.addPage(p);
  const copiedToc=switched.getPage(offset+2);
  for(const [i,c] of out.plan.entries())switched.context.lookup(copiedToc.node.Annots().get(i)).set(PDFName.of('Dest'),switched.context.obj([switched.getPage(offset+c.startPage-1).ref,PDFName.of('Fit')]));
}
await writeFile(path.join(output,'ROVON_Category_Template_Switch_TEST.pdf'),await switched.save());
const savedUrls=structuredClone(settings.templates);
settings=await repo.clearFactoryTemplate('shoulder','about', (await repo.readFactorySettings()).updatedAt);assert.equal(settings.templates.travel.about,savedUrls.travel.about);
const partial=await createFactoryPdf(categoryProducts,await repo.readFactorySettings(),'shoulder',{testData:true});
const partialDoc=await PDFDocument.load(partial.bytes);assertBlank(partialDoc,1);assert.ok(decodedPage(partialDoc,0).trim());
await writeFile(path.join(scratch,'Partial_Template_TEST.pdf'),partial.bytes);
const replacement=await testTemplate('shoulder REPLACED','about',1);
settings=await repo.saveFactoryTemplate('shoulder','about',new File([replacement],'replacement.png',{type:'image/png'}), (await repo.readFactorySettings()).updatedAt);
assert.notEqual(settings.templates.shoulder.about,savedUrls.shoulder.about);
assert.equal(settings.templates.travel.about,savedUrls.travel.about);
// A different aspect ratio must remain centered without cropping; transparent PNG retains alpha.
const transparent=await sharp({create:{width:1000,height:1000,channels:4,background:{r:125,g:180,b:160,alpha:.5}}}).png().toBuffer();
settings=await repo.saveFactoryTemplate('chest_waist','cover',new File([transparent],'alpha.png',{type:'image/png'}), (await repo.readFactorySettings()).updatedAt);
const ratioPdf=await createFactoryPdf(categoryProducts,settings,'chest_waist',{testData:true});
const ratioDoc=await PDFDocument.load(ratioPdf.bytes);assert.match(decodedPage(ratioDoc,0),/600 0 0 600/);
assert.match(decodedPage(ratioDoc,0),/1 0 0 1 0 100/,'square page art centered vertically');
await writeFile(path.join(scratch,'Ratio_Alpha_TEST.pdf'),ratioPdf.bytes);
console.log('PASS all nine templates, travel→shoulder→chest/waist→travel, image-only pages, 1200×1600 preserved, partial blank, replacement, containment/alpha');

// Leave only an isolated UI fixture; no production templates or products are created.
await writeFile(path.join(temporary,'factory-products.json'),JSON.stringify(categoryProducts));
await writeFile(path.join(temporary,'factory-settings.json'),JSON.stringify(settings));
assert.equal(createHash('sha256').update(await readFile(path.join(temporary, 'products.json'))).digest('hex'),legacyBefore);
assert.equal(createHash('sha256').update(await readFile(path.join(temporary, 'catalog-settings.json'))).digest('hex'),legacySettingsBefore);
console.log('This regression suite uses isolated geometry fixtures; real-photo aesthetic review is provided separately.');
const cwd=process.cwd();
try { process.chdir(temporary); await assert.rejects(createFactoryPdf(fixtures,settings,'travel',{testData:true}),/字体资源缺失/); }
finally { process.chdir(cwd); }
console.log('PASS missing font produces explicit actionable error, with no silent substitution');
