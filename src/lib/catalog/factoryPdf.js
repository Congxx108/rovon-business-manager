import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, PDFName, degrees, rgb } from 'pdf-lib';
import sharp from 'sharp';
import { catalogPlan, catalogIssues, catalogTargets, normalizeFactoryFilters, factoryFiltersForCategory, factoryFilterFileSuffix, selectCatalogProducts } from '@/lib/catalog/factoryCatalog';
import { resolveCurrencyPlan, currencyDescriptionLines } from '@/lib/catalog/factoryCurrencies';
import { validateAppearance, hasContents, NEUTRAL_THEME } from '@/lib/catalog/factoryAppearance';
import { embedFactoryFonts } from '@/lib/catalog/factoryFonts';
import { embedFactoryTextures } from '@/lib/catalog/factoryTextures';
import { readFactoryImage } from '@/lib/catalog/factoryRepository';
import { ink, textLines, planBodyPages, drawBodyHeader, drawBodyCell, drawBodyFooter } from '@/lib/catalog/factoryBody';
import { planCombinedContents, drawCombinedContents } from '@/lib/catalog/factoryCombinedContents';
import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';
import { normalizeWatermarkText } from '@/lib/catalog/shareSecurity';

export const FACTORY_PAGE = [600, 800];
const IMAGE_PREFETCH_PAGES = 3;
function contain(page,image,x,y,w,h){
  const ratio=Math.min(w/image.width,h/image.height);
  page.drawImage(image,{x:x+(w-image.width*ratio)/2,y:y+(h-image.height*ratio)/2,width:image.width*ratio,height:image.height*ratio});
}
// The automatic contents page has not been part of the approved body-page design.
// Keep its established hierarchy independently of the new 46pt body heading.
function contents(page,fonts,plan,category,s,date,total,test){
  const t=NEUTRAL_THEME;
  const draw=(text,x,top,size=10,width=520,font=fonts.regular,hex=t.secondary)=>{
    const lines=textLines(font,text,size,width);
    lines.forEach((v,i)=>page.drawText(v,{x,y:top-size-i*size*1.45,size,font,color:ink(hex)}));return lines.length*size*1.45;
  };
  draw('MATERIAL CONTENTS',40,745,22,520,fonts.bold,t.text);
  let y=692;
  for(const item of [category.en,...currencyDescriptionLines(s.currencyPlan,date,!s.hideSecondaryCurrency),...(s.moq?[`Minimum order quantity: ${s.moq} pcs.`]:[]),...(s.whatsapp?[`WhatsApp: ${s.whatsapp}`]:[]),...(s.email?[`Email: ${s.email}`]:[]),'Color dots are representative. Confirm actual colors before ordering.'])y-=draw(item,40,y)+9;
  y=Math.min(y-30,505);
  for(const [i,c] of plan.entries()){
    const h=draw(`${String(i+1).padStart(2,'0')}   ${c.material.en}`,40,y,17,405,fonts.bold,s.materialThemes[c.material.key].accent);
    draw(String(c.startPage).padStart(2,'0'),520,y,17,40,fonts.bold,t.text);
    const mh=draw(`${c.items.length} styles`,40,y-h-4,8.5,440);
    c.linkRect=[35,y-h-mh-12,565,y+5];
    page.drawLine({start:{x:40,y:c.linkRect[1]},end:{x:560,y:c.linkRect[1]},thickness:.5,color:ink(t.divider)});
    y-=h+mh+30;
  }
  if(y<85)throw new Error('自动目录说明过长。');
  draw(test?'TEST DATA - NOT FOR CUSTOMERS':'Shipping not included.',40,48,8.5);
  draw(`03 / ${total}`,520,48,8.5,50);
}

export async function createFactoryPdf(products,settings,categoryKey,options={}){
  const category=taxonomyOf(settings).categories.find(c=>c.key===categoryKey);if(!category)throw new Error('请选择有效品类。');
  return createCatalogDocument(products,settings,[category],categoryKey,{...options,combined:false});
}
export async function createCombinedFactoryPdf(products,settings,options={}){
  const filters=normalizeFactoryFilters(options.filters||{},settings,{tolerant:options.filters?.version===2});
  if(filters.category)throw new Error('合并出册请选择全部品类。');
  const targets=catalogTargets(products,filters,settings,{tolerant:filters.version===2}).filter(c=>c.key!=='clearance');
  if(!targets.length)throw new Error('当前筛选没有匹配的已上架产品，未生成手册。');
  const templateCategory=options.templateCategory===undefined?targets[0].key:options.templateCategory;
  if(!taxonomyOf(settings).categories.some(c=>c.key===templateCategory))throw new Error('请选择有效的合册模板品类。');
  return createCatalogDocument(products,settings,targets,templateCategory,{...options,filters,combined:true});
}
const watermarkFontCache = new Map();
async function resolveWatermarkFont(doc, fonts, text) {
  if (!text) return null;
  if (!/[^\x20-\x7E\u00A0-\u00FF\u00B7\u2013\u2014]/.test(text)) return fonts.bold;
  const fullPath = path.join(process.cwd(), 'assets/trade-documents/NotoSansSC-Regular.ttf');
  let pending = watermarkFontCache.get(fullPath);
  if (!pending) {
    pending = readFile(fullPath).catch(err => {
      watermarkFontCache.delete(fullPath);
      throw err;
    });
    watermarkFontCache.set(fullPath, pending);
  }
  return doc.embedFont(await pending);
}

function drawPageWatermark(page, font, text) {
  if (!font || !text) return;
  const { width, height } = page.getSize();
  const size = text.length > 36 ? 13 : 16;
  const textWidth = font.widthOfTextAtSize(text, size);
  const stepX = Math.max(240, textWidth + 72);
  const stepY = 175;
  for (let row = -1; row * stepY < height + 180; row++) {
    const offsetX = row % 2 === 0 ? 0 : stepX * 0.5;
    for (let x = -stepX + offsetX; x < width + stepX; x += stepX) {
      page.drawText(text, {
        x,
        y: row * stepY,
        size,
        font,
        color: rgb(0.28, 0.34, 0.44),
        opacity: 0.12,
        rotate: degrees(32),
      });
    }
  }
}

async function createCatalogDocument(products,settings,categories,templateCategory,{allowOmissions=false,versionDate,testData=false,imageLoader=readFactoryImage,onProgress=()=>{},filters={},combined=false,currencies,currencyPlan,currencyFileSuffix=currencies!==undefined,selectionSource='filters',watermarkText='',hideSecondaryCurrency=false}={}){
  products=structuredClone(products);settings={...structuredClone(settings),...validateAppearance(settings)};
  filters=combined?normalizeFactoryFilters(filters,settings,{tolerant:filters?.version===2}):factoryFiltersForCategory(filters,categories[0].key,settings);
  settings.currencyPlan=currencyPlan||resolveCurrencyPlan(settings,currencies,selectCatalogProducts(products,filters,settings,{tolerant:filters?.version===2}));
  settings.hideSecondaryCurrency=hideSecondaryCurrency;
  for(const category of categories){
    const issues=catalogIssues(products,category.key,settings,filters,currencies);
    if(issues.errors.length||(issues.warnings.length&&!allowOmissions))throw Object.assign(new Error('目录资料需要处理。'),{issues});
  }
  const category=categories[0],auto=hasContents(settings,templateCategory);
  const plan=categories.flatMap(category=>catalogPlan(products,category.key,3,filters,settings).map((c,i)=>({...c,category,chapterNumber:i+1})));
  const date=versionDate||new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Hong_Kong',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const doc=await PDFDocument.create();doc.setTitle(`ROVON Global - ${combined?'Combined Collection':category.en} - ${date}${testData?' - TEST DATA':''}`);doc.setAuthor('ROVON Global');
  const fonts=await embedFactoryFonts(doc,settings.typography.font,settings),images=new Map(),layouts=new Map();
  const textures=await embedFactoryTextures(doc,plan.map(c=>c.material.key),settings);
  const pagedContents = combined || plan.length > 4 || plan.some(c => c.material.en.length > 26);
  const directory=auto&&pagedContents?planCombinedContents(plan,settings,fonts,date):[];
  let next=3+(auto?(pagedContents?directory.length:1):0);
  for(const c of plan){
    const pages=planBodyPages(c.items,settings,fonts,c.category,c.material,c.chapterNumber);
    layouts.set(c,pages);c.pages=pages.map(p=>p.rows.flatMap(r=>r.cells.map(c=>c.p)));c.startPage=next;next+=pages.length;
  }
  const total=next;
  async function embedded(url,label,template=false,prefetch){
    const key=(template?'template:':'product:')+url;if(images.has(key))return images.get(key);
    try{
      const loaded = prefetch ? await prefetch : { bytes: await imageLoader(url) };
      if ('error' in loaded) throw loaded.error;
      const { bytes } = loaded;
      const source = sharp(bytes, { limitInputPixels: 40e6 }), meta = await source.metadata();
      let data,image;
      const needsRotation=meta.orientation&&meta.orientation!==1;
      // Already-sized JPEG/PNG is embedded as supplied, avoiding a second lossy pass.
      if(['jpeg','png'].includes(meta.format)&&!needsRotation&&meta.width<= (template?1800:1600)&&meta.height<=(template?2400:1600)){
        image=meta.format==='png'?await doc.embedPng(bytes):await doc.embedJpg(bytes);
      }else{
        const pipe=source.rotate().resize(template?1800:1600,template?2400:1600,{fit:'inside',withoutEnlargement:true});
        const png=meta.hasAlpha||meta.format==='png';
        data=await (png?pipe.png():pipe.jpeg({quality:95,chromaSubsampling:'4:4:4'})).toBuffer();
        image=png?await doc.embedPng(data):await doc.embedJpg(data);
      }
      images.set(key,image);return image;
    }catch(e){throw new Error(`${label}: 图片读取失败，请检查图片并重试。 ${e.message}`);}
  }
  const cleanWatermark = normalizeWatermarkText(watermarkText);
  const watermarkFont = await resolveWatermarkFont(doc, fonts, cleanWatermark);
  const add=()=>doc.addPage(FACTORY_PAGE),templates=settings.templates?.[templateCategory]||{};
  async function templatePage(slot,label){const p=add();if(templates[slot])contain(p,await embedded(templates[slot],label,true),0,0,600,800);return p;}
  await templatePage('cover','封面');await templatePage('about','介绍页');
  const tocPages=auto?(pagedContents?directory.map((layout,i)=>{const p=add();drawCombinedContents(p,layout,fonts,i+3,total,testData);return p;}):[add()]):[];
  if(auto&&!pagedContents)contents(tocPages[0],fonts,plan,category,settings,date,total,testData);
  if(cleanWatermark)for(const p of tocPages)drawPageWatermark(p,watermarkFont,cleanWatermark);
  let no=3+tocPages.length,done=0;const count=plan.reduce((n,c)=>n+c.items.length,0);
  const bodyPages = plan.flatMap(chapter => layouts.get(chapter).map(body => ({ chapter, body })));
  for (let offset = 0; offset < bodyPages.length; offset += IMAGE_PREFETCH_PAGES) {
    const batch = bodyPages.slice(offset, offset + IMAGE_PREFETCH_PAGES);
    const urls = new Set(batch.flatMap(({ body }) => body.rows.flatMap(row => row.cells.map(cell => cell.p.mainImage))));
    const prefetched = new Map();
    for (const url of urls) {
      if (images.has('product:' + url)) continue;
      // Fetch a few pages of images in parallel. Embed and report errors in the original page order.
      prefetched.set(url, Promise.resolve().then(() => imageLoader(url))
        .then(bytes => ({ bytes }), error => ({ error })));
    }
    for (const { chapter, body } of batch) {
      const page = add(), material = chapter.material;
      const theme = settings.materialThemes[material.key];
      drawBodyHeader(page, body.header, settings, fonts, material, textures.get(material.key));
      for (const row of body.rows) for (const [index, cell] of row.cells.entries()) {
        const url = cell.p.mainImage;
        const image = await embedded(url, cell.p.sku, false, prefetched.get(url));
        drawBodyCell(page, cell, image, row.left + index * (cell.width + settings.layout.columnGap), row.top, settings, theme);
        onProgress(++done, count);
      }
      drawBodyFooter(page, settings, fonts, no++, material, `${testData?'TEST DATA - NOT FOR CUSTOMERS.  ':''}Shipping not included.  L: Length · H: Height · W: Width`);
      if (cleanWatermark) drawPageWatermark(page, watermarkFont, cleanWatermark);
    }
  }
  await templatePage('backCover','结尾页');
  if(auto)for(const c of plan)tocPages[c.tocPageIndex||0].node.addAnnot(doc.context.register(doc.context.obj({Type:'Annot',Subtype:'Link',Rect:c.linkRect,Border:[0,0,0],Dest:[doc.getPage(c.startPage-1).ref,PDFName.of('Fit')]})));
  return {bytes:await doc.save(),fileName:`ROVON_${combined?'Combined_Collection':category.en.replace(/[^A-Za-z0-9]+/g,'_')}_${date}${currencyFileSuffix?`_${settings.currencyPlan.primary.code}${hideSecondaryCurrency?'':`-${settings.currencyPlan.secondary.code}`}`:''}${selectionSource==='selected'?`_Selected_${plan.reduce((n,c)=>n+c.items.length,0)}`:''}${factoryFilterFileSuffix(filters,settings)}${testData?'_TEST':''}.pdf`,pageCount:total,plan,contentsPageCount:tocPages.length,currencyPlan:settings.currencyPlan};
}
