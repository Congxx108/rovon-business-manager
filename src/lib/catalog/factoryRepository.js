import { randomUUID } from 'node:crypto';
import { readFile, writeFile, rename, mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { catalogLocalRoot, isSupabaseMode } from '@/lib/catalog/dataSource';
import { readTable, patchRows, upsertRows, deleteRows, supabaseFetch, getSupabaseConfig, uploadStorageObject, deleteStorageObject } from '@/lib/catalog/supabaseRest';
import { readSettings } from '@/lib/catalog/settingsRepository';
import { normalizeFactoryProduct, DEFAULT_COLORS, MAX_FACTORY_COLORS, english } from '@/lib/catalog/factoryCatalog';
import { normalizeAppearance, validateAppearance } from '@/lib/catalog/factoryAppearance';
import { validateCurrencies } from '@/lib/catalog/factoryCurrencies';
import { readTaxonomySettings } from '@/lib/catalog/factoryTaxonomyRepository';
import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';
import { factoryNumberingCategory, factoryNumberingEnabled, factorySkuReserved, factorySpecsLocked, isFactorySku, nextFactorySku, validFactorySpecs } from '@/lib/catalog/factorySku';
import { factoryWriteLock as locked } from '@/lib/catalog/factoryWriteLock';
import { validateFactoryTemplateImage } from '@/lib/catalog/factoryTemplateImage';
import { normalizeWhatsAppDigits } from '@/lib/catalog/shareSecurity';

const root = () => catalogLocalRoot();
async function readJson(name, fallback) {
  try { return JSON.parse(await readFile(path.join(root(), name), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}
async function writeJson(name, value) {
  await mkdir(root(), { recursive: true });
  const file = path.join(root(), name), tmp = `${file}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
  await rename(tmp, file);
}
const fromRow = r => ({ ...r.data, id: r.id, sku: r.sku || '', category: r.category, material: r.material, listed: r.listed, createdAt: r.created_at, updatedAt: r.updated_at });
const toRow = p => ({ id: p.id, sku: p.sku || null, category: p.category, material: p.material, listed: p.listed, data: p, created_at: p.createdAt, updated_at: p.updatedAt });
const skuLedgerFile = 'factory-sku-ledger.json';
export async function readLocalSkuLedger(products) {
  const stored = await readJson(skuLedgerFile, {});
  const ledger = Object.hasOwn(stored, 'occupied') ? stored : { occupied: stored, releasedProductIds: {} };
  const productIds = new Set(products.map(p => p.id));
  for (const [sku, entry] of Object.entries(ledger.occupied)) {
    if (entry.releasePending && !productIds.has(entry.productId)) {
      ledger.releasedProductIds[entry.productId] = sku;
      delete ledger.occupied[sku];
    }
  }
  return ledger;
}
export async function readFactoryProducts() {
  if (!isSupabaseMode()) return readJson('factory-products.json', []);
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const page = await readTable('factory_products', `select=*&order=created_at.desc,id.desc&limit=500&offset=${offset}`);
    rows.push(...page);
    if (page.length < 500) return rows.map(fromRow);
  }
}
function validImage(url) {
  if (/^\/uploads\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:jpe?g|png|webp)$/i.test(url)) return !isSupabaseMode();
  if (!isSupabaseMode()) return false;
  const c = getSupabaseConfig();
  return url.startsWith(`${c.url}/storage/v1/object/public/${c.productsBucket}/factory/`);
}

function validShowroomPhoto(url) {
  const name = url.split('/').at(-1);
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.jpg$/.test(name)) return false;
  if (!isSupabaseMode()) return url === `/uploads/${name}`;
  const { url: origin, productsBucket } = getSupabaseConfig();
  return url === `${origin}/storage/v1/object/public/${productsBucket}/factory/${name}`;
}
export async function saveFactoryProduct(input, id = '') {
  return locked(async () => {
    const issue = input.issueSku === true;
    const issueOnCreate = issue && !id;
    const requestId = issueOnCreate ? String(input.issueRequestId || '').toLowerCase() : '';
    if (issueOnCreate && !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId)) throw new Error('发号请求标识无效，请重新打开新增产品。');
    const products = await readFactoryProducts();
    const previous = id || requestId ? products.find(p => p.id === (id || requestId)) : null;
    if (id && !previous) throw Object.assign(new Error('产品不存在。'), { status: 404 });
    if (previous?.deletionPending) throw Object.assign(new Error('该款正在永久删除，请完成删除后再操作。'), { status: 409 });
    if (issue && previous?.numbered && previous.category === input.category) return previous;
    if (issueOnCreate && previous) throw Object.assign(new Error('发号请求已对应另一条产品记录，请刷新后核对。'), { status: 409 });
    if (previous && input.updatedAt !== previous.updatedAt) throw Object.assign(new Error('该款已被其他窗口更新，请重新打开后编辑。'), { status: 409 });
    const settings = await readFactorySettings();
    const registry = taxonomyOf(settings), numbering = factoryNumberingEnabled(registry);
    const category = factoryNumberingCategory(registry, input.category);
    const fields = normalizeFactoryProduct({ ...input, sku: input.sku ?? previous?.sku ?? '', gender: input.gender ?? previous?.gender ?? 'male' }, settings, previous);
    if (numbering && fields.sku !== (previous?.sku || '')) throw new Error('正式货号由系统分配，请使用「确认发号」。');
    if (issue && previous?.numbered) throw new Error('该产品的正式货号和品类已锁定。');
    if (issue && (!category?.active || !category.skuActiveRange)) throw new Error('请先为启用的品类配置当前发号段。');
    if (previous?.numbered && (fields.sku !== previous.sku || fields.category !== previous.category)) throw new Error('该产品的正式货号和品类已锁定。');
    if (issue) fields.listed = previous?.listed === true;
    const wasLocked = factorySpecsLocked(previous);
    const locksSpecs = wasLocked || (fields.listed && (issue || previous?.numbered === true));
    if (wasLocked && (fields.variantType !== previous.variantType || fields.variants.length !== previous.variants.length)) throw new Error('已上架或已确认的规格类型和数量已锁定。');
    if (locksSpecs && !validFactorySpecs(fields)) throw new Error('请先确认规格类型，并将两条规格分别绑定 -1 和 -2。');
    if (fields.sku && products.some(p => p.id !== id && p.sku.toUpperCase() === fields.sku)) throw Object.assign(new Error('货号重复（忽略大小写），请核对原款。'), { status: 409 });
    if (fields.colors.some(k => !settings.colors.some(c => c.key === k))) throw new Error('请选择颜色库中的有效颜色。');
    if (fields.images.some(url => !validImage(url))) throw new Error('图片必须通过本系统上传。');
    const reserved = new Set(products.filter(p => p.deletionPending).flatMap(productImages));
    const existingImages = new Set(productImages(previous));
    if (fields.images.some(url => reserved.has(url) && !existingImages.has(url))) throw new Error('图片属于正在删除的款式，不能重新关联。');
    if (fields.variants.some(v => v.image && !fields.images.includes(v.image))) throw new Error('规格图片必须属于当前款式。');
    const now = nextTimestamp(previous);
    const p = { ...fields, imageHistory: [...new Set([...productImages(previous), ...productImages(fields)])], id: previous?.id || requestId || randomUUID(), createdAt: previous?.createdAt || now, updatedAt: now };
    if (previous?.numbered || issue) {
      p.numbered = true;
      p.specsLocked = locksSpecs;
      const oldSku = previous?.legacySku || (issue ? previous?.sku : '');
      if (oldSku) p.legacySku = oldSku;
    }
    if (issue) p.sku = '';
    if (!isSupabaseMode()) {
      if (issue) {
        const ledger = await readLocalSkuLedger(products), occupied = ledger.occupied;
        const held = Object.entries(occupied).find(([, entry]) => entry.productId === p.id);
        if (Object.hasOwn(ledger.releasedProductIds, p.id) || (held && (held[1].retired || held[1].category !== p.category || held[1].prefix !== category.skuPrefix))) throw Object.assign(new Error('该发号请求已使用，请重新打开产品。'), { status: 409 });
        p.sku = held?.[0] || nextFactorySku(category.skuActiveRange, new Set([...Object.keys(occupied), ...products.map(x => x.sku)]));
        if (isFactorySku(previous?.sku) && !occupied[previous.sku]) occupied[previous.sku] = {};
        occupied[p.sku] = { productId: p.id, category: p.category, prefix: category.skuPrefix };
        // Persist the reservation first. A failed Local write can retry against the same reservation.
        await writeJson(skuLedgerFile, ledger);
      }
      await writeJson('factory-products.json', previous ? products.map(x => x.id === id ? p : x) : [p, ...products]);
    } else if (previous) {
      const rows = await patchRows('factory_products', `id=eq.${encodeURIComponent(id)}&updated_at=eq.${encodeURIComponent(previous.updatedAt)}`, toRow(p));
      if (!rows.length && issue) return readRetriedIssuance(id, p.category);
      if (!rows.length) throw Object.assign(new Error('产品已更新，请刷新。'), { status: 409 });
      return fromRow(rows[0]);
    } else if (issueOnCreate) {
      try {
        const response = await supabaseFetch('/rest/v1/factory_products', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(toRow(p)) });
        return fromRow((await response.json())[0]);
      } catch (e) {
        if (!/23505|duplicate key/.test(e.message)) throw e;
        return readRetriedIssuance(p.id, p.category);
      }
    } else {
      // INSERT with unique index; never upsert by SKU or overwrite another identity.
      const rows = await upsertRows('factory_products', [toRow(p)], 'id');
      return fromRow(rows[0]);
    }
    return p;
  });
}

async function readRetriedIssuance(id, category) {
  const [row] = await readTable('factory_products', `select=*&id=eq.${encodeURIComponent(id)}`);
  if (row?.data?.numbered && !row.data.deletionPending && row.category === category) return fromRow(row);
  throw Object.assign(new Error('发号请求已使用或产品资料已更新，请刷新后核对。'), { status: 409 });
}

function nextTimestamp(previous) { return new Date(Math.max(Date.now(), (Date.parse(previous?.updatedAt) || 0) + 1)).toISOString(); }
function productImages(p) { return p ? [...new Set([...(p.imageHistory || []), ...(p.images || []), p.mainImage, ...(p.variants || []).map(v => v.image)].filter(Boolean))] : []; }
function collectUrls(value, set = new Set()) {
  if (typeof value === 'string') set.add(value);
  else if (Array.isArray(value)) value.forEach(v => collectUrls(v, set));
  else if (value && typeof value === 'object') Object.values(value).forEach(v => collectUrls(v, set));
  return set;
}
async function readReferenceRows(table, select) {
  const result = [];
  for (let offset = 0; ; offset += 500) {
    const rows = await readTable(table, `${select}&limit=500&offset=${offset}&order=id.asc`);
    result.push(...rows);
    if (rows.length < 500) return result;
  }
}
async function otherImageReferences(id) {
  const products = (await readFactoryProducts()).filter(p => p.id !== id);
  if (isSupabaseMode()) {
    const [legacy, settings] = await Promise.all([readReferenceRows('products', 'select=*'), readReferenceRows('catalog_settings', 'select=settings')]);
    return collectUrls([products, legacy, settings]);
  }
  return collectUrls([products, await readJson('factory-settings.json', {}), await readJson('products.json', []), await readJson('catalog-settings.json', {})]);
}
async function eraseFactoryImage(url) {
  // Exact managed object paths only. Never accept a directory or a storage prefix.
  if (url.startsWith('/uploads/')) {
    if (!/^\/uploads\/[A-Za-z0-9._-]+$/.test(url)) throw new Error('图片路径无效，未删除。');
    const base = path.resolve(root(), 'public/uploads'), target = path.resolve(root(), 'public', url.slice(1));
    if (path.dirname(target) !== base) throw new Error('图片路径超出产品目录。');
    try { await unlink(target); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  } else {
    const c = getSupabaseConfig(), prefix = `${c.url}/storage/v1/object/public/${c.productsBucket}/`;
    if (!url.startsWith(prefix) || !/^factory\/[0-9a-f-]{36}\.(jpg|png)$/.test(url.slice(prefix.length))) throw new Error('图片路径不属于工厂图片，未删除。');
    await deleteStorageObject(c.productsBucket, url.slice(prefix.length));
  }
}
export async function deleteFactoryProducts(items) {
  if (!Array.isArray(items) || !items.length || items.length > 1000 || items.some(x => !x || !/^[0-9a-f-]{36}$/i.test(x.id) || typeof x.updatedAt !== 'string') || new Set(items.map(x => x.id)).size !== items.length) throw Object.assign(new Error('请选择 1 至 1000 款产品，并提供有效的产品版本。'), { status: 400 });
  return locked(async () => {
    const deleted = [], failed = [];
    for (const item of items) {
      let p;
      try {
        const products = await readFactoryProducts();
        p = products.find(x => x.id === item.id);
        if (!p) throw new Error('产品不存在，请刷新列表。');
        if (p.updatedAt !== item.updatedAt) throw new Error('该款已被其他窗口更新，请刷新后重新选择。');
        // Keep the original product only while cleanup is incomplete. This is not
        // a tombstone/archive; a successful purge removes this row entirely.
        if (!p.deletionPending) {
          const pending = { ...p, deletionPending: true, imageHistory: productImages(p), updatedAt: nextTimestamp(p) };
          if (isSupabaseMode()) {
            const rows = await patchRows('factory_products', `id=eq.${p.id}&updated_at=eq.${encodeURIComponent(p.updatedAt)}`, toRow(pending));
            if (!rows.length) throw new Error('该款已被更新，请刷新后重新选择。');
            p = fromRow(rows[0]);
          } else { await writeJson('factory-products.json', products.map(x => x.id === p.id ? pending : x)); p = pending; }
        }
        const references = await otherImageReferences(p.id);
        for (const url of productImages(p)) if (!references.has(url)) await eraseFactoryImage(url);
        if (isSupabaseMode()) {
          const rows = await deleteRows('factory_products', `id=eq.${p.id}&updated_at=eq.${encodeURIComponent(p.updatedAt)}`);
          if (!rows.length) throw new Error('产品版本发生变化，删除未完成，请刷新重试。');
        } else {
          const current = await readFactoryProducts();
          if (isFactorySku(p.sku)) {
            const ledger = await readLocalSkuLedger(current);
            const entry = ledger.occupied[p.sku];
            // A provisional number only becomes available once its product row is gone.
            if (factorySkuReserved(p)) ledger.occupied[p.sku] = { ...entry, productId: p.id, releasePending: true };
            else ledger.occupied[p.sku] = { ...entry, retired: true };
            await writeJson(skuLedgerFile, ledger);
          }
          await writeJson('factory-products.json', current.filter(x => x.id !== p.id));
        }
        deleted.push(p.id);
      } catch (e) { failed.push({ id: item.id, sku: p?.sku || '', message: `删除未完成：${e.message}` }); }
    }
    return { deleted, failed };
  });
}
export async function uploadFactoryImage(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 3 * 1024 * 1024) throw new Error('请选择 3MB 内 JPG、PNG 或 WebP 图片。');
  const sharp = (await import('sharp')).default;
  // Decode to validate content, strip metadata and bound memory/file size.
  const bytes = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 40e6 }).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer();
  const name = `${randomUUID()}.jpg`;
  if (isSupabaseMode()) {
    return uploadStorageObject(getSupabaseConfig().productsBucket, `factory/${name}`, new File([bytes], name, { type: 'image/jpeg' }));
  }
  await mkdir(path.join(root(), 'public/uploads'), { recursive: true });
  await writeFile(path.join(root(), 'public/uploads', name), bytes);
  return `/uploads/${name}`;
}
export async function readFactorySettings() {
  const { registry } = await readTaxonomySettings();
  let saved, updatedAt = null;
  if (isSupabaseMode()) {
    const row = (await readTable('catalog_settings', 'select=settings,updated_at&id=eq.factory%3Aglobal&limit=1'))[0];
    saved = row?.settings; updatedAt = row?.updated_at ?? null;
  } else { saved = await readJson('factory-settings.json', null); updatedAt = saved?.updatedAt ?? null; }
  if (saved) return normalizeAppearance({ ...saved, registry, updatedAt });
  const old = isSupabaseMode() ? await readSettings('handbag') : await readJson('catalog-settings.json', {});
  return normalizeAppearance({ exchangeRate: old.exchangeRate ?? null, whatsapp: old.whatsapp || '', email: old.email || '', moq: '', colors: DEFAULT_COLORS, templates: {}, registry, updatedAt });
}
const settingsConflict = () => Object.assign(new Error('品牌、汇率或模板已在其他窗口更新。当前修改仍保留，请载入最新设置后重新修改。'), { status: 409 });
function checkSettingsVersion(expected, previous) { if (expected !== previous.updatedAt) throw settingsConflict(); }
async function persistFactorySettings(settings, previous) {
  const { registry, updatedAt: ignoredVersion, ...persisted } = settings;
  let updatedAt = nextTimestamp(previous);
  if (isSupabaseMode()) {
    const row = { id: 'factory:global', settings: persisted, updated_at: updatedAt };
    if (previous.updatedAt !== null) {
      const rows = await patchRows('catalog_settings', `id=eq.factory%3Aglobal&updated_at=eq.${encodeURIComponent(previous.updatedAt)}`, row);
      if (!rows.length) throw settingsConflict();
      updatedAt = rows[0].updated_at;
    } else {
      try {
        const response = await supabaseFetch('/rest/v1/catalog_settings', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(row) });
        updatedAt = (await response.json())[0].updated_at;
      } catch (e) { if (/23505|duplicate key/i.test(e.message)) throw settingsConflict(); throw e; }
    }
  } else await writeJson('factory-settings.json', { ...persisted, updatedAt });
  return normalizeAppearance({ ...persisted, registry: previous.registry, updatedAt });
}
export async function saveFactorySettings(input) {
  return locked(async () => {
    const previous = await readFactorySettings();
    checkSettingsVersion(input.updatedAt, previous);
    const { categories, materials } = taxonomyOf(previous);
    const currencies = validateCurrencies(input, previous);
    const usdRate = currencies.find(c => c.code === 'USD')?.rate;
    const rate = usdRate ? Number(usdRate) : null;
    if (!Array.isArray(input.colors) || !input.colors.length || input.colors.length > MAX_FACTORY_COLORS) throw new Error(`颜色库需要 1 至 ${MAX_FACTORY_COLORS} 个选项。`);
    const colors = input.colors.map(c => {
      if (!/^[a-z0-9_-]{1,32}$/.test(c.key) || !/^#[0-9A-Fa-f]{6}$/.test(c.hex)) throw new Error('颜色 key 或 HEX 无效。');
      const en = english(c.en, 16, '英文色名');
      if (!en || !String(c.zh || '').trim()) throw new Error('颜色中英文名称不能为空。');
      return { key: c.key, zh: String(c.zh).slice(0, 20), en, hex: c.hex };
    });
    if (new Set(colors.map(c => c.key)).size !== colors.length) throw new Error('颜色 key 不能重复。');
    const products = await readFactoryProducts();
    if (products.some(p => p.colors.some(k => !colors.some(c => c.key === k)))) throw new Error('不能移除已被产品使用的颜色。');
    const appearance = validateAppearance({ ...previous, ...input,
      typography: { ...previous.typography, ...input.typography, roles: { ...previous.typography.roles, ...input.typography?.roles } },
      layout: { ...previous.layout, ...input.layout },
      registry: previous.registry,
      materialThemes: Object.fromEntries(materials.map(m => [m.key, { ...previous.materialThemes[m.key], ...input.materialThemes?.[m.key] }])),
      categoryOptions: Object.fromEntries(categories.map(c => [c.key, { ...previous.categoryOptions[c.key], ...input.categoryOptions?.[c.key] }]))
    });
    const moq = String(input.moq || '').trim();
    if (moq && !/^[1-9][0-9]{0,6}$/.test(moq)) throw new Error('MOQ 请填写正整数或留空。');
    const whatsapp = english(input.whatsapp, 48, 'WhatsApp');
    if (whatsapp && whatsapp !== previous.whatsapp && !normalizeWhatsAppDigits(whatsapp)) {
      throw new Error('WhatsApp 请输入含国家区号的业务号码，例如 +861XXXXXXXXXX。');
    }
    const showroomPhotos = {};
    for (const slot of ['owner', 'factory']) {
      const url = input.showroomPhotos?.[slot] ?? previous.showroomPhotos?.[slot] ?? '';
      if (typeof url !== 'string' || (url && !validShowroomPhoto(url))) throw new Error('展厅照片无效，请重新上传。');
      if (url) showroomPhotos[slot] = url;
    }
    const settings = { ...appearance, currencies, currencyVersion: 1, exchangeRate: rate, whatsapp, showroomPhotos, email: english(input.email, 80, '邮箱'), moq, colors, templates: previous.templates || {}, templateInfo: previous.templateInfo || {} };
    return persistFactorySettings(settings, previous);
  });
}
export async function checkFactoryTemplateTarget(category, slot, expectedUpdatedAt) {
  checkSettingsVersion(expectedUpdatedAt, await readFactorySettings());
  if (!taxonomyOf((await readTaxonomySettings()).registry).categories.some(c => c.key === category) || !['cover', 'about', 'backCover'].includes(slot)) throw new Error('模板品类或页型无效。');
}

export async function saveFactoryTemplate(category, slot, file, expectedUpdatedAt) {
  await checkFactoryTemplateTarget(category, slot, expectedUpdatedAt);
  // Explicit factory uploads only; do not inherit/crop legacy A4 backgrounds.
  validateFactoryTemplateImage(file);
  const sharp = (await import('sharp')).default;
  const source = Buffer.from(await file.arrayBuffer());
  const meta = await sharp(source, { limitInputPixels: 40e6 }).metadata();
  // Separate from product compression: preserve transparency and small typeset details.
  const pipeline = sharp(source, { limitInputPixels: 40e6 }).rotate().resize(1800, 2400, { fit: 'inside', withoutEnlargement: true });
  const png = meta.hasAlpha || file.type === 'image/png';
  const { data: bytes, info } = await (png ? pipeline.png({ compressionLevel: 9 }) : pipeline.jpeg({ quality: 95, chromaSubsampling: '4:4:4' })).toBuffer({ resolveWithObject: true });
  const name = `${randomUUID()}.${png ? 'png' : 'jpg'}`;
  let url;
  if (isSupabaseMode()) url = await uploadStorageObject(getSupabaseConfig().productsBucket, `factory/${name}`, new File([bytes], name, { type: png ? 'image/png' : 'image/jpeg' }));
  else { await mkdir(path.join(root(), 'public/uploads'), { recursive: true }); await writeFile(path.join(root(), 'public/uploads', name), bytes); url = `/uploads/${name}`; }
  try { return await locked(async () => {
    const settings = await readFactorySettings();
    checkSettingsVersion(expectedUpdatedAt, settings);
    if (!settings.registry.categories.some(c => c.key === category)) throw new Error('品类已移除，请刷新。');
    settings.templates = { ...settings.templates, [category]: { ...settings.templates[category], [slot]: url } };
    settings.templateInfo = { ...settings.templateInfo, [category]: { ...settings.templateInfo?.[category], [slot]: { width: info.width, height: info.height, format: info.format } } };
    return persistFactorySettings(settings, settings);
  }); } catch (e) {
    // This UUID belongs only to this failed upload; never remove an older/shared template.
    try { await eraseFactoryImage(url); } catch {}
    throw e;
  }
}
export async function clearFactoryTemplate(category, slot, expectedUpdatedAt) {
  if (!taxonomyOf((await readTaxonomySettings()).registry).categories.some(c => c.key === category) || !['cover', 'about', 'backCover'].includes(slot)) throw new Error('模板品类或页型无效。');
  return locked(async () => {
    const settings = await readFactorySettings();
    checkSettingsVersion(expectedUpdatedAt, settings);
    settings.templates = { ...settings.templates, [category]: { ...settings.templates[category], [slot]: '' } };
    settings.templateInfo = { ...settings.templateInfo, [category]: { ...settings.templateInfo?.[category], [slot]: null } };
    return persistFactorySettings(settings, settings);
  });
}
export async function readFactoryImage(url) {
  if (!validImage(url)) throw new Error('图片地址无效。');
  if (url.startsWith('/uploads/')) return readFile(path.join(root(), 'public', url));
  const response = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: 'error' });
  if (!response.ok) throw new Error(`图片读取失败 (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

export async function readShowroomPhoto(slot) {
  if (slot !== 'owner' && slot !== 'factory') throw new Error('展厅照片不存在。');
  const url = (await readFactorySettings()).showroomPhotos?.[slot];
  if (!url || !validShowroomPhoto(url)) throw new Error('展厅照片不存在。');
  return readFactoryImage(url);
}
