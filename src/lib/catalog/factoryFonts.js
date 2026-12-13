import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDF_FONTS, MATERIAL_TYPEFACES } from '@/lib/catalog/factoryAppearance';
import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';
export async function availableFactoryFonts() {
  const files = ['Lato-Regular.ttf', 'Lato-Bold.ttf', 'manrope-600.ttf', ...Object.values(MATERIAL_TYPEFACES).map(f=>f.file)];
  return Promise.all(PDF_FONTS.map(async f => {
    try { await Promise.all(files.map(file => access(path.join(process.cwd(),'assets/fonts',file)))); return { ...f, available: true }; }
    catch { return { ...f, available: false }; }
  }));
}
const fontFileCache = new Map();
function readCachedFont(file) {
  const fullPath = path.join(process.cwd(), 'assets/fonts', file);
  let pending = fontFileCache.get(fullPath);
  if (!pending) {
    pending = readFile(fullPath).catch(err => {
      fontFileCache.delete(fullPath);
      throw err;
    });
    fontFileCache.set(fullPath, pending);
  }
  return pending;
}
export async function embedFactoryFonts(doc, key, source) {
  const selected = PDF_FONTS.find(f => f.key === key);
  if (!selected) throw new Error('请选择有效的内置 PDF 字体。');
  doc.registerFontkit(fontkit);
  try {
    // ReportLab approval uses glyph advances without kerning or automatic ligatures.
    // Explicit options keep measurement and painting identical to that reference.
    // This supplied Cormorant instance has composite outlines that fontkit's
    // subset drops. Embed it whole so actual rendered glyphs remain intact.
    const embed = async file => doc.embedFont(await readCachedFont(file), { subset: file !== 'cormorantgaramond-600.ttf', features: { kern: false, liga: false, clig: false } });
    const [regular, bold, manrope] = await Promise.all([embed('Lato-Regular.ttf'),embed('Lato-Bold.ttf'),embed('manrope-600.ttf')]);
    const presets = Object.fromEntries(await Promise.all(Object.entries(MATERIAL_TYPEFACES).map(async ([key,f]) => [key,{heading:await embed(f.file),sku:key==='pu'?bold:manrope}])));
    presets.default = { heading: regular, sku: bold };
    const materials = Object.fromEntries(taxonomyOf(source).materials.map(m => [m.key, presets[m.fontPreset || m.key] || presets.default]));
    return { regular, bold, materials };
  } catch { throw new Error('确认稿字体资源缺失或损坏，请恢复 assets/fonts 中的 Lato、Cormorant Garamond、Bodoni Moda、Fraunces、Manrope 文件。'); }
}
