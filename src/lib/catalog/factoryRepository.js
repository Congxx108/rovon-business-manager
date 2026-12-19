import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { catalogLocalRoot, isSupabaseMode } from '@/lib/catalog/dataSource';
import { readTable, patchRows, upsertRows, deleteRows, supabaseFetch, getSupabaseConfig, uploadStorageObject, deleteStorageObject } from '@/lib/catalog/supabaseRest';
import { nextMonotonicTimestamp, readLocalJson as readJson, writeLocalJson as writeJson, writeCatalogSettingRow } from '@/lib/catalog/localStore';
import { normalizeFactoryProduct, normalizeProductTags, productTags, DEFAULT_COLORS, MAX_FACTORY_COLORS, english } from '@/lib/catalog/factoryCatalog';
import { normalizeAppearance, validateAppearance } from '@/lib/catalog/factoryAppearance';
import { validateCurrencies } from '@/lib/catalog/factoryCurrencies';
import { readTaxonomySettings } from '@/lib/catalog/factoryTaxonomyRepository';
import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';
import { factoryNumberingCategory, factoryNumberingEnabled, factorySkuReserved, factorySpecsLocked, isFactorySku, nextFactorySku, validFactorySpecs } from '@/lib/catalog/factorySku';
import { factoryWriteLock as locked } from '@/lib/catalog/factoryWriteLock';
import { validateFactoryTemplateImage } from '@/lib/catalog/factoryTemplateImage';
import { defaultWhatsAppCode, normalizeWhatsAppChannels, normalizeWhatsAppDigits, validateWhatsAppChannels } from '@/lib/catalog/whatsappChannels';
import {
  deleteR2Object,
  deriveR2VariantPath,
  extractR2ObjectKey,
  getR2PublicBaseUrl,
  isManagedR2ImageUrl,
  isR2Configured,
  r2PublicUrl,
  uploadR2Object,
} from '@/lib/catalog/r2Storage';

const root = () => catalogLocalRoot();
const fromRow = r => ({ ...r.data, id: r.id, businessLine: r.business_line || r.data?.businessLine || 'factory', sku: r.sku || '', category: r.category, material: r.material, listed: r.listed, createdAt: r.created_at, updatedAt: r.updated_at });
const toRow = p => ({ id: p.id, business_line: p.businessLine === 'clearance' ? 'clearance' : 'factory', sku: p.sku || null, category: p.category, material: p.material, listed: p.listed, data: p, created_at: p.createdAt, updated_at: p.updatedAt });
const toLegacyRow = p => ({ id: p.id, sku: p.sku || null, category: p.category, material: p.material, listed: p.listed, data: p, created_at: p.createdAt, updated_at: p.updatedAt });
const isMissingBusinessLineCol = err => /business_line/i.test(String(err?.message || err)) && /does not exist|schema cache|Could not find/i.test(String(err?.message || err));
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
async function productRows(select, where = '') {
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const page = await readTable('factory_products', `select=${select}${where}&order=created_at.desc,id.desc&limit=500&offset=${offset}`);
    rows.push(...page);
    if (page.length < 500) return rows;
  }
}
export async function readFactoryProducts(line = 'all') {
  if (!['factory', 'clearance', 'all'].includes(line)) throw new Error('业务线无效。');
  if (isSupabaseMode()) {
    try {
      return (await productRows('*', line === 'all' ? '' : '&business_line=eq.' + line)).map(fromRow);
    } catch (err) {
      if (line === 'all' || !isMissingBusinessLineCol(err)) throw err;
    }
  }
  const all = isSupabaseMode() ? (await productRows('*')).map(fromRow) : await readJson('factory-products.json', []);
  return line === 'all' ? all : all.filter(p => (p.businessLine || 'factory') === line);
}

export async function readProductCategories() {
  if (isSupabaseMode()) return productRows('category,material');
  return (await readFactoryProducts()).map(({ category, material }) => ({ category, material }));
}

export async function readFactoryProductById(id) {
  if (!id || typeof id !== 'string') return null;
  if (!isSupabaseMode()) {
    const products = await readJson('factory-products.json', []);
    return products.find(p => p.id === id) || null;
  }
  const rows = await readTable('factory_products', `select=*&id=eq.${encodeURIComponent(id)}&limit=1`);
  return rows[0] ? fromRow(rows[0]) : null;
}
export async function readFactoryProductsByIds(ids) {
  const unique = Array.from(new Set((Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && id.trim()).map(id => id.trim()))).slice(0, 100);
  if (!unique.length) return [];
  if (!isSupabaseMode()) {
    const idSet = new Set(unique);
    const products = await readJson('factory-products.json', []);
    return products.filter(p => idSet.has(p.id));
  }
  const safeIds = unique.filter(id => /^[0-9a-f-]{36}$/i.test(id));
  if (!safeIds.length) return [];
  const rows = await readTable('factory_products', `select=*&id=in.(${safeIds.join(',')})`);
  return rows.map(fromRow);
}
function validImage(url) {
  if (typeof url !== 'string' || !url) return false;
  if (/^\/uploads\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:jpe?g|png|webp)$/i.test(url)) return !isSupabaseMode();
  if (!isSupabaseMode()) return false;
  if (isManagedR2ImageUrl(url)) return true;
  const c = getSupabaseConfig();
  const prefix = `${c.url}/storage/v1/object/public/${c.productsBucket}/`;
  if (!url.startsWith(prefix)) return false;
  const rel = url.slice(prefix.length);
  if (!rel || rel.includes('..') || rel.startsWith('/')) return false;
  return /^(?:factory|products|handbag)\/[A-Za-z0-9._/%-]+\.(?:jpe?g|png|webp)$/i.test(rel);
}

function nextClearanceSku(products) {
  let max = 0;
  for (const p of products) {
    const match = /^ROVON-(\d+)$/i.exec(String(p?.sku || '').trim());
    if (match) max = Math.max(max, Number(match[1]));
  }
  const used = new Set(products.map(p => String(p?.sku || '').trim().toUpperCase()).filter(Boolean));
  for (let n = max + 1; n < max + 10000; n++) {
    const candidate = `ROVON-${String(n).padStart(3, '0')}`;
    if (!used.has(candidate)) return candidate;
  }
  return `ROVON-${Date.now().toString().slice(-5)}`;
}

function validShowroomPhoto(url) {
  if (typeof url !== 'string' || !url) return false;
  const name = url.split('/').at(-1);
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.jpg$/.test(name)) return false;
  if (!isSupabaseMode()) return url === `/uploads/${name}`;
  const r2Base = getR2PublicBaseUrl();
  if (r2Base && url === `${r2Base}/factory/${name}`) return true;
  const { url: origin, productsBucket } = getSupabaseConfig();
  return url === `${origin}/storage/v1/object/public/${productsBucket}/factory/${name}`;
}
export async function saveClearanceBatch(items) {
  if (!Array.isArray(items) || !items.length || items.length > 20 || new Set(items.map(x => x.id)).size !== items.length) {
    throw new Error('每批需要 1 至 20 个不同的录入编号。');
  }
  const { registry } = await readTaxonomySettings();
  const rows = items.map(({ id, image, priceCny, stockQty, clearanceCategory = 'handbag' }) => {
    if (!registry.clearanceCategories.some(c => c.key === clearanceCategory && c.active)) throw new Error('请选择启用的尾货品类。');
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id) || !validImage(image)) throw new Error('录入编号或图片无效。');
    const data = normalizeFactoryProduct({ businessLine: 'clearance', clearanceCategory, mainImage: image, images: [image], priceCny, stockQty }, null, null);
    return { ...data, id, imageHistory: [image] };
  });
  if (isSupabaseMode()) {
    const res = await supabaseFetch('/rest/v1/rpc/insert_clearance_batch', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p_items: rows }),
    });
    return (await res.json()).map(fromRow);
  }
  return locked(async () => {
    const products = await readFactoryProducts();
    const saved = rows.map(row => {
      const existing = products.find(p => p.id === row.id);
      if (existing) {
        if (existing.businessLine !== 'clearance' || existing.mainImage !== row.mainImage) throw new Error('录入编号冲突。');
        return existing;
      }
      const now = nextTimestamp();
      const product = { ...row, sku: nextClearanceSku(products), createdAt: now, updatedAt: now };
      products.unshift(product);
      return product;
    });
    await writeJson('factory-products.json', products);
    return saved;
  });
}

export async function batchUpdateProductTags(ids, { addTags = [], removeTags = [] } = {}) {
  const uniqueIds = Array.from(new Set((Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && id.trim()).map(id => id.trim())));
  if (!uniqueIds.length) throw Object.assign(new Error('请先选择至少 1 款产品。'), { status: 400 });
  if (uniqueIds.length > 500) throw Object.assign(new Error('单次批量打标最多支持 500 款产品。'), { status: 400 });
  const toAdd = normalizeProductTags(addTags);
  const toRemoveSet = new Set(normalizeProductTags(removeTags));
  if (!toAdd.length && !toRemoveSet.size) throw Object.assign(new Error('请提供要添加或移除的标签。'), { status: 400 });

  const applyTags = product => {
    const merged = productTags(product).filter(t => !toRemoveSet.has(t));
    for (const t of toAdd) {
      if (!merged.includes(t)) merged.push(t);
    }
    const nextTags = normalizeProductTags(merged);
    const next = { ...product, updatedAt: nextTimestamp(product) };
    if (nextTags.length) next.tags = nextTags;
    else delete next.tags;
    return next;
  };

  if (isSupabaseMode()) {
    const idSet = new Set(uniqueIds);
    const all = await readFactoryProducts('all');
    const targets = all.filter(p => idSet.has(p.id) && !p.deletionPending);
    if (!targets.length) return { updatedCount: 0, products: [] };
    const updated = [];
    for (const product of targets) {
      const next = applyTags(product);
      const rows = await patchRows('factory_products', `id=eq.${encodeURIComponent(product.id)}`, {
        data: next,
        updated_at: next.updatedAt,
      });
      if (rows[0]) updated.push(fromRow(rows[0]));
    }
    return { updatedCount: updated.length, products: updated };
  }

  return locked(async () => {
    const idSet = new Set(uniqueIds);
    const products = await readJson('factory-products.json', []);
    const updated = [];
    for (let i = 0; i < products.length; i++) {
      const p = products[i];
      if (!idSet.has(p.id) || p.deletionPending) continue;
      const next = applyTags(p);
      products[i] = next;
      updated.push(next);
    }
    await writeJson('factory-products.json', products);
    return { updatedCount: updated.length, products: updated };
  });
}

export async function saveFactoryProduct(input, id = '', existing) {
  return locked(async () => {
    const issue = input.issueSku === true;
    const issueOnCreate = issue && !id;
    const requestId = issueOnCreate ? String(input.issueRequestId || '').toLowerCase() : '';
    if (issueOnCreate && !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId)) throw new Error('发号请求标识无效，请重新打开新增产品。');
    const remote = isSupabaseMode();
    const [products, stored, pending, config] = remote ? await Promise.all([
      input.businessLine === 'clearance' && !input.sku ? productRows('id,sku') : [],
      existing ?? (id || requestId ? readFactoryProductById(id || requestId) : null),
      input.businessLine === 'clearance' ? [] : productRows('data', '&data->>deletionPending=eq.true'),
      input.businessLine === 'clearance' ? null : readFactorySettings(),
    ]) : [await readFactoryProducts(), null, []];
    const previous = remote ? stored : products.find(p => p.id === (id || requestId));
    // The database enforces upper(sku) uniqueness even across concurrent writes.
    if (id && !previous) throw Object.assign(new Error('产品不存在。'), { status: 404 });
    if (previous?.deletionPending) throw Object.assign(new Error('该款正在永久删除，请完成删除后再操作。'), { status: 409 });
    if (issue && previous?.numbered && previous.category === input.category) return previous;
    if (issueOnCreate && previous) throw Object.assign(new Error('发号请求已对应另一条产品记录，请刷新后核对。'), { status: 409 });
    if (previous && input.updatedAt !== previous.updatedAt) throw Object.assign(new Error('该款已被其他窗口更新，请重新打开后编辑。'), { status: 409 });
    const isClearance = input.businessLine === 'clearance' || previous?.businessLine === 'clearance';
    if (isClearance) {
      const { registry } = await readTaxonomySettings();
      const category = input.clearanceCategory ?? previous?.clearanceCategory ?? 'handbag';
      if (!registry.clearanceCategories.some(c => c.key === category && (c.active || (previous && category === (previous.clearanceCategory || 'handbag'))))) throw new Error('请选择启用的尾货品类。');
      const fields = normalizeFactoryProduct({ ...input, businessLine: 'clearance', sku: input.sku ?? previous?.sku ?? '' }, null, previous);
      if (!fields.sku) fields.sku = nextClearanceSku(products);
      if (fields.sku && products.some(p => p.id !== id && String(p.sku || "").toUpperCase() === fields.sku)) {
        throw Object.assign(new Error('尾货编号重复（忽略大小写），请核对原款。'), { status: 409 });
      }
      if (fields.images.some(url => !validImage(url))) throw new Error('图片必须通过本系统上传。');
      const now = nextTimestamp(previous);
      const p = { ...fields, imageHistory: [...new Set([...productImages(previous), ...productImages(fields)])], id: previous?.id || randomUUID(), createdAt: previous?.createdAt || now, updatedAt: now };
      if (!isSupabaseMode()) {
        await writeJson('factory-products.json', previous ? products.map(x => x.id === id ? p : x) : [p, ...products]);
        return p;
      }
      try {
        if (previous) {
          const rows = await patchRows('factory_products', `id=eq.${encodeURIComponent(id)}&updated_at=eq.${encodeURIComponent(previous.updatedAt)}`, toRow(p));
          if (!rows.length) throw Object.assign(new Error('产品已更新，请刷新。'), { status: 409 });
          return fromRow(rows[0]);
        }
        const rows = await upsertRows('factory_products', [toRow(p)], 'id');
        return fromRow(rows[0]);
      } catch (e) {
        if (isMissingBusinessLineCol(e)) {
          throw Object.assign(new Error('数据库尚未执行最新迁移（business_line），请先在 Supabase 运行 20261214120000 迁移脚本后再保存尾货。'), { status: 503 });
        }
        throw e;
      }
    }
    const settings = config ?? await readFactorySettings();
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
    if (fields.sku && products.some(p => p.id !== id && String(p.sku || "").toUpperCase() === fields.sku)) throw Object.assign(new Error('货号重复（忽略大小写），请核对原款。'), { status: 409 });
    if (fields.colors.some(k => !settings.colors.some(c => c.key === k))) throw new Error('请选择颜色库中的有效颜色。');
    if (fields.images.some(url => !validImage(url))) throw new Error('图片必须通过本系统上传。');
    const reserved = new Set((remote ? pending.map(row => row.data) : products.filter(p => p.deletionPending)).flatMap(productImages));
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
      let rows;
      try {
        rows = await patchRows('factory_products', `id=eq.${encodeURIComponent(id)}&updated_at=eq.${encodeURIComponent(previous.updatedAt)}`, toRow(p));
      } catch (e) {
        if (!isMissingBusinessLineCol(e)) throw e;
        rows = await patchRows('factory_products', `id=eq.${encodeURIComponent(id)}&updated_at=eq.${encodeURIComponent(previous.updatedAt)}`, toLegacyRow(p));
      }
      if (!rows.length && issue) return readRetriedIssuance(id, p.category);
      if (!rows.length) throw Object.assign(new Error('产品已更新，请刷新。'), { status: 409 });
      return fromRow(rows[0]);
    } else if (issueOnCreate) {
      try {
        let response;
        try {
          response = await supabaseFetch('/rest/v1/factory_products', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(toRow(p)) });
        } catch (e) {
          if (!isMissingBusinessLineCol(e)) throw e;
          response = await supabaseFetch('/rest/v1/factory_products', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(toLegacyRow(p)) });
        }
        return fromRow((await response.json())[0]);
      } catch (e) {
        if (!/23505|duplicate key/.test(e.message)) throw e;
        return readRetriedIssuance(p.id, p.category);
      }
    } else {
      // INSERT with unique index; never upsert by SKU or overwrite another identity.
      let rows;
      try {
        rows = await upsertRows('factory_products', [toRow(p)], 'id');
      } catch (e) {
        if (!isMissingBusinessLineCol(e)) throw e;
        rows = await upsertRows('factory_products', [toLegacyRow(p)], 'id');
      }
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

function nextTimestamp(previous) { return nextMonotonicTimestamp(previous?.updatedAt); }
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
    const r2Key = extractR2ObjectKey(url);
    if (r2Key) {
      if (!/^factory\/[0-9a-f-]{36}\.(jpg|png)$/.test(r2Key)) {
        // Legacy migrated clearance images stay untouched in storage to preserve rollback safety.
        if (/^(?:products|handbag)\/[A-Za-z0-9._/%-]+\.(?:jpe?g|png|webp)$/i.test(r2Key)) return;
        throw new Error('图片路径不属于工厂图片，未删除。');
      }
      await deleteR2Object(r2Key);
      if (r2Key.endsWith('.jpg')) {
        const stem = r2Key.slice(0, -4);
        await Promise.allSettled([
          deleteR2Object(`${stem}_t.jpg`),
          deleteR2Object(`${stem}_f.jpg`),
        ]);
      }
      return;
    }
    const c = getSupabaseConfig(), prefix = `${c.url}/storage/v1/object/public/${c.productsBucket}/`;
    if (!url.startsWith(prefix)) throw new Error('图片路径不属于产品存储桶，未删除。');
    const objectPath = url.slice(prefix.length);
    if (!/^factory\/[0-9a-f-]{36}\.(jpg|png)$/.test(objectPath)) {
      // Legacy migrated clearance images stay untouched in storage to preserve rollback safety.
      if (/^(?:products|handbag)\/[A-Za-z0-9._/%-]+\.(?:jpe?g|png|webp)$/i.test(objectPath)) return;
      throw new Error('图片路径不属于工厂图片，未删除。');
    }
    await deleteStorageObject(c.productsBucket, objectPath);
    if (objectPath.endsWith('.jpg')) {
      const stem = objectPath.slice(0, -4);
      await Promise.allSettled([
        deleteStorageObject(c.productsBucket, `${stem}_t.jpg`),
        deleteStorageObject(c.productsBucket, `${stem}_f.jpg`),
      ]);
    }
  }
}
export async function deleteFactoryProducts(items) {
  if (!Array.isArray(items) || !items.length || items.length > 1000 || items.some(x => !x || !/^[0-9a-f-]{36}$/i.test(x.id) || typeof x.updatedAt !== 'string') || new Set(items.map(x => x.id)).size !== items.length) throw Object.assign(new Error('请选择 1 至 1000 款产品，并提供有效的产品版本。'), { status: 400 });
  return locked(async () => {
    const deleted = [], failed = [];
    for (const item of items) {
      let p;
      try {
        const products = isSupabaseMode() ? [] : await readFactoryProducts();
        p = isSupabaseMode() ? await readFactoryProductById(item.id) : products.find(x => x.id === item.id);
        if (!p) throw new Error('产品不存在，请刷新列表。');
        if (p.updatedAt !== item.updatedAt) throw new Error('该款已被其他窗口更新，请刷新后重新选择。');
        // Keep the original product only while cleanup is incomplete. This is not
        // a tombstone/archive; a successful purge removes this row entirely.
        if (!p.deletionPending) {
          const pending = { ...p, deletionPending: true, imageHistory: productImages(p), updatedAt: nextTimestamp(p) };
          if (isSupabaseMode()) {
            let rows;
            try {
              rows = await patchRows('factory_products', `id=eq.${p.id}&updated_at=eq.${encodeURIComponent(p.updatedAt)}`, toRow(pending));
            } catch (e) {
              if (!isMissingBusinessLineCol(e)) throw e;
              rows = await patchRows('factory_products', `id=eq.${p.id}&updated_at=eq.${encodeURIComponent(p.updatedAt)}`, toLegacyRow(pending));
            }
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
  const input = Buffer.from(await file.arrayBuffer());
  // Decode once, strip metadata and pre-generate canonical + showroom thumb/full sizes.
  const base = sharp(input, { limitInputPixels: 40e6 }).rotate().flatten({ background: '#ffffff' });
  const id = randomUUID();
  const name = `${id}.jpg`;
  if (isSupabaseMode()) {
    const [canonical, thumb, full] = await Promise.all([
      base.clone().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer(),
      base.clone().resize(520, 520, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78, mozjpeg: true }).toBuffer(),
      base.clone().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 84, mozjpeg: true }).toBuffer(),
    ]);
    if (isR2Configured()) {
      const [publicUrl] = await Promise.all([
        uploadR2Object(`factory/${name}`, canonical, { contentType: 'image/jpeg' }),
        uploadR2Object(`factory/${id}_t.jpg`, thumb, { contentType: 'image/jpeg' }),
        uploadR2Object(`factory/${id}_f.jpg`, full, { contentType: 'image/jpeg' }),
      ]);
      return publicUrl;
    }
    const bucket = getSupabaseConfig().productsBucket;
    const [publicUrl] = await Promise.all([
      uploadStorageObject(bucket, `factory/${name}`, new File([canonical], name, { type: 'image/jpeg' })),
      uploadStorageObject(bucket, `factory/${id}_t.jpg`, new File([thumb], `${id}_t.jpg`, { type: 'image/jpeg' })).catch(() => null),
      uploadStorageObject(bucket, `factory/${id}_f.jpg`, new File([full], `${id}_f.jpg`, { type: 'image/jpeg' })).catch(() => null),
    ]);
    return publicUrl;
  }
  const bytes = await base.resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  await mkdir(path.join(root(), 'public/uploads'), { recursive: true });
  await writeFile(path.join(root(), 'public/uploads', name), bytes);
  return `/uploads/${name}`;
}
export async function readFactorySettings(taxonomyPromise = readTaxonomySettings()) {
  let registry, saved, updatedAt = null;
  if (isSupabaseMode()) {
    const [taxonomy, rows] = await Promise.all([
      taxonomyPromise,
      readTable('catalog_settings', 'select=settings,updated_at&id=eq.factory%3Aglobal&limit=1'),
    ]);
    registry = taxonomy.registry;
    saved = rows[0]?.settings; updatedAt = rows[0]?.updated_at ?? null;
  } else {
    const [taxonomy, localSaved] = await Promise.all([
      taxonomyPromise,
      readJson('factory-settings.json', null),
    ]);
    registry = taxonomy.registry;
    saved = localSaved; updatedAt = saved?.updatedAt ?? null;
  }
  if (saved) return normalizeAppearance({ ...saved, registry, updatedAt });
  const old = isSupabaseMode()
    ? (await readTable('catalog_settings', 'select=settings&id=eq.catalog%3Ahandbag&limit=1').catch(() => []))[0]?.settings || {}
    : await readJson('catalog-settings.json', {});
  return normalizeAppearance({ exchangeRate: old.exchangeRate ?? null, whatsapp: old.whatsapp || '', email: old.email || '', moq: '', colors: DEFAULT_COLORS, templates: {}, registry, updatedAt });
}
const settingsConflict = () => Object.assign(new Error('品牌、汇率或模板已在其他窗口更新。当前修改仍保留，请载入最新设置后重新修改。'), { status: 409 });
function checkSettingsVersion(expected, previous) { if (expected !== previous.updatedAt) throw settingsConflict(); }
async function persistFactorySettings(settings, previous) {
  const { registry, updatedAt: ignoredVersion, ...persisted } = settings;
  void registry; void ignoredVersion;
  const updatedAt = await writeCatalogSettingRow({
    rowId: 'factory:global',
    localFileName: 'factory-settings.json',
    settings: persisted,
    previousUpdatedAt: previous.updatedAt,
    onConflict: settingsConflict,
    localValue: ts => ({ ...persisted, updatedAt: ts }),
  });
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
    const products = isSupabaseMode() ? await productRows('colors:data->colors') : await readFactoryProducts();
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
    const prevChannels = normalizeWhatsAppChannels(previous);
    const hasChannelsInput = Array.isArray(input.whatsappChannels);
    const channelsChanged = hasChannelsInput && JSON.stringify(input.whatsappChannels) !== JSON.stringify(prevChannels);
    let whatsappChannels;
    let whatsapp;
    if (hasChannelsInput && (channelsChanged || input.whatsapp === undefined || input.whatsapp === previous.whatsapp)) {
      whatsappChannels = validateWhatsAppChannels(input.whatsappChannels);
      const defaultChannel = whatsappChannels.find(c => c.isDefault) || whatsappChannels[0];
      whatsapp = defaultChannel?.number || '';
    } else {
      whatsapp = english(input.whatsapp, 48, 'WhatsApp');
      if (whatsapp && whatsapp !== previous.whatsapp && !normalizeWhatsAppDigits(whatsapp)) {
        throw new Error('WhatsApp 请输入含国家区号的业务号码，例如 +861XXXXXXXXXX。');
      }
      if (!whatsapp) {
        whatsappChannels = [];
      } else if (prevChannels.length > 0) {
        const defaultIdx = Math.max(0, prevChannels.findIndex(c => c.isDefault));
        whatsappChannels = prevChannels.map((c, idx) =>
          idx === defaultIdx ? { ...c, number: whatsapp, code: defaultWhatsAppCode(whatsapp) || c.code } : c
        );
      } else {
        whatsappChannels = [{ code: defaultWhatsAppCode(whatsapp), number: whatsapp, label: '', isDefault: true, aliases: [] }];
      }
    }
    const showroomPhotos = {};
    for (const slot of ['owner', 'factory']) {
      const url = input.showroomPhotos?.[slot] ?? previous.showroomPhotos?.[slot] ?? '';
      if (typeof url !== 'string' || (url && !validShowroomPhoto(url))) throw new Error('展厅照片无效，请重新上传。');
      if (url) showroomPhotos[slot] = url;
    }
    const settings = { ...appearance, currencies, currencyVersion: 1, exchangeRate: rate, whatsapp, whatsappChannels, showroomPhotos, email: english(input.email, 80, '邮箱'), moq, colors, templates: previous.templates || {}, templateInfo: previous.templateInfo || {} };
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
  if (isSupabaseMode()) {
    url = isR2Configured()
      ? await uploadR2Object(`factory/${name}`, bytes, { contentType: png ? 'image/png' : 'image/jpeg' })
      : await uploadStorageObject(getSupabaseConfig().productsBucket, `factory/${name}`, new File([bytes], name, { type: png ? 'image/png' : 'image/jpeg' }));
  }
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

const VARIANT_CACHE_MAX_ENTRIES = 150;
const VARIANT_CACHE_MAX_BYTES = 24 * 1024 * 1024;
const variantCache = new Map();
let variantCacheBytes = 0;

function getCachedVariant(key) {
  const hit = variantCache.get(key);
  if (!hit) return null;
  variantCache.delete(key);
  variantCache.set(key, hit);
  return hit;
}

function setCachedVariant(key, buffer) {
  if (buffer.byteLength > 2 * 1024 * 1024) return;
  if (variantCache.has(key)) {
    variantCacheBytes -= variantCache.get(key).byteLength;
    variantCache.delete(key);
  }
  while (variantCache.size >= VARIANT_CACHE_MAX_ENTRIES || variantCacheBytes + buffer.byteLength > VARIANT_CACHE_MAX_BYTES) {
    const oldestKey = variantCache.keys().next().value;
    if (!oldestKey) break;
    variantCacheBytes -= variantCache.get(oldestKey).byteLength;
    variantCache.delete(oldestKey);
  }
  variantCache.set(key, buffer);
  variantCacheBytes += buffer.byteLength;
}

function variantStorageInfo(url, size) {
  if (!isSupabaseMode() || typeof url !== 'string') return null;
  const r2Key = extractR2ObjectKey(url);
  if (r2Key) {
    const variantPath = deriveR2VariantPath(r2Key, size);
    if (!variantPath) return null;
    return { storage: 'r2', variantPath, variantUrl: r2PublicUrl(variantPath) };
  }
  const c = getSupabaseConfig();
  const prefix = `${c.url}/storage/v1/object/public/${c.productsBucket}/`;
  if (!url.startsWith(prefix)) return null;
  const objectPath = url.slice(prefix.length);
  if (!/^factory\/[0-9a-f-]{36}\.jpg$/i.test(objectPath)) return null;
  const suffix = size === 'full' ? '_f.jpg' : '_t.jpg';
  const variantPath = `${objectPath.slice(0, -4)}${suffix}`;
  return { storage: 'supabase', bucket: c.productsBucket, variantPath, variantUrl: `${prefix}${variantPath}` };
}

export async function readFactoryImageVariant(url, size = 'thumb') {
  if (!validImage(url)) throw new Error('图片地址无效。');
  const normalizedSize = size === 'full' ? 'full' : 'thumb';
  const cacheKey = `${normalizedSize}:${url}`;
  const cached = getCachedVariant(cacheKey);
  if (cached) return cached;

  const variant = variantStorageInfo(url, normalizedSize);
  if (variant) {
    try {
      const prebuilt = await fetch(variant.variantUrl, { signal: AbortSignal.timeout(8000), redirect: 'error' });
      if (prebuilt.ok) {
        const buffer = Buffer.from(await prebuilt.arrayBuffer());
        setCachedVariant(cacheKey, buffer);
        return buffer;
      }
    } catch {
      // Fall back to canonical image resize and backfill below.
    }
  }

  const rawBytes = await readFactoryImage(url);
  const sharp = (await import('sharp')).default;
  const maxEdge = normalizedSize === 'full' ? 1200 : 520;
  const quality = normalizedSize === 'full' ? 84 : 78;
  const output = await sharp(rawBytes, { limitInputPixels: 40e6 })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(maxEdge, maxEdge, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality, mozjpeg: true })
    .toBuffer();

  setCachedVariant(cacheKey, output);
  if (variant) {
    // Lazy self-healing backfill for legacy images uploaded before variant pre-generation.
    if (variant.storage === 'r2' && isR2Configured()) {
      uploadR2Object(variant.variantPath, output, { contentType: 'image/jpeg' }).catch(() => {});
    } else if (variant.storage === 'supabase') {
      uploadStorageObject(
        variant.bucket,
        variant.variantPath,
        new File([output], path.basename(variant.variantPath), { type: 'image/jpeg' })
      ).catch(() => {});
    }
  }
  return output;
}

export async function readShowroomPhoto(slot) {
  if (slot !== 'owner' && slot !== 'factory') throw new Error('展厅照片不存在。');
  const url = (await readFactorySettings()).showroomPhotos?.[slot];
  if (!url || !validShowroomPhoto(url)) throw new Error('展厅照片不存在。');
  return readFactoryImage(url);
}
