import { randomBytes, randomUUID } from 'node:crypto';
import { isSupabaseMode } from '@/lib/catalog/dataSource';
import { readTable, upsertRows, patchRows, deleteRows, supabaseFetch } from '@/lib/catalog/supabaseRest';
import { readLocalJson, writeLocalJson } from '@/lib/catalog/localStore';
import { factoryWriteLock as locked } from '@/lib/catalog/factoryWriteLock';
import { formatCurrencyPrice } from '@/lib/catalog/factoryCurrencies';
import { factoryNumberingCategory, factoryOrderCode, skuCatalogText } from '@/lib/catalog/factorySku';
import { CLEARANCE_CATEGORY } from '@/lib/catalog/factoryCatalog';
import { normalizeWhatsAppCode } from '@/lib/catalog/whatsappChannels';

const INQUIRIES_FILE = 'catalog-inquiries.json';
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const SHORT_CODE_RE = /^INQ-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4,6}$/;
const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const VALID_STATUSES = new Set(['new', 'quoted', 'ordered', 'archived']);

export function createInquiryShortCode(length = 4) {
  const bytes = randomBytes(length);
  let suffix = '';
  for (let i = 0; i < length; i++) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `INQ-${suffix}`;
}

export function normalizeInquiryShortCode(raw) {
  const text = String(raw || '').trim().toUpperCase().replace(/^#/, '');
  return SHORT_CODE_RE.test(text) ? text : '';
}

function isMissingInquiryTable(err) {
  const msg = String(err?.message || '');
  return /catalog_inquiries/i.test(msg) && /does not exist|schema cache|Could not find|404|PGRST205|42P01/i.test(msg);
}

function fromRow(row) {
  return {
    id: row.id,
    shortCode: row.short_code,
    shareId: row.share_id,
    shareShortCode: row.share_short_code || '',
    shareTitle: row.share_title || '',
    customerId: row.customer_id || null,
    customerLabel: row.customer_label || '',
    customerContact: row.customer_contact || '',
    waCode: row.wa_code || '',
    orderMode: row.order_mode === 'oem' ? 'oem' : 'ready_stock',
    destination: row.destination || '',
    currencyPrimary: row.currency_primary || 'USD',
    currencySecondary: row.currency_secondary || null,
    totalStyles: Number(row.total_styles || 0),
    totalPcs: Number(row.total_pcs || 0),
    estPrimaryTotal: row.est_primary_total !== null && row.est_primary_total !== undefined ? Number(row.est_primary_total) : null,
    estCnyTotal: row.est_cny_total !== null && row.est_cny_total !== undefined ? Number(row.est_cny_total) : null,
    items: Array.isArray(row.items) ? row.items : [],
    status: VALID_STATUSES.has(row.status) ? row.status : 'new',
    linkedPiId: row.linked_pi_id || null,
    piStatus: row.pi?.status || null,
    piVersion: Number(row.pi?.current_version || 0),
    linkedOrderId: row.linked_order_id || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toRow(item) {
  return {
    id: item.id,
    short_code: item.shortCode,
    share_id: item.shareId,
    share_short_code: item.shareShortCode,
    share_title: item.shareTitle,
    customer_id: item.customerId || null,
    customer_label: item.customerLabel,
    customer_contact: item.customerContact,
    wa_code: item.waCode,
    order_mode: item.orderMode,
    destination: item.destination,
    currency_primary: item.currencyPrimary,
    currency_secondary: item.currencySecondary || null,
    total_styles: item.totalStyles,
    total_pcs: item.totalPcs,
    est_primary_total: item.estPrimaryTotal,
    est_cny_total: item.estCnyTotal,
    items: item.items,
    status: item.status,
    linked_pi_id: item.linkedPiId || null,
    linked_order_id: item.linkedOrderId || null,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  };
}

function round2(value) {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

/**
 * Validates and materializes a showroom buyer shortlist strictly against the share's resolved products.
 * Never trusts client-sent prices, titles, or out-of-scope productIds.
 */
export function buildInquirySnapshot(share, input, resolvedProducts, settings, registry, currencyPlan) {
  const rawItems = Array.isArray(input?.items) ? input.items : [];
  if (!rawItems.length) {
    throw Object.assign(new Error('选品清单不能为空。'), { status: 400 });
  }
  if (rawItems.length > 100) {
    throw Object.assign(new Error('单次询盘最多支持 100 条款式明细。'), { status: 400 });
  }

  const productById = new Map((resolvedProducts || []).map(p => [p.id, p]));
  const colorByKey = new Map((settings?.colors || []).map(c => [c.key, c]));
  const categoryByKey = new Map([...(registry?.categories || []), CLEARANCE_CATEGORY].map(c => [c.key, c]));
  const showSecondary = share.showSecondaryCurrency !== false;

  const mergedByKey = new Map();
  for (const raw of rawItems) {
    const productId = typeof raw?.productId === 'string' ? raw.productId.trim() : '';
    const product = productById.get(productId);
    if (!product) continue;

    const qty = Math.round(Number(raw?.qty || 0));
    if (!Number.isFinite(qty) || qty <= 0 || qty > 999999) continue;

    const variants = Array.isArray(product.variants) ? product.variants : [];
    const reqOrderCode = typeof raw?.orderCode === 'string' ? raw.orderCode.trim().toUpperCase() : '';
    const reqSuffix = raw?.suffix !== undefined && raw?.suffix !== null ? Number(raw.suffix) : null;
    const reqIndex = raw?.variantIndex !== undefined && raw?.variantIndex !== null ? Number(raw.variantIndex) : null;

    let matchedIdx = -1;
    if (reqOrderCode) {
      matchedIdx = variants.findIndex(v => String(factoryOrderCode(product, v) || product.sku || '').toUpperCase() === reqOrderCode);
    }
    if (matchedIdx < 0 && Number.isInteger(reqSuffix)) {
      matchedIdx = variants.findIndex(v => Number(v.suffix || 0) === reqSuffix);
    }
    if (matchedIdx < 0 && Number.isInteger(reqIndex) && reqIndex >= 0 && reqIndex < variants.length) {
      matchedIdx = reqIndex;
    }
    if (matchedIdx < 0) matchedIdx = 0;

    const variant = variants[matchedIdx];
    if (!variant) continue;

    const label =
      skuCatalogText(product, factoryNumberingCategory(registry, product.category)) ||
      String(product.sku || '').trim() ||
      `STYLE-${String(product.id).slice(0, 6).toUpperCase()}`;
    const orderCode = factoryOrderCode(product, variant) || label;
    const suffix = Number(variant.suffix || 0);
    const key = `${product.id}:${suffix}:${matchedIdx}`;

    const allowedColorSet = new Set(Array.isArray(product.colors) ? product.colors : []);
    const cleanColorKeys = Array.isArray(raw?.colors)
      ? Array.from(new Set(raw.colors.filter(k => typeof k === 'string' && allowedColorSet.has(k)))).slice(0, 20)
      : [];
    const colorNames = cleanColorKeys.map(k => colorByKey.get(k)?.en || colorByKey.get(k)?.zh || k);

    const priceCny = Number(variant.priceCny);
    const validCny = Number.isFinite(priceCny) && priceCny > 0 ? priceCny : null;
    const primaryStr = validCny !== null && currencyPlan?.primary ? formatCurrencyPrice(validCny, currencyPlan.primary) : '';
    const primaryNum = primaryStr ? Number(String(primaryStr).replace(/,/g, '')) : null;
    const categoryInfo = product.businessLine === 'clearance'
      ? registry?.clearanceCategories?.find(c => c.key === (product.clearanceCategory || 'handbag')) ?? { zh: '女包', en: 'Handbags' }
      : categoryByKey.get(product.category);

    const existing = mergedByKey.get(key);
    if (existing) {
      existing.qty = Math.min(999999, existing.qty + qty);
      if (cleanColorKeys.length) {
        existing.colors = Array.from(new Set([...existing.colors, ...cleanColorKeys]));
        existing.colorNames = existing.colors.map(k => colorByKey.get(k)?.en || colorByKey.get(k)?.zh || k);
      }
      continue;
    }

    mergedByKey.set(key, {
      productId: product.id,
      suffix: suffix === 1 || suffix === 2 ? suffix : 0,
      sku: String(product.sku || label),
      orderCode,
      variantLabel: String(variant.name || '').trim() || (variants.length === 1 ? 'Standard' : `Option ${matchedIdx + 1}`),
      title: String(product.title || '').slice(0, 120),
      category: categoryInfo?.zh || (product.businessLine === 'clearance' ? CLEARANCE_CATEGORY.zh : product.category || ''),
      categoryEn: categoryInfo?.en || (product.businessLine === 'clearance' ? CLEARANCE_CATEGORY.en : product.category || ''),
      businessLine: product.businessLine === 'clearance' ? 'clearance' : 'factory',
      imageUrl: variant.image || product.mainImage || '',
      qty,
      colors: cleanColorKeys,
      colorNames,
      unitPricePrimary: Number.isFinite(primaryNum) && primaryNum > 0 ? primaryNum : null,
      referenceCny: validCny,
    });
  }

  const items = Array.from(mergedByKey.values());
  if (!items.length) {
    throw Object.assign(new Error('选品清单中没有有效款式。'), { status: 400 });
  }

  let totalPcs = 0;
  let estPrimarySum = 0;
  let hasPrimary = false;
  let estCnySum = 0;
  let hasCny = false;
  for (const item of items) {
    totalPcs += item.qty;
    if (item.unitPricePrimary !== null) {
      estPrimarySum += item.unitPricePrimary * item.qty;
      hasPrimary = true;
    }
    if (item.referenceCny !== null) {
      estCnySum += item.referenceCny * item.qty;
      hasCny = true;
    }
  }

  const orderMode = input?.orderMode === 'oem' ? 'oem' : 'ready_stock';
  const destination = String(input?.destination || '').replace(/[\r\n\u0000]/g, ' ').trim().slice(0, 120);
  const buyerName = String(input?.buyerName || '').replace(/[\r\n\u0000]/g, ' ').trim().slice(0, 80);
  const buyerContact = String(input?.buyerContact || '').replace(/[\r\n\u0000]/g, ' ').trim().slice(0, 80);
  const waCode = normalizeWhatsAppCode(input?.waCode) || '';
  const fallbackLabel = share.publishedPresetId ? '' : String(share.customerLabel || '').slice(0, 80);
  const fallbackContact = share.publishedPresetId ? '' : String(share.customerContact || '').slice(0, 80);

  return {
    shareId: share.id,
    shareShortCode: String(share.shortCode || '').slice(0, 32),
    shareTitle: String(share.title || '').slice(0, 120),
    customerId: share.customerId || null,
    customerLabel: buyerName || fallbackLabel,
    customerContact: buyerContact || fallbackContact,
    waCode,
    orderMode,
    destination,
    currencyPrimary: currencyPlan?.primary?.code || 'USD',
    currencySecondary: showSecondary ? (currencyPlan?.secondary?.code || null) : null,
    totalStyles: items.length,
    totalPcs,
    estPrimaryTotal: hasPrimary ? round2(estPrimarySum) : null,
    estCnyTotal: hasCny ? round2(estCnySum) : null,
    items,
  };
}

export async function createCatalogInquiry(share, input, resolvedProducts, settings, registry, currencyPlan) {
  const snapshot = buildInquirySnapshot(share, input, resolvedProducts, settings, registry, currencyPlan);
  const requestedCode = normalizeInquiryShortCode(input?.shortCode);
  const now = new Date().toISOString();

  if (!isSupabaseMode()) {
    return locked(async () => {
      const list = await readLocalJson(INQUIRIES_FILE, []);
      if (requestedCode) {
        const existingIdx = list.findIndex(row => row.shortCode === requestedCode && row.shareId === share.id);
        if (existingIdx >= 0) {
          const updated = { ...list[existingIdx], ...snapshot, updatedAt: now };
          list[existingIdx] = updated;
          await writeLocalJson(INQUIRIES_FILE, list);
          return updated;
        }
      }
      let shortCode = requestedCode && !list.some(row => row.shortCode === requestedCode)
        ? requestedCode
        : createInquiryShortCode(4);
      while (list.some(row => row.shortCode === shortCode)) {
        shortCode = createInquiryShortCode(5);
      }
      const created = {
        id: randomUUID(),
        shortCode,
        ...snapshot,
        status: 'new',
        linkedPiId: null,
        linkedOrderId: null,
        createdAt: now,
        updatedAt: now,
      };
      list.unshift(created);
      await writeLocalJson(INQUIRIES_FILE, list.slice(0, 1000));
      return created;
    });
  }

  try {
    if (requestedCode) {
      const existing = await readTable(
        'catalog_inquiries',
        `select=*&short_code=eq.${encodeURIComponent(requestedCode)}&limit=1`
      );
      if (existing[0]) {
        if (existing[0].share_id === share.id) {
          const patched = await patchRows(
            'catalog_inquiries',
            `id=eq.${encodeURIComponent(existing[0].id)}`,
            {
              wa_code: snapshot.waCode,
              order_mode: snapshot.orderMode,
              destination: snapshot.destination,
              currency_primary: snapshot.currencyPrimary,
              currency_secondary: snapshot.currencySecondary,
              total_styles: snapshot.totalStyles,
              total_pcs: snapshot.totalPcs,
              est_primary_total: snapshot.estPrimaryTotal,
              est_cny_total: snapshot.estCnyTotal,
              items: snapshot.items,
              updated_at: now,
            }
          );
          return fromRow(patched[0] || existing[0]);
        }
      }
    }

    let attemptCode = requestedCode || createInquiryShortCode(4);
    for (let attempt = 0; attempt < 4; attempt++) {
      const record = {
        id: randomUUID(),
        shortCode: attemptCode,
        ...snapshot,
        status: 'new',
        linkedPiId: null,
        linkedOrderId: null,
        createdAt: now,
        updatedAt: now,
      };
      try {
        const rows = await upsertRows('catalog_inquiries', [toRow(record)]);
        return fromRow(rows[0] || toRow(record));
      } catch (err) {
        if (/23505|duplicate key/i.test(String(err?.message || ''))) {
          attemptCode = createInquiryShortCode(attempt >= 1 ? 5 : 4);
          continue;
        }
        throw err;
      }
    }
    throw Object.assign(new Error('询盘编号生成冲突，请重试。'), { status: 500 });
  } catch (err) {
    if (isMissingInquiryTable(err)) {
      return {
        id: null,
        shortCode: requestedCode || createInquiryShortCode(4),
        ...snapshot,
        persisted: false,
      };
    }
    throw err;
  }
}

// Load only the status and version in the same request, never the PI contents.
async function readInquiryList(parts) {
  const query = parts.join('&');
  try {
    return await readTable('catalog_inquiries', 'select=*,pi:trade_documents!linked_pi_id(status,current_version)&' + query);
  } catch (err) {
    if (!/PGRST20[01]|PGRST204|42703|relationship/i.test(String(err?.message))) throw err;
    return readTable('catalog_inquiries', 'select=*&' + query);
  }
}

export async function listCatalogInquiries(options = {}) {
  const limit = Math.min(200, Math.max(1, Number(options.limit) || 80));
  const statusFilter = options.status && VALID_STATUSES.has(options.status) ? options.status : '';
  const search = String(options.search || '').trim().toLowerCase();

  let list = [];
  if (!isSupabaseMode()) {
    list = await readLocalJson(INQUIRIES_FILE, []);
    list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  } else {
    try {
      const exactCode = normalizeInquiryShortCode(search);
      if (exactCode) {
        const parts = [`short_code=eq.${encodeURIComponent(exactCode)}`, 'limit=1'];
        if (statusFilter) parts.push(`status=eq.${encodeURIComponent(statusFilter)}`);
        const rows = await readInquiryList(parts);
        return rows.map(fromRow);
      }
      const fetchLimit = search ? Math.max(limit, 300) : limit;
      const parts = ['order=created_at.desc,id.desc', `limit=${fetchLimit}`];
      if (statusFilter) parts.push(`status=eq.${encodeURIComponent(statusFilter)}`);
      const rows = await readInquiryList(parts);
      list = rows.map(fromRow);
    } catch (err) {
      if (isMissingInquiryTable(err)) return [];
      throw err;
    }
  }

  return list
    .filter(item => {
      if (statusFilter && item.status !== statusFilter) return false;
      if (!search) return true;
      const haystack = [
        item.shortCode,
        item.shareShortCode,
        item.shareTitle,
        item.customerLabel,
        item.customerContact,
        item.destination,
        item.waCode,
        ...(item.items || []).flatMap(it => [it.orderCode, it.sku, it.title]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(search.replace(/^#/, ''));
    })
    .slice(0, limit);
}

export async function getCatalogInquiryById(idOrCode) {
  const raw = String(idOrCode || '').trim();
  if (!raw) return null;
  const isUuid = UUID_RE.test(raw);
  const code = normalizeInquiryShortCode(raw);
  if (!isUuid && !code) return null;

  if (!isSupabaseMode()) {
    const list = await readLocalJson(INQUIRIES_FILE, []);
    return list.find(item => (isUuid ? item.id === raw : item.shortCode === code)) || null;
  }

  try {
    const filter = isUuid
      ? `id=eq.${encodeURIComponent(raw)}`
      : `short_code=eq.${encodeURIComponent(code)}`;
    const rows = await readTable('catalog_inquiries', `select=*&${filter}&limit=1`);
    return rows[0] ? fromRow(rows[0]) : null;
  } catch (err) {
    if (isMissingInquiryTable(err)) return null;
    throw err;
  }
}

export async function updateCatalogInquiry(id, patch = {}) {
  if (!UUID_RE.test(String(id || ''))) {
    throw Object.assign(new Error('询盘标识无效。'), { status: 400 });
  }
  const now = new Date().toISOString();
  const nextStatus = patch.status !== undefined ? String(patch.status) : undefined;
  if (nextStatus !== undefined && !VALID_STATUSES.has(nextStatus)) {
    throw Object.assign(new Error('询盘状态无效。'), { status: 400 });
  }
  const linkedPiId = patch.linkedPiId !== undefined ? (patch.linkedPiId && UUID_RE.test(patch.linkedPiId) ? patch.linkedPiId : null) : undefined;
  const linkedOrderId = patch.linkedOrderId !== undefined ? (patch.linkedOrderId && UUID_RE.test(patch.linkedOrderId) ? patch.linkedOrderId : null) : undefined;
  const customerId = patch.customerId !== undefined ? (patch.customerId && UUID_RE.test(patch.customerId) ? patch.customerId : null) : undefined;
  const customerLabel = patch.customerLabel !== undefined ? String(patch.customerLabel || '').trim().slice(0, 80) : undefined;
  const customerContact = patch.customerContact !== undefined ? String(patch.customerContact || '').trim().slice(0, 80) : undefined;

  if (!isSupabaseMode()) {
    return locked(async () => {
      const list = await readLocalJson(INQUIRIES_FILE, []);
      const idx = list.findIndex(item => item.id === id);
      if (idx < 0) throw Object.assign(new Error('询盘记录不存在。'), { status: 404 });
      const updated = {
        ...list[idx],
        ...(nextStatus !== undefined ? { status: nextStatus } : {}),
        ...(linkedPiId !== undefined ? { linkedPiId } : {}),
        ...(linkedOrderId !== undefined ? { linkedOrderId } : {}),
        ...(customerId !== undefined ? { customerId } : {}),
        ...(customerLabel !== undefined ? { customerLabel } : {}),
        ...(customerContact !== undefined ? { customerContact } : {}),
        updatedAt: now,
      };
      list[idx] = updated;
      await writeLocalJson(INQUIRIES_FILE, list);
      return updated;
    });
  }

  const dbPatch = {
    updated_at: now,
    ...(nextStatus !== undefined ? { status: nextStatus } : {}),
    ...(linkedPiId !== undefined ? { linked_pi_id: linkedPiId } : {}),
    ...(linkedOrderId !== undefined ? { linked_order_id: linkedOrderId } : {}),
    ...(customerId !== undefined ? { customer_id: customerId } : {}),
    ...(customerLabel !== undefined ? { customer_label: customerLabel } : {}),
    ...(customerContact !== undefined ? { customer_contact: customerContact } : {}),
  };
  try {
    const rows = await patchRows('catalog_inquiries', `id=eq.${encodeURIComponent(id)}`, dbPatch);
    if (!rows[0]) throw Object.assign(new Error('询盘记录不存在。'), { status: 404 });
    return fromRow(rows[0]);
  } catch (err) {
    if (isMissingInquiryTable(err)) return null;
    throw err;
  }
}

export async function deleteCatalogInquiry(id) {
  if (!UUID_RE.test(String(id || ''))) {
    throw Object.assign(new Error('询盘标识无效。'), { status: 400 });
  }
  if (!isSupabaseMode()) {
    return locked(async () => {
      const list = await readLocalJson(INQUIRIES_FILE, []);
      const next = list.filter(item => item.id !== id);
      if (next.length === list.length) throw Object.assign(new Error('询盘记录不存在。'), { status: 404 });
      await writeLocalJson(INQUIRIES_FILE, next);
      return { id, deleted: true };
    });
  }
  const rows = await deleteRows('catalog_inquiries', `id=eq.${encodeURIComponent(id)}`);
  if (!rows.length) throw Object.assign(new Error('询盘记录不存在。'), { status: 404 });
  return { id, deleted: true };
}

/**
 * Summarizes showroom buyer demand (inquiry shortlist appearances, total requested pcs,
 * and product detail clicks) by productId for high-inquiry / low-conversion SKU analytics.
 */
export async function readShowroomSkuDemand() {
  const byProductId = new Map();
  let totalInquiries = 0;
  let totalProductClicks = 0;

  const touch = (productId) => {
    let bucket = byProductId.get(productId);
    if (!bucket) {
      bucket = { productId, inquiryCount: 0, inquiryPcs: 0, productClicks: 0, lastInquiryAt: '' };
      byProductId.set(productId, bucket);
    }
    return bucket;
  };

  if (!isSupabaseMode()) {
    const [inquiries, events] = await Promise.all([
      readLocalJson(INQUIRIES_FILE, []),
      readLocalJson('catalog-share-views.json', []),
    ]);
    for (const inq of inquiries) {
      if (inq.status === 'archived') continue;
      totalInquiries += 1;
      const seenInInquiry = new Set();
      for (const item of inq.items || []) {
        if (!item?.productId) continue;
        const b = touch(item.productId);
        if (!seenInInquiry.has(item.productId)) {
          b.inquiryCount += 1;
          seenInInquiry.add(item.productId);
        }
        b.inquiryPcs += Number(item.qty || 0);
        if (String(inq.createdAt || '') > b.lastInquiryAt) b.lastInquiryAt = String(inq.createdAt || '');
      }
    }
    for (const ev of events) {
      if ((ev.eventType || ev.event_type) === 'product_click' && (ev.productId || ev.product_id)) {
        totalProductClicks += 1;
        touch(ev.productId || ev.product_id).productClicks += 1;
      }
    }
    return { totalInquiries, totalProductClicks, items: Array.from(byProductId.values()) };
  }

  try {
    const rpcRes = await supabaseFetch('/rest/v1/rpc/get_showroom_sku_demand', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: '{}',
    });
    const data = await rpcRes.json();
    if (data && typeof data === 'object' && Array.isArray(data.items)) {
      return {
        totalInquiries: Number(data.totalInquiries || 0),
        totalProductClicks: Number(data.totalProductClicks || 0),
        items: data.items.map(it => ({
          productId: String(it.productId || ''),
          inquiryCount: Number(it.inquiryCount || 0),
          inquiryPcs: Number(it.inquiryPcs || 0),
          productClicks: Number(it.productClicks || 0),
          lastInquiryAt: String(it.lastInquiryAt || ''),
        })).filter(it => it.productId),
      };
    }
  } catch (err) {
    const msg = String(err?.message || '');
    const missingRpc = /get_showroom_sku_demand|PGRST202|42883|404/i.test(msg);
    if (!missingRpc && !isMissingInquiryTable(err)) throw err;
  }

  const [inquiriesResult, viewsResult] = await Promise.all([
    readTable('catalog_inquiries', 'select=items,status,created_at&status=neq.archived&order=created_at.desc&limit=500').catch(err => {
      if (isMissingInquiryTable(err)) return [];
      throw err;
    }),
    readTable('catalog_share_views', 'select=product_id&event_type=eq.product_click&product_id=not.is.null&order=created_at.desc&limit=5000').catch(() => []),
  ]);

  for (const inq of inquiriesResult) {
    totalInquiries += 1;
    const seenInInquiry = new Set();
    for (const item of Array.isArray(inq.items) ? inq.items : []) {
      if (!item?.productId) continue;
      const b = touch(item.productId);
      if (!seenInInquiry.has(item.productId)) {
        b.inquiryCount += 1;
        seenInInquiry.add(item.productId);
      }
      b.inquiryPcs += Number(item.qty || 0);
      if (String(inq.created_at || '') > b.lastInquiryAt) b.lastInquiryAt = String(inq.created_at || '');
    }
  }
  for (const ev of viewsResult) {
    if (ev.product_id) {
      totalProductClicks += 1;
      touch(ev.product_id).productClicks += 1;
    }
  }

  return { totalInquiries, totalProductClicks, items: Array.from(byProductId.values()) };
}
