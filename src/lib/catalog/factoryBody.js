// Approved 600×800 body grid. All Y coordinates below are top-origin baselines.
// Measuring and painting share the same fonts and product image dimensions.
import { rgb } from 'pdf-lib';
import { resolveCurrencyPlan, formatCurrencyPrice } from '@/lib/catalog/factoryCurrencies';
import { TEXTURE_STRIP } from '@/lib/catalog/factoryTextures';
import { skuCatalogText } from '@/lib/catalog/factorySku';
import { FEATURE_PATHS } from '@/lib/catalog/factoryFeatureIcons';
export const ink = hex => rgb(...[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255));
const stroke=(p,x,y,x2,y2,c,w)=>p.drawLine({start:{x,y:800-y},end:{x:x2,y:800-y2},color:ink(c),thickness:w});
export function textLines(font,text,size,width) {
  if(width<size)throw new Error('文字区域过窄，请恢复确认稿默认布局。');
  const result=[];let current='';
  for(const word of String(text||'').replace(/(W[\d.]+) cm/g,'$1\u00a0cm').split(/ +/)){
    if(!word)continue;
    if(font.widthOfTextAtSize(word,size)>width){
      if(current){result.push(current);current='';}
      for(const c of word){if(current&&font.widthOfTextAtSize(current+c,size)>width){result.push(current);current='';}current+=c;}
    }else if(current&&font.widthOfTextAtSize(current+' '+word,size)>width){result.push(current);current=word;}
    else current=current?current+' '+word:word;
  }
  if(current)result.push(current);return result;
}
export function skuLines(font,text,size,width) {
  const value=String(text||'');if(!value)return [];
  if(width<size)throw new Error('型号区域过窄，请恢复确认稿默认布局。');
  if(font.widthOfTextAtSize(value,size)<=width)return [value];
  const semantic=new Set([...value.matchAll(/[-._/]/g)].map(m=>m.index+1));semantic.add(value.length);
  const widths=new Map();
  const measured=(i,j)=>{const key=`${i}:${j}`;if(!widths.has(key))widths.set(key,font.widthOfTextAtSize(value.slice(i,j),size));return widths.get(key);};
  // First seek the fewest lines using complete hyphen/dot/slash segments.
  // Among equally short solutions, balance the lines and discourage numeric tails.
  const solve=(ends,count)=>{
    const memo=new Map();let target;
    const visit=(i,left)=>{
      if(!left)return i===value.length?{cost:0,lines:[]}:null;
      const key=`${i}:${left}`;if(memo.has(key))return memo.get(key);
      let best=null;
      for(const j of ends){
        if(j<=i||value.length-j<left-1)continue;
        const part=value.slice(i,j),w=measured(i,j);if(w>width)break;
        if(!/[A-Z0-9]/i.test(part))continue;
        const rest=visit(j,left-1);if(!rest)continue;
        const cost=rest.cost+((w-target)/width)**2+(j<value.length&&!semantic.has(j)?10:0)
          +(j===value.length&&/^\d{1,4}$/.test(part)?2:0)+(w<width*.25?1:0);
        if(!best||cost<best.cost)best={cost,lines:[part,...rest.lines]};
      }
      memo.set(key,best);return best;
    };
    for(let n=2;n<=count;n++){memo.clear();target=font.widthOfTextAtSize(value,size)/n;const result=visit(0,n);if(result)return result.lines;}
    return null;
  };
  const ends=[...semantic].sort((a,b)=>a-b);
  // An over-wide individual segment requires a character fallback; it is still
  // balanced, uses the original font size, and preserves every separator/digit.
  return solve(ends,ends.length)||solve(Array.from({length:value.length},(_,i)=>i+1),value.length)
    ||(()=>{throw new Error('型号字符超过可用列宽。');})();
}
function role(s,f,key,material){const r=s.typography.roles[key];return {...r,font:key==='category'?f.materials[material].heading:key==='sku'?f.materials[material].sku:f[r.weight],leading:r.size*s.layout.lineHeight};}
function block(r,text,width){const lines=textLines(r.font,text,r.size,width);return {r,lines,height:Math.max(0,lines.length-1)*r.leading};}
function paint(p,b,x,y,c,align='left'){
  b.lines.forEach((v,i)=>p.drawText(v,{x:align==='right'?x-b.r.font.widthOfTextAtSize(v,b.r.size):x,y:800-y-i*b.r.leading,font:b.r.font,size:b.r.size,color:ink(c)}));
}
const dims=(v,tight=false)=>v.l&&v.h&&v.w?[`L${v.l}`,`H${v.h}`,`W${v.w} cm`].join(tight?'×':' × '):'';
function sizeBlock(r,v,width,dual,tight){
  const numbers=dims(v,tight),label=dual?v.name:'Size:';
  if(!numbers)return block(r,dual?label:'',width);
  const value=`${label}${dual?'  ':' '}${numbers}`;
  if(r.font.widthOfTextAtSize(value,r.size)<=width)return block(r,value,width);
  // Keep the specification name separate from the numeric dimensions when the
  // combined line is too long; don't strand W/cm beneath a nearly full label line.
  const lines=[...textLines(r.font,label,r.size,width),...textLines(r.font,numbers,r.size,width)];
  return {r,lines,height:Math.max(0,lines.length-1)*r.leading};
}
export function measureBodyHeader(s, f, category, material, chapter) {
  const l = s.layout;
  const left = l.marginLeft;
  const right = 600 - l.marginRight;
  const width = right - left;
  const configured = role(s, f, 'category', material.key);
  const chapterRole = role(s, f, 'chapter', material.key);
  const titleWidth = width - TEXTURE_STRIP.width - 16;
  // Measure against all the category typefaces so its size and wrapping stay
  // consistent as the reader moves between material chapters.
  const categoryFonts = Object.values(f.materials).map(preset => preset.heading);
  const widestFont = {
    widthOfTextAtSize: (text, size) => Math.max(...categoryFonts.map(font => font.widthOfTextAtSize(text, size))),
  };
  const measured = widestFont.widthOfTextAtSize(category.en, configured.size);
  const fittingSize = Math.floor(configured.size * titleWidth / Math.max(1, measured));
  const size = Math.min(configured.size, Math.max(28, fittingSize));
  const titleRole = { ...configured, size, leading: size * l.lineHeight };
  const titleLines = textLines(widestFont, category.en, size, titleWidth);
  const title = { r: titleRole, lines: titleLines, height: (titleLines.length - 1) * titleRole.leading };
  const label = `${String(chapter).padStart(2, '0')} / ${material.en.toUpperCase()}`;
  const chapterBlock = block(chapterRole, label, TEXTURE_STRIP.width);
  const noteY = TEXTURE_STRIP.top + TEXTURE_STRIP.height + 9;
  const headingBottom = Math.max(
    l.headerHeight - 14,
    l.marginTop + size + 1 + title.height,
    noteY + chapterRole.size + 5 + chapterBlock.height,
  );
  const ruleY = headingBottom + Math.max(14, size * 0.28 + 3);
  return {
    left, right, width, title, chapterBlock, noteY, ruleY,
    titleY: headingBottom - title.height,
    chapterY: headingBottom - chapterBlock.height,
    top: ruleY + l.headerGap,
  };
}
function colors(s,f,p,width){
  const r=role(s,f,'color',p.material),l=s.layout,rows=[[]];let used=0;
  for(const key of p.colors){
    const c=s.colors.find(c=>c.key===key);const w=l.dotDiameter+7+r.font.widthOfTextAtSize(c.en,r.size);
    if(w>width)throw new Error(`${p.sku}: 颜色名称区域不足，请恢复默认字号或间距。`);
    if(rows.at(-1).length&&used+w>width){rows.push([]);used=0;}
    rows.at(-1).push({...c,x:used});used+=w+l.colorGap;
  }
  // Don't leave a single color alone after an almost full row when moving one
  // item down can retain the order and the same number of compact color rows.
  if(rows.length>1&&rows.at(-1).length===1&&rows.at(-2).length>2){
    const previous=rows.at(-2),last=rows.at(-1),candidate=previous.at(-1);
    const itemWidth=c=>l.dotDiameter+7+r.font.widthOfTextAtSize(c.en,r.size);
    if(itemWidth(candidate)+l.colorGap+itemWidth(last[0])<=width){
      last.unshift(previous.pop());let x=0;for(const c of last){c.x=x;x+=itemWidth(c)+l.colorGap;}
    }
  }
  return {r,rows:p.colors.length?rows:[],leading:Math.max(r.leading,l.dotDiameter+3)};
}

function layoutWideSpecifications({ roles, variants, width, materialText, materialY, u, c, specGap, priceGap }) {
  const mat = block(roles.material, materialText, width);
  const sizes = variants.map(variant => block(roles.size, [variant.name, dims(variant, true)].filter(Boolean).join(' '), width));
  const details = [mat, ...sizes];
  if ([...details, u, c].some(text => text.lines.length !== 1)) return null;

  const measure = text => text.r.font.widthOfTextAtSize(text.lines[0], text.r.size);
  const detailWidths = details.map(measure);
  const primaryWidth = measure(u);
  const secondaryWidth = measure(c);
  const gutter = 10;
  const leading = Math.max(specGap, priceGap);

  // A specification only has to share space with the quote next to it.
  for (const first of [0, 1]) {
    if (detailWidths[first] + primaryWidth + gutter > width ||
        detailWidths[first + 1] + secondaryWidth + gutter > width) continue;
    const baselines = first === 0
      ? [materialY, materialY + leading, materialY + leading + specGap]
      : [materialY, materialY + specGap, materialY + specGap + leading];
    const priceY = baselines[first];
    const cnyY = baselines[first + 1];
    const leftEdge = Math.max(detailWidths[first], detailWidths[first + 1]) + gutter / 2;
    const rightEdge = width - Math.max(primaryWidth, secondaryWidth) - gutter / 2;
    const divider = leftEdge <= rightEdge ? {
      dividerX: (leftEdge + rightEdge) / 2,
      dividerTop: priceY - Math.max(u.r.size, roles.size.size) * 0.7,
      dividerBottom: cnyY + 3,
    } : {};
    return {
      mat, rows: sizes.map((size, index) => ({ size, sizeY: baselines[index + 1] })),
      detailEnd: baselines[2], quote: { u, c, priceY, cnyY, priceGap }, ...divider,
    };
  }

  // Keep long specs intact with both currency amounts on a single line below.
  if (primaryWidth + secondaryWidth + gutter > width) return null;
  const detailEnd = materialY + 2 * specGap;
  const priceY = detailEnd + Math.max(specGap, u.r.size + 3);
  return {
    mat, rows: sizes.map((size, index) => ({ size, sizeY: materialY + (index + 1) * specGap })),
    detailEnd, quote: { u, c, priceY, cnyY: priceY, priceGap, primaryRight: width - secondaryWidth - gutter },
  };
}

function measureBodyCell(s,f,p,material,width,category,compact){
  const l=s.layout,ih=l.imageHeight,rs=Object.fromEntries(['sku','feature','material','size','usd','cny'].map(k=>[k,role(s,f,k,material.key)]));
  const heading=skuCatalogText(p,category);
  const sku={r:rs.sku,lines:skuLines(rs.sku.font,heading,rs.sku.size,width)};
  sku.height=Math.max(0,sku.lines.length-1)*rs.sku.leading;
  const feat=block(rs.feature,p.feature.text,Math.max(rs.feature.size,width-l.iconSize-l.iconGap));
  const singleSkuWidth=sku.lines.length===1?rs.sku.font.widthOfTextAtSize(heading,rs.sku.size):width;
  const available=width-singleSkuWidth-14-l.iconSize-l.iconGap;
  const alongside=!!p.feature.text&&available>=rs.feature.font.widthOfTextAtSize(p.feature.text,rs.feature.size)&&sku.lines.length===1;
  const headingY=ih+18+Math.max(0,rs.sku.size-15.5);
  const featureY=alongside?headingY:headingY+sku.height+Math.max(rs.sku.leading,l.iconSize)+l.blockGap;
  const headingEnd=p.feature.text&&!alongside?featureY+feat.height:headingY+sku.height;
  const materialY=headingEnd+Math.max(19,rs.material.leading)+l.blockGap;
  const currencyPlan=s.currencyPlan||resolveCurrencyPlan(s,undefined,[p]);
  const [first,second]=p.variants;
  const dual=!!second;
  const prices=dual&&Number(first.priceCny)!==Number(second.priceCny)?p.variants:[first];
  const amount=currency=>`${currency.code} ${prices.map(v=>formatCurrencyPrice(v.priceCny,currency)).join(' & ')} / pc`;
  const u=block(rs.usd,amount(currencyPlan.primary),width),c=s.hideSecondaryCurrency ? {r:rs.cny,lines:[],height:0} : block(rs.cny,amount(currencyPlan.secondary),width);
  const priceWidth=Math.max(...[u,c].flatMap(b=>b.lines.map(line=>b.r.font.widthOfTextAtSize(line,b.r.size))));
  const sizeGutter=compact&&!dual?2.5:6;
  const dividerX=Math.min(width*152/266,width-priceWidth-(compact?sizeGutter:12));
  const stacked=dividerX<80||u.lines.length>1||c.lines.length>1;
  const leftWidth=stacked?width:dividerX-sizeGutter;
  const sizesFit=tight=>p.variants.every(v=>rs.size.font.widthOfTextAtSize(`${v.name}  ${dims(v,tight)}`,rs.size.size)<=leftWidth);
  const tightSizes=dual&&!stacked&&!sizesFit(false)&&sizesFit(true);
  const materialText=`Material: ${material.en}`;
  // A long material label can use the space above the prices in a compact row.
  const fullMaterial=compact&&!stacked&&rs.material.font.widthOfTextAtSize(materialText,rs.material.size)>leftWidth;
  const mat=block(rs.material,materialText,fullMaterial?width:leftWidth);
  const colorBlock=colors(s,f,p,width);
  const specGap=compact?Math.max(rs.material.leading,rs.size.leading):Math.max(16,rs.size.leading)+l.blockGap;
  let detailEnd=materialY+mat.height;
  const rows=[];
  for(const variant of p.variants){
    const size=sizeBlock(rs.size,variant,leftWidth,dual,tightSizes);
    if(compact&&!size.lines.length)continue;
    const sizeY=detailEnd+specGap;
    rows.push({size,sizeY});
    detailEnd=sizeY+size.height;
  }
  const priceY=stacked?detailEnd+Math.max(rs.size.leading,16)+l.blockGap:compact?materialY:Math.max(rows[0].sizeY-13,materialY+3);
  const priceGap=s.hideSecondaryCurrency ? 0 : Math.max(19,19*(rs.usd.size/14)*(l.lineHeight/(16/11)))+l.blockGap;
  const quote={u,c,priceY,cnyY:priceY+u.height+priceGap,priceGap};
  const colorGap=Math.max(17,rs.size.leading)+l.blockGap;
  const minColorsY=ih+76+Math.max(0,headingEnd-headingY);
  const descent=Math.max(rs.size.size,rs.cny.size,colorBlock.r.size)*0.3;
  const wide = dual && (stacked || rows.some(row => row.size.height > 0)) && layoutWideSpecifications({
    roles: rs, variants: p.variants, width, materialText, materialY, u, c, specGap, priceGap,
  });
  const cell = {p,width,ih,sku,feat,alongside,headingY,featureY,materialY,mat,rows,detailEnd,quote,colorBlock,minColorsY,colorGap,descent,dividerX,stacked,fullMaterial};
  return wide ? { ...cell, ...wide, wideSpecifications: true, stacked: false, fullMaterial: false } : cell;
}
function alignBodyCells(cells,compact){
  const materialTop=Math.max(...cells.map(c=>c.materialY));
  for(const c of cells){
    const offset=materialTop-c.materialY;
    c.materialY+=offset;
    c.detailEnd+=offset;
    c.minColorsY+=offset;
    for(const row of c.rows)row.sizeY+=offset;
    c.quote.priceY+=offset;
    c.quote.cnyY+=offset;
    if(c.dividerTop!==undefined){c.dividerTop+=offset;c.dividerBottom+=offset;}
  }
  if(compact){
    const sideBySide=cells.filter(c=>!c.stacked&&!c.wideSpecifications);
    if(sideBySide.length){
      const quoteLeading=Math.max(...sideBySide.map(({quote})=>quote.u.height+quote.priceGap));
      const quoteSpan=quoteLeading+Math.max(...sideBySide.map(({quote})=>quote.c.height));
      const quoteTop=Math.max(0,...sideBySide.filter(c=>c.fullMaterial).map(c=>c.mat.height+c.quote.u.r.size));
      const aligned=cells.filter(c=>!c.stacked);
      const span=Math.max(quoteTop+quoteSpan,...aligned.map(c=>Math.max(c.detailEnd,c.wideSpecifications?c.quote.cnyY+c.quote.c.height:0)-materialTop));
      const priceY=materialTop+Math.max(quoteTop,(span-quoteSpan)/2);
      const dividerTop=materialTop+Math.max(-2,...sideBySide.filter(c=>c.fullMaterial).map(c=>c.mat.height+3));
      for(const c of sideBySide){
        const offset=c.fullMaterial?0:(span-(c.detailEnd-materialTop))/2;
        c.materialY+=offset;
        c.detailEnd+=offset;
        for(const row of c.rows)row.sizeY+=offset;
        c.quote.priceY=priceY;
        c.quote.cnyY=priceY+quoteLeading;
        c.dividerTop=dividerTop;
        c.dividerBottom=materialTop+span+3;
      }
    }
  }else{
    const sizeY=Math.max(...cells.map(c=>c.rows[0].sizeY));
    const priceY=Math.max(...cells.map(c=>c.quote.priceY)),cnyY=Math.max(...cells.map(c=>c.quote.cnyY));
    for(const c of cells){
      const before=Math.max(c.detailEnd,c.quote.cnyY+c.quote.c.height);
      c.rows[0].sizeY=sizeY;
      c.detailEnd=sizeY+c.rows[0].size.height;
      c.quote.priceY=priceY;
      c.quote.cnyY=cnyY;
      const end=Math.max(c.detailEnd,cnyY+c.quote.c.height);
      c.minColorsY+=end-before;
      c.dividerTop=materialTop-2;
      c.dividerBottom=end+3;
    }
  }
  const end=c=>Math.max(c.detailEnd,c.quote.cnyY+c.quote.c.height);
  const colorsY=Math.max(...cells.map(c=>Math.max(c.minColorsY,end(c)+c.colorGap)));
  for(const c of cells){
    c.colorsY=colorsY;
    const lastColors=c.colorBlock.rows.length?colorsY+(c.colorBlock.rows.length-1)*c.colorBlock.leading:0;
    c.height=Math.max(end(c),lastColors)+c.descent;
  }
}
export function planBodyPages(items, s, f, category, material, chapter) {
  const header = measureBodyHeader(s, f, category, material, chapter);
  const width = (header.width - s.layout.columnGap) / 2;
  const footerSize = s.typography.roles.footer.size;
  const footerY = 800 - s.layout.marginBottom - Math.max(22, footerSize * (1 + s.layout.lineHeight) + 8);
  const capacity = footerY - s.layout.footerGap - header.top;

  function measureRow(products) {
    const compact = products.some(product => product.variants.length === 2);
    const cells = products.map(product => measureBodyCell(s, f, product, material, width, category, compact));
    alignBodyCells(cells, compact);
    return {
      cells,
      left: cells.length === 1 ? header.left + (header.width - width) / 2 : header.left,
      height: Math.max(...cells.map(cell => cell.height)),
    };
  }

  const singles = items.map(product => measureRow([product]));
  const pairs = items.slice(0, -1).map((product, index) => measureRow([product, items[index + 1]]));
  function tryRows(first, second) {
    const remaining = capacity - first.height - second.height;
    if (remaining < 24 + s.layout.rowGap) return null;
    const preferredGap = Math.max(338 - first.height, 40) + s.layout.rowGap;
    const gap = Math.min(preferredGap, remaining);
    return [
      { ...first, top: header.top },
      { ...second, top: header.top + first.height + gap },
    ];
  }
  function tryPage(index, count) {
    const first = count === 1 ? singles[index] : pairs[index];
    if (count <= 2) {
      return first.height > capacity ? null : [{
        ...first, top: header.top + (capacity - first.height) / 2,
      }];
    }
    if (count === 4) return tryRows(first, pairs[index + 2]);
    return tryRows(first, singles[index + 2]) || tryRows(singles[index], pairs[index + 1]);
  }

  // Work backwards through the chapter so a tall card can affect the break on
  // the preceding page. Pick fewer pages, then fewer empty slots before the tail.
  const best = Array(items.length + 1);
  best[items.length] = { pages: 0, penalty: 0 };
  for (let index = items.length - 1; index >= 0; index--) {
    for (let count = Math.min(4, items.length - index); count >= 1; count--) {
      const next = best[index + count];
      if (!next) continue;
      const rows = tryPage(index, count);
      if (!rows) continue;
      const pages = next.pages + 1;
      const penalty = next.penalty + (next.pages ? (4 - count) ** 2 : 0);
      const current = best[index];
      if (!current || pages < current.pages || (pages === current.pages && penalty < current.penalty)) {
        best[index] = { pages, penalty, count, rows };
      }
    }
  }

  if (!best[0]) {
    const { p } = singles.find(row => row.height > capacity).cells[0];
    throw new Error(`${p.sku}: 当前字号和信息超过单页容量，请恢复默认字号／布局后预览。`);
  }
  const pages = [];
  for (let index = 0; index < items.length; index += best[index].count) {
    pages.push({ header, rows: best[index].rows });
  }
  return pages;
}
function featureIcon(p,key,x,y,t,l){
  const paths = FEATURE_PATHS;
  p.drawSvgPath(paths[key]||paths.generic,{x,y:800-y,scale:l.iconSize/24,borderColor:ink(t.accent),borderWidth:l.iconStroke*24/l.iconSize});
}
export function drawBodyHeader(p,header,s,f,material,texture){
  const t=s.materialThemes[material.key],r=role(s,f,'brand',material.key);let x=header.left;
  if(texture){
    p.drawImage(texture,{x:header.right-TEXTURE_STRIP.width,y:800-TEXTURE_STRIP.top-TEXTURE_STRIP.height,width:TEXTURE_STRIP.width,height:TEXTURE_STRIP.height});
    const note='TEXTURE MOOD / REFERENCE ONLY';
    p.drawText(note,{x:header.right-f.regular.widthOfTextAtSize(note,6.5),y:800-header.noteY,font:f.regular,size:6.5,color:ink(t.secondary)});
  }
  // Individual advances avoid persistent Tc text state leaking into other roles.
  for(const c of 'ROVON GLOBAL'){p.drawText(c,{x,y:800-s.layout.marginTop,font:r.font,size:r.size,color:ink(t.text)});x+=r.font.widthOfTextAtSize(c,r.size)+s.layout.brandTracking;}
  paint(p,header.title,header.left,header.titleY,t.accent);
  paint(p,header.chapterBlock,header.right,header.chapterY,t.headerText,'right');
  stroke(p,header.left,header.ruleY,header.right,header.ruleY,t.divider,s.layout.ruleWidth);
}
export function drawBodyCell(page,c,image,x,top,s,t){
  const pad=s.layout.imagePadding,w=c.width-2*pad,h=c.ih-2*pad;
  const ratio=Math.min(w/image.width,h/image.height)*c.p.imageScale;
  page.drawImage(image,{x:x+(c.width-image.width*ratio)/2,y:800-top-pad-image.height*ratio,width:image.width*ratio,height:image.height*ratio});
  paint(page,c.sku,x,top+c.headingY,t.accent);
  if(c.p.feature.text){const fx=c.alongside?x+c.width-c.feat.r.font.widthOfTextAtSize(c.p.feature.text,c.feat.r.size)-s.layout.iconSize-s.layout.iconGap:x;
    featureIcon(page,c.p.feature.icon,fx,top+c.featureY-c.feat.r.size,t,s.layout);
    paint(page,c.feat,fx+s.layout.iconSize+s.layout.iconGap,top+c.featureY,t.secondary);}
  paint(page,c.mat,x,top+c.materialY,t.secondary);
  for(const r of c.rows)paint(page,r.size,x,top+r.sizeY,t.secondary);
  const {u,c:cny,priceY,cnyY,primaryRight=c.width}=c.quote;
  paint(page,u,x+primaryRight,top+priceY,t.usd,'right');
  paint(page,cny,x+c.width,top+cnyY,t.cny,'right');
  // The divider belongs only to Material/dimensions and the quote columns. The
  // color block below spans the entire product column without a dividing line.
  if(c.dividerTop!==undefined)stroke(page,x+c.dividerX,top+c.dividerTop,x+c.dividerX,top+c.dividerBottom,t.divider,s.layout.dividerWidth);
  c.colorBlock.rows.forEach((row,i)=>row.forEach(v=>{const baseline=top+c.colorsY+i*c.colorBlock.leading;
    const light=[1,3,5].every(i=>parseInt(v.hex.slice(i,i+2),16)>235);
    page.drawCircle({x:x+v.x+s.layout.dotDiameter/2,y:800-baseline+4,size:s.layout.dotDiameter/2,color:ink(v.hex),borderColor:ink(t.secondary),borderWidth:Math.max(s.layout.dotStroke,light?.35:0)});
    paint(page,{r:c.colorBlock.r,lines:[v.en]},x+v.x+s.layout.dotDiameter+7,baseline,t.secondary);
  }));
}
export function drawBodyFooter(p,s,f,no,material,text){
  const t=s.materialThemes[material.key],y=800-s.layout.marginBottom,r=role(s,f,'footer',material.key),n=role(s,f,'pageNumber',material.key);
  const right=600-s.layout.marginRight,number=String(no).padStart(2,'0'),width=right-s.layout.marginLeft-n.font.widthOfTextAtSize(number,n.size)-16;
  const lines=textLines(r.font,text,r.size,width);
  if(lines.length>2)throw new Error('页脚信息超过两行，请恢复默认字号或间距。');
  const reserve=Math.max(22,r.size+(lines.length-1)*r.leading+8);
  stroke(p,s.layout.marginLeft,y-reserve,right,y-reserve,t.divider,Math.max(.2,s.layout.ruleWidth-.05));
  paint(p,{r,lines},s.layout.marginLeft,y-(lines.length-1)*r.leading,t.secondary);
  paint(p,{r:n,lines:[number]},right,y,t.secondary,'right');
}
