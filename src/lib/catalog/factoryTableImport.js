// Server-side conversion for the confirmed CNY/cm/kg product table.
import { createHash } from 'node:crypto';
import { emptyProduct, normalizeFactoryProduct, MAX_FACTORY_COLORS } from '@/lib/catalog/factoryCatalog';
import { normalizeTaxonomy } from '@/lib/catalog/factoryTaxonomy';

const colorRows = [
  ['black', '黑色', 'Black', '#171717', ['黑', '黑色']],
  ['grey', '灰色', 'Grey', '#808080', ['灰']],
  ['brown', '棕色', 'Brown', '#805B40', ['棕']],
  ['white', '白色', 'White', '#FFFFFF', ['白']],
  ['beige', '米色', 'Beige', '#DED2B8', ['米']],
  ['green', '绿色', 'Green', '#4F7953', ['绿']],
  ['dark_green', '墨绿', 'Dark Green', '#254B3A', ['墨绿']],
  ['dark_blue', '深蓝', 'Dark Blue', '#203A63', ['深蓝']],
  ['army_green', '军绿', 'Army Green', '#626A41', ['军绿']],
  ['blue', '蓝色', 'Blue', '#3568A0', ['蓝']],
  ['khaki', '卡其', 'Khaki', '#B6A078', ['卡其']],
  ['light_grey', '浅灰', 'Light Grey', '#C3C3C3', ['浅灰']],
  ['off_white', '米白', 'Off White', '#EEEADF', ['米白']],
  ['olive', '橄榄绿', 'Olive', '#7A8061', ['橄榄绿']],
  ['camouflage', '迷彩', 'Camouflage', '#69704B', ['迷彩']],
  ['black_gold', '黑配金', 'Black / Gold', '#171717', ['黑配金']],
  ['yellow', '黄色', 'Yellow', '#D9B946', ['黄', '黄色']],
  ['dark_brown', '深棕', 'Dark Brown', '#4E3528', ['深棕']],
  ['pink', '粉色', 'Pink', '#DAA5B7', ['粉']],
  ['burgundy', '酒红', 'Burgundy', '#762C3C', ['酒红']],
  ['champagne', '香槟', 'Champagne', '#D9C8A2', ['香槟']],
  ['dark_grey', '深灰', 'Dark Grey', '#4F4F4F', ['深灰']],
  ['red', '红色', 'Red', '#B64040', ['红']],
  ['light_blue', '浅蓝', 'Light Blue', '#9AC5DF', ['浅蓝']],
  ['silver', '银色', 'Silver', '#BFC2C6', ['银']],
  ['purple', '紫色', 'Purple', '#82638F', ['紫']],
  ['light_brown', '浅棕', 'Light Brown', '#B38B67', ['浅棕']],
  ['coffee', '咖啡', 'Coffee', '#634637', ['咖啡', '咖']],
  ['black_square', '黑方格', 'Black Squares', '#171717', ['黑方格']],
  ['black_gd', '黑GD', 'Black GD', '#171717', ['黑GD']],
  ['blue_check', '蓝格', 'Blue Check', '#3568A0', ['蓝格']],
  ['black_check', '黑格', 'Black Check', '#171717', ['黑格']],
  ['coral_blue', '珊瑚蓝', 'Coral Blue', '#5B9CBA', ['珊瑚蓝']],
  ['cream_yellow', '米黄', 'Cream Yellow', '#E6D5AA', ['米黄']]
];
const splitColors = value => String(value ?? '').split(/[,，/、\s]+/u).filter(Boolean);
export const importFingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function importProductId(title) {
  const bytes = createHash('sha256').update('rovon-factory-table-v1\0' + title).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 80; bytes[8] = (bytes[8] & 63) | 128;
  const h = bytes.toString('hex'); return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
function positive(value, label) {
  const s = String(value ?? '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(s) || Number(s) <= 0) throw new Error(`${label}必须为正数。`);
  return Number(s);
}
export function tableVariants(row) {
  const text = String(row.size ?? '').trim();
  const number = '(\\d+(?:\\.\\d+)?)', triple = `${number}\\*${number}\\*${number}`;
  const double = text.match(new RegExp(`^小${triple}[，,]大${triple}$`));
  if (double) {
    const prices = String(row.price).match(new RegExp(`^小${number}大${number}$`));
    const base = prices ? null : positive(row.price, '价格');
    const weight = String(row.weight).match(new RegExp(`^小${number}/大${number}$`));
    if (!weight) throw new Error('双尺寸重量必须分别标明小号和大号。');
    return ['Small','Large'].map((name, i) => ({ name, l: positive(double[1 + i * 3], '长度'), w: positive(double[2 + i * 3], '宽度'), h: positive(double[3 + i * 3], '高度'), priceCny: prices ? positive(prices[i + 1], '规格价格') : positive(base - (i === 0 ? 2 : 0), '规格价格'), weightKg: positive(weight[i + 1], '重量'), image: '' }));
  }
  const single = text.match(new RegExp(`^(竖款大号|竖款|横款)?${triple}$`));
  if (!single) throw new Error('尺寸需按长*宽*高填写，最多两个规格。');
  return [{ name: ({ '竖款': 'Vertical', '横款': 'Horizontal', '竖款大号': 'Vertical L' })[single[1]] || '', l: positive(single[2], '长度'), w: positive(single[3], '宽度'), h: positive(single[4], '高度'), priceCny: positive(row.price, '价格'), weightKg: positive(row.weight, '重量'), image: '' }];
}
export function planFactoryTableImport(table, products, settings, taxonomy) {
  if (table.currency !== 'CNY' || table.dimensionUnit !== 'cm' || table.weightUnit !== 'kg' || !Array.isArray(table.rows) || !table.rows.length) throw new Error('导入必须声明人民币、cm、kg及非空产品行。');
  const registry = structuredClone(taxonomy.registry), colors = structuredClone(settings.colors);
  const additions = { categories: [], materials: [], colors: [] };
  function option(field, key, zh, en) {
    let entry = registry[field].find(c => c.key === key || c.zh === zh || c.en === en);
    if (!entry) {
      entry = { key, zh, en, active: true, ...(field === 'materials' ? { fontPreset: 'default', texture: '' } : {}) };
      registry[field].push(entry); additions[field].push(entry);
    }
    if (!entry.active) throw new Error(`${zh}已停用，不能导入新款。`);
    return entry.key;
  }
  const categoryMap = { '单肩包': option('categories','shoulder','单肩／斜挎包','Shoulder & Crossbody Bags'), '旅行包': option('categories','travel','旅行包','Travel Bags'), '胸腰包': option('categories','chest_waist','胸腰包','Chest & Waist Bags') };
  if (table.rows.some(r => r.category === '双肩包')) categoryMap['双肩包'] = option('categories','backpack','双肩包','Backpacks');
  const materialMap = { 'PU': 'pu', '防水皮膜': 'coated_oxford', '牛津布': 'oxford', '尼龙布': 'nylon', '尼龙': 'nylon' };
  if (table.rows.some(r => r.material === '布')) materialMap['布'] = option('materials','fabric','布','Fabric');
  if (table.rows.some(r => r.material === '涤纶')) materialMap['涤纶'] = option('materials','polyester','涤纶','Polyester');
  const colorMap = new Map();
  for (const row of table.rows) for (const token of splitColors(row.colors)) {
    if (colorMap.has(token)) continue;
    const def = colorRows.find(c => c[4].includes(token));
    if (!def) throw new Error(`未知颜色：${token}`);
    let color = colors.find(c => c.zh === token || c.zh === def[1] || c.en.toLowerCase() === def[2].toLowerCase());
    if (!color) {
      if (colors.some(c => c.key === def[0])) throw new Error(`颜色标识已用于其他含义：${def[0]}`);
      color = { key: def[0], zh: def[1], en: def[2], hex: def[3] }; colors.push(color); additions.colors.push(color);
    }
    colorMap.set(token, color.key);
  }
  if (colors.length > MAX_FACTORY_COLORS) throw new Error('颜色数量超过系统上限。');
  normalizeTaxonomy(registry);
  const plannedSettings = { ...settings, registry, colors }, seen = new Set(), incoming = [], skipped = [];
  for (const row of table.rows) {
    try {
      if (typeof row.title !== 'string' || !row.title.trim() || row.title.trim().length > 100) throw new Error('产品名称必须为1–100字符的文本，数字名称请保留前导零。');
      const title = row.title.trim();
      if (seen.has(title)) throw new Error(`产品名称重复：${title}`); seen.add(title);
      if (String(row.sku ?? '').trim()) throw new Error('本批次只接受空货号；后续补货号应使用单独的匹配更新流程。');
      const fields = normalizeFactoryProduct({ ...emptyProduct(categoryMap[row.category], materialMap[row.material], true), title, variants: tableVariants(row), colors: [...new Set(splitColors(row.colors).map(c => colorMap.get(c)))], gender: 'male' }, plannedSettings);
      const id = importProductId(title), matches = products.filter(p => p.title?.trim() === title);
      if (matches.length > 1) throw new Error(`现有库中名称重复：${title}`);
      const sameId = products.find(p => p.id === id), existing = matches[0];
      if (sameId && sameId.title?.trim() !== title) throw new Error('固定内部ID已属于其他产品。');
      if (existing) {
        if (existing.id !== id || importFingerprint(normalizeFactoryProduct(existing, plannedSettings)) !== importFingerprint(fields)) throw new Error(`已存在同名产品或资料已变更，停止以免覆盖：${title}`);
        skipped.push({ row: row.row, title, id });
      } else incoming.push({ row: row.row, title, id, fields });
    } catch (e) { throw new Error(`表格第 ${row.row} 行：${e.message}`); }
  }
  return { registry, colors, additions, incoming, skipped };
}
