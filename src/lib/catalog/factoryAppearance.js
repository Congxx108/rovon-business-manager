import { normalizeCurrencies } from '@/lib/catalog/factoryCurrencies';
import { normalizeWhatsAppChannels } from '@/lib/catalog/whatsappChannels';
import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';

export const PDF_FONTS = [{ key: 'lato', name: 'Lato', file: 'Lato' }];
export const MATERIAL_TYPEFACES = {
  pu: { heading: 'Cormorant Garamond 600', file: 'cormorantgaramond-600.ttf', sku: 'Lato 700' },
  coated_oxford: { heading: 'Bodoni Moda 500 · opsz 48', file: 'bodonimoda-500.ttf', sku: 'Manrope 600' },
  oxford: { heading: 'Fraunces 500 · opsz 48 / SOFT 0 / WONK 0', file: 'fraunces-500.ttf', sku: 'Manrope 600' },
  nylon: { heading: 'Manrope 500', file: 'manrope-500.ttf', sku: 'Manrope 600' }
};
// All measurements are PDF points. The same definitions drive the editor and validation.
export const TEXT_ROLES = {
  brand: ['品牌标题', 9.5, 'regular', 8, 18], category: ['品类标题', 39, 'regular', 30, 60],
  chapter: ['材质章节标题', 10, 'regular', 8, 16], sku: ['货号', 15.5, 'bold', 12, 28],
  material: ['Material 词条', 11, 'regular', 9, 18], size: ['Size / 尺寸名', 11, 'regular', 9, 18],
  color: ['颜色名称', 10.5, 'regular', 9, 18], feature: ['功能卖点', 10.5, 'regular', 8, 16],
  usd: ['主价格', 14, 'bold', 11, 24], cny: ['副价格', 10.5, 'regular', 9, 18],
  footer: ['页脚 / 说明', 7.4, 'regular', 7, 13], pageNumber: ['页码', 8.5, 'regular', 7, 13]
};
export const DEFAULT_TYPOGRAPHY = { font: 'lato', roles: Object.fromEntries(Object.entries(TEXT_ROLES).map(([k, v]) => [k, { size: v[1], weight: v[2] }])) };
export const LAYOUT_FIELDS = {
  marginTop: ['品牌基线距页顶', 23, 20, 32], marginBottom: ['页脚基线距页底', 20, 16, 32], marginLeft: ['左边距', 24, 16, 36], marginRight: ['右边距', 24, 16, 36],
  columnGap: ['两列间距', 20, 12, 32], rowGap: ['两行附加间距', 0, 0, 24],
  imageHeight: ['主图区域高度', 214, 150, 230], imagePadding: ['主图留白', 0, 0, 20],
  lineHeight: ['文字行距倍数', 16/11, 1.2, 1.8], blockGap: ['信息块附加间距', 0, 0, 10],
  dotDiameter: ['色点直径', 8, 6, 14], dotStroke: ['色点描边线宽', 0, 0, 1.5], colorGap: ['颜色项目间距', 12, 5, 24],
  iconSize: ['卖点图标尺寸', 14, 12, 25], iconStroke: ['图标线宽', 0.7, 0.4, 1.8], iconGap: ['图标与文字间距', 5, 3, 12],
  headerHeight: ['页眉分隔线距页顶', 77, 77, 120], headerGap: ['分隔线至主图间距', 16, 10, 24], footerGap: ['正文至页脚分隔线留白', 10, 6, 24],
  brandTracking: ['品牌字间距', 1.5, 0, 4], ruleWidth: ['横向分隔线线宽', 0.55, 0.2, 1.5], dividerWidth: ['价格分隔线线宽', 0.4, 0.2, 1.5]
};
export const DEFAULT_LAYOUT = Object.fromEntries(Object.entries(LAYOUT_FIELDS).map(([k, v]) => [k, v[1]]));
export const THEME_FIELDS = { accent: '材质标题 / 货号', text: '品牌文字', headerText: '材质章节文字', secondary: '规格 / 颜色 / 页脚', divider: '分隔线', usd: '主价格', cny: '副价格' };
const palette = accent => ({ accent, page: '#FFFFFF', text: '#3E342F', headerText: accent, secondary: '#736961', divider: '#DED6CC', usd: accent, cny: '#736961' });
export const DEFAULT_THEMES = {
  pu: palette('#5E4639'), coated_oxford: palette('#515A50'), oxford: palette('#625D52'), nylon: palette('#4E6068')
};
export const NEUTRAL_THEME = palette('#3E342F');
export const defaultMaterialTheme = key => ({ ...(DEFAULT_THEMES[key] || NEUTRAL_THEME) });
export const hasContents = (settings, category) => settings.categoryOptions?.[category]?.autoContents !== false;

const APPEARANCE_VERSION = 4;
const previousHeaderSizes = { brand: 10.5, category: 46 };
const previousHeaderLayout = { marginTop: 25, headerHeight: 90, brandTracking: 2 };

export function normalizeAppearance(settings = {}) {
  const previous = settings.schemaVersion === 3;
  const hasSavedAppearance = previous || settings.schemaVersion === APPEARANCE_VERSION;
  const { categories, materials } = taxonomyOf(settings);
  const roles = Object.fromEntries(Object.entries(DEFAULT_TYPOGRAPHY.roles).map(([key, defaults]) => {
    const role = { ...defaults, ...(hasSavedAppearance ? settings.typography?.roles?.[key] : {}) };
    if (previous && Object.hasOwn(previousHeaderSizes, key) && Number(role.size) === previousHeaderSizes[key]) {
      role.size = defaults.size;
    }
    if (key === 'category' || key === 'sku') role.weight = defaults.weight;
    return [key, role];
  }));
  const layout = { ...DEFAULT_LAYOUT, ...(hasSavedAppearance ? settings.layout : {}) };
  if (previous) {
    for (const [key, oldDefault] of Object.entries(previousHeaderLayout)) {
      if (Number(layout[key]) === oldDefault) layout[key] = DEFAULT_LAYOUT[key];
    }
  }
  return { ...settings, currencies: normalizeCurrencies(settings), whatsappChannels: normalizeWhatsAppChannels(settings), currencyVersion: 1, schemaVersion: APPEARANCE_VERSION, templates: settings.templates || {}, templateInfo: settings.templateInfo || {},
    typography: { font: 'lato', roles }, layout,
    materialThemes: Object.fromEntries(materials.map(m => {
      return [m.key, { ...defaultMaterialTheme(m.key), ...(hasSavedAppearance ? settings.materialThemes?.[m.key] : {}), page: '#FFFFFF' }];
    })),
    categoryOptions: Object.fromEntries(categories.map(c => [c.key, { autoContents: true, ...settings.categoryOptions?.[c.key] }])),
  };
}
export function validateAppearance(input) {
  const s = normalizeAppearance(input);
  const { categories, materials } = taxonomyOf(input);
  if (!PDF_FONTS.some(f => f.key === s.typography.font)) throw new Error('请选择有效的内置 PDF 字体。');
  for (const [key, [name, , , min, max]] of Object.entries(TEXT_ROLES)) {
    const r = s.typography.roles[key]; r.size = Number(r.size);
    if (!Number.isFinite(r.size) || r.size < min || r.size > max || !['regular', 'bold'].includes(r.weight)) throw new Error(`${name}：字号须为 ${min}–${max} pt，字重须为常规或加粗。`);
  }
  if (s.typography.roles.usd.size <= s.typography.roles.cny.size) throw new Error('主价格字号必须大于副价格。');
  for (const [key, [name, , min, max]] of Object.entries(LAYOUT_FIELDS)) {
    s.layout[key] = Number(s.layout[key]);
    if (!Number.isFinite(s.layout[key]) || s.layout[key] < min || s.layout[key] > max) throw new Error(`${name}：须为 ${min}–${max}。`);
  }
  for (const m of materials) for (const [key, name] of Object.entries(THEME_FIELDS)) {
    if (!/^#[\da-f]{6}$/i.test(s.materialThemes[m.key][key])) throw new Error(`${m.zh} ${name}：请输入完整 HEX 色值。`);
  }
  for (const c of categories) if (typeof s.categoryOptions[c.key].autoContents !== 'boolean') throw new Error('自动目录开关无效。');
  // Pick known configuration fields; do not persist client-only resource status.
  return { schemaVersion: s.schemaVersion, typography: s.typography, layout: Object.fromEntries(Object.keys(LAYOUT_FIELDS).map(k => [k, s.layout[k]])), materialThemes: s.materialThemes, categoryOptions: s.categoryOptions };
}
