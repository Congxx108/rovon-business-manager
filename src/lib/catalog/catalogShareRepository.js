import { randomUUID } from 'node:crypto';
import { isSupabaseMode } from '@/lib/catalog/dataSource';
import { readTable, upsertRows, patchRows, deleteRows, supabaseFetch } from '@/lib/catalog/supabaseRest';
import { readLocalJson, writeLocalJson } from '@/lib/catalog/localStore';
import { normalizeFactoryFilters, defaultFactoryFilters, isV2Filters } from '@/lib/catalog/factoryCatalog';
import { normalizeProductIds } from '@/lib/catalog/factorySelection';
import { DEFAULT_CURRENCY_SELECTION } from '@/lib/catalog/factoryCurrencies';
import { factoryWriteLock as locked } from '@/lib/catalog/factoryWriteLock';
import {
  createShareToken,
  createShortCode,
  hashSharePassword,
  normalizeWatermarkText,
  shareBlockReason,
} from '@/lib/catalog/shareSecurity';

const SHARES_FILE = 'catalog-shares.json';
const VIEWS_FILE = 'catalog-share-views.json';

function fromShareRow(row) {
  return {
    id: row.id,
    token: row.token,
    shortCode: row.short_code,
    title: row.title,
    customerLabel: row.customer_label,
    customerContact: row.customer_contact || '',
    customerId: row.customer_id || null,
    quoteSnapshot: row.quote_snapshot || null,
    note: row.note || '',
    presetId: row.preset_id || null,
    publishedPresetId: row.published_preset_id || null,
    publishedPresetUpdatedAt: row.published_preset_updated_at || null,
    source: row.source === 'selected' ? 'selected' : 'filters',
    filters: row.filters,
    productIds: Array.isArray(row.product_ids) ? row.product_ids : [],
    currencies: row.currencies && typeof row.currencies === 'object' ? row.currencies : { ...DEFAULT_CURRENCY_SELECTION },
    showSecondaryCurrency: row.show_secondary_currency !== false,
    allowPdfDownload: row.allow_pdf_download === true,
    watermarkEnabled: row.watermark_enabled !== false,
    watermarkText: row.watermark_text || '',
    passwordHash: row.password_hash || '',
    expiresAt: row.expires_at || null,
    maxViews: Number(row.max_views || 0),
    viewCount: Number(row.view_count || 0),
    lastViewedAt: row.last_viewed_at || null,
    revokedAt: row.revoked_at || null,
    createdBy: row.created_by || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toShareRow(share) {
  return {
    id: share.id,
    token: share.token,
    short_code: share.shortCode,
    title: share.title,
    customer_label: share.customerLabel,
    customer_contact: share.customerContact,
    ...(share.customerId ? { customer_id: share.customerId } : {}),
    ...(share.quoteSnapshot ? { quote_snapshot: share.quoteSnapshot } : {}),
    note: share.note,
    preset_id: share.presetId || null,
    source: share.source,
    filters: share.filters,
    product_ids: share.productIds,
    currencies: share.currencies,
    show_secondary_currency: share.showSecondaryCurrency,
    allow_pdf_download: share.allowPdfDownload,
    watermark_enabled: share.watermarkEnabled,
    watermark_text: share.watermarkText,
    password_hash: share.passwordHash,
    expires_at: share.expiresAt || null,
    max_views: share.maxViews,
    view_count: share.viewCount,
    last_viewed_at: share.lastViewedAt || null,
    revoked_at: share.revokedAt || null,
    created_by: share.createdBy || null,
    created_at: share.createdAt,
    updated_at: share.updatedAt,
  };
}

export function sanitizeAdminShare(share, stats = null) {
  const { passwordHash, quoteSnapshot, ...rest } = share;
  const blockReason = shareBlockReason(share);
  return {
    ...rest,
    hasPassword: Boolean(passwordHash),
    quoteLocked: Boolean(quoteSnapshot),
    status: blockReason || 'active',
    stats: stats || {
      productClicks: 0,
      whatsappInquiries: 0,
      pdfDownloads: 0,
      topClickedSkus: [],
    },
  };
}

function normalizeCurrencies(raw, settings) {
  const base = raw && typeof raw === 'object' ? raw : DEFAULT_CURRENCY_SELECTION;
  const primary = String(base.primary || DEFAULT_CURRENCY_SELECTION.primary).trim().toUpperCase();
  const secondary = String(base.secondary || DEFAULT_CURRENCY_SELECTION.secondary).trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(primary) || !/^[A-Z]{3}$/.test(secondary)) {
    throw Object.assign(new Error('分享币种代码无效。'), { status: 400 });
  }
  if (primary === secondary) {
    throw Object.assign(new Error('主币种与副币种不能相同。'), { status: 400 });
  }
  if (settings?.currencies?.length) {
    const valid = new Set(settings.currencies.map(c => c.code));
    if (!valid.has(primary) || !valid.has(secondary)) {
      throw Object.assign(new Error('所选币种未在工厂币种配置中启用。'), { status: 400 });
    }
  }
  return { primary, secondary };
}

function parseExpiresAt(input) {
  if (input.expiresAt) {
    const date = new Date(input.expiresAt);
    if (!Number.isFinite(date.getTime())) {
      throw Object.assign(new Error('过期时间格式无效。'), { status: 400 });
    }
    return date.toISOString();
  }
  if (input.expiresInDays === undefined || input.expiresInDays === null || input.expiresInDays === '' || Number(input.expiresInDays) === 0) {
    return null;
  }
  const days = Number(input.expiresInDays);
  if (!Number.isFinite(days) || days < 1 || days > 3650) {
    throw Object.assign(new Error('有效天数需在 1–3650 天之间，或留空表示长期有效。'), { status: 400 });
  }
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

export function validateShareInput(input, settings) {
  if (!input || typeof input !== 'object') {
    throw Object.assign(new Error('分享参数无效。'), { status: 400 });
  }
  const customerLabel = String(input.customerLabel ?? '').replace(/\s+/g, ' ').trim();
  if (!customerLabel || customerLabel.length > 80) {
    throw Object.assign(new Error('请输入 1–80 字的客户标识（用于水印与台账识别）。'), { status: 400 });
  }
  const title = String(input.title ?? '').replace(/\s+/g, ' ').trim() || 'ROVON Wholesale Bag Catalog';
  if (title.length > 120) {
    throw Object.assign(new Error('分享标题不能超过 120 字。'), { status: 400 });
  }
  const customerContact = String(input.customerContact ?? '').trim().slice(0, 80);
  const note = String(input.note ?? '').trim().slice(0, 300);
  const source = input.source === 'selected' ? 'selected' : 'filters';
  let filters = defaultFactoryFilters(settings);
  let productIds = [];
  if (source === 'filters') {
    filters = normalizeFactoryFilters(input.filters || {}, settings, { tolerant: isV2Filters(input.filters) });
  } else {
    productIds = normalizeProductIds(input.productIds);
    if (!productIds.length) {
      throw Object.assign(new Error('自选分享至少需要包含 1 款产品。'), { status: 422 });
    }
    if (isV2Filters(input.filters)) {
      filters = normalizeFactoryFilters({ ...input.filters, rules: [] }, settings, { tolerant: true });
    }
  }
  const currencies = normalizeCurrencies(input.currencies, settings);
  const showSecondaryCurrency = input.showSecondaryCurrency !== false;
  const allowPdfDownload = input.allowPdfDownload === true;
  const watermarkEnabled = input.watermarkEnabled !== false;
  const watermarkText = normalizeWatermarkText(input.watermarkText);
  const passwordHash = input.password ? hashSharePassword(input.password) : '';
  const expiresAt = parseExpiresAt(input);
  const rawMax = input.maxViews === '' || input.maxViews === null || input.maxViews === undefined ? 0 : Number(input.maxViews);
  if (!Number.isInteger(rawMax) || rawMax < 0 || rawMax > 1000000) {
    throw Object.assign(new Error('最大查看次数需为 0（不限）或正整数。'), { status: 400 });
  }
  const presetId = typeof input.presetId === 'string' && input.presetId.trim() ? input.presetId.trim() : null;
  const customerId = input.customerId || null;
  if (customerId && (typeof customerId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(customerId))) {
    throw Object.assign(new Error('关联客户档案无效。'), { status: 400 });
  }
  return {
    title,
    customerLabel,
    customerContact,
    customerId,
    note,
    presetId,
    source,
    filters,
    productIds,
    currencies,
    showSecondaryCurrency,
    allowPdfDownload,
    watermarkEnabled,
    watermarkText,
    passwordHash,
    expiresAt,
    maxViews: rawMax,
  };
}

function summarizeEventsByShare(events) {
  const byShare = new Map();
  for (const ev of events) {
    const sid = ev.shareId || ev.share_id;
    if (!sid) continue;
    let bucket = byShare.get(sid);
    if (!bucket) {
      bucket = { productClicks: 0, whatsappInquiries: 0, pdfDownloads: 0, skuCounts: new Map() };
      byShare.set(sid, bucket);
    }
    const type = ev.eventType || ev.event_type;
    if (type === 'product_click') {
      bucket.productClicks++;
      const sku = ev.productSku || ev.product_sku;
      if (sku) bucket.skuCounts.set(sku, (bucket.skuCounts.get(sku) || 0) + 1);
    } else if (type === 'whatsapp_inquiry') {
      bucket.whatsappInquiries++;
    } else if (type === 'pdf_download') {
      bucket.pdfDownloads++;
    }
  }
  const out = new Map();
  for (const [sid, bucket] of byShare.entries()) {
    const topClickedSkus = [...bucket.skuCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5)
      .map(([sku, count]) => ({ sku, count }));
    out.set(sid, {
      productClicks: bucket.productClicks,
      whatsappInquiries: bucket.whatsappInquiries,
      pdfDownloads: bucket.pdfDownloads,
      topClickedSkus,
    });
  }
  return out;
}

function missingPublicationColumn(error) {
  return /42703|PGRST204/.test(error.message) && /published_preset_id/.test(error.message);
}

async function readCustomerShareRows() {
  const query = 'select=*&order=created_at.desc,id.desc&limit=200';
  try {
    return await readTable('catalog_share_links', `${query}&published_preset_id=is.null`);
  } catch (error) {
    if (!missingPublicationColumn(error)) throw error;
    return readTable('catalog_share_links', query);
  }
}

export async function listCatalogShares() {
  if (!isSupabaseMode()) {
    const [shares, events] = await Promise.all([
      readLocalJson(SHARES_FILE, []),
      readLocalJson(VIEWS_FILE, []),
    ]);
    const statsMap = summarizeEventsByShare(events);
    return shares.filter(share => !share.publishedPresetId)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .map(share => sanitizeAdminShare(share, statsMap.get(share.id)));
  }
  try {
    const [shareRows, eventRows] = await Promise.all([
      readCustomerShareRows(),
      readTable('catalog_share_views', 'select=share_id,event_type,product_sku&order=created_at.desc&limit=2000'),
    ]);
    const statsMap = summarizeEventsByShare(eventRows);
    return shareRows.map(fromShareRow).map(share => sanitizeAdminShare(share, statsMap.get(share.id)));
  } catch (e) {
    if (/catalog_share_/i.test(String(e?.message || '')) && /does not exist|schema cache|Could not find|404|PGRST205/i.test(String(e?.message || ''))) {
      return [];
    }
    throw e;
  }
}

export function customerShareSummaries(rows, events) {
  const stats = summarizeEventsByShare(events);
  return rows.map(fromShareRow).map(share => sanitizeAdminShare(share, stats.get(share.id)));
}

export async function listCatalogSharesForCustomer(customerId, contactKey = '') {
  if (!isSupabaseMode()) {
    const shares = await listCatalogShares();
    return shares.filter(share =>
      share.customerId ? share.customerId === customerId
        : Boolean(contactKey && share.customerContact && String(share.customerContact).trim())
    );
  }
  try {
    const baseQuery = 'select=*&order=created_at.desc,id.desc&limit=100';
    const filter = contactKey
      ? `or=(customer_id.eq.${encodeURIComponent(customerId)},customer_id.is.null)`
      : `customer_id=eq.${encodeURIComponent(customerId)}`;
    let shareRows;
    try {
      shareRows = await readTable('catalog_share_links', `${baseQuery}&published_preset_id=is.null&${filter}`);
    } catch (error) {
      if (!missingPublicationColumn(error)) throw error;
      shareRows = await readTable('catalog_share_links', `${baseQuery}&${filter}`);
    }
    const shares = shareRows.map(fromShareRow);
    if (!shares.length) return [];
    const ids = shares.map(s => s.id).join(',');
    const eventRows = await readTable(
      'catalog_share_views',
      `select=share_id,event_type,product_sku&share_id=in.(${ids})&order=created_at.desc&limit=1000`
    );
    const statsMap = summarizeEventsByShare(eventRows);
    return shares.map(share => sanitizeAdminShare(share, statsMap.get(share.id)));
  } catch (e) {
    if (/catalog_share_/i.test(String(e?.message || '')) && /does not exist|schema cache|Could not find|404|PGRST205/i.test(String(e?.message || ''))) {
      return [];
    }
    throw e;
  }
}

export async function getCatalogShareById(id) {
  if (!id || typeof id !== 'string') return null;
  if (!isSupabaseMode()) {
    const shares = await readLocalJson(SHARES_FILE, []);
    return shares.find(item => item.id === id) || null;
  }
  const rows = await readTable('catalog_share_links', `select=*&id=eq.${encodeURIComponent(id)}&limit=1`);
  return rows[0] ? fromShareRow(rows[0]) : null;
}

export async function getCatalogShareByToken(token) {
  if (!token || typeof token !== 'string' || token.length < 32 || token.length > 128) return null;
  if (!isSupabaseMode()) {
    const shares = await readLocalJson(SHARES_FILE, []);
    return shares.find(item => item.token === token) || null;
  }
  const rows = await readTable('catalog_share_links', `select=*&token=eq.${encodeURIComponent(token)}&limit=1`);
  return rows[0] ? fromShareRow(rows[0]) : null;
}

export async function listPresetPublications() {
  if (!isSupabaseMode()) {
    const shares = await readLocalJson(SHARES_FILE, []);
    return shares.filter(share => share.publishedPresetId).map(share => sanitizeAdminShare(share));
  }
  try {
    const publications = [];
    for (let offset = 0; ; offset += 200) {
      const rows = await readTable('catalog_share_links', `select=*&published_preset_id=not.is.null&order=published_preset_id.asc&limit=200&offset=${offset}`);
      publications.push(...rows.map(row => sanitizeAdminShare(fromShareRow(row))));
      if (rows.length < 200) return publications;
    }
  } catch (error) {
    if (missingPublicationColumn(error)
        || (/42P01|PGRST205/.test(error.message) && /catalog_share_links/.test(error.message))) return [];
    throw error;
  }
}

export async function publishPresetCatalog(preset, title, settings, userId, readPreset) {
  const token = createShareToken();
  const shortCode = createShortCode(6);
  if (isSupabaseMode()) {
    try {
      const response = await supabaseFetch('/rest/v1/rpc/publish_catalog_preset_link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          p_preset_id: preset.id,
          p_expected_updated_at: preset.updatedAt,
          p_title: title,
          p_token: token,
          p_short_code: shortCode,
          p_created_by: userId,
        }),
      });
      const result = await response.json();
      const row = Array.isArray(result) ? result[0] : result;
      return sanitizeAdminShare(fromShareRow(row));
    } catch (error) {
      if (/"code"\s*:\s*"(?:PT409|40001)"/.test(error.message)) {
        throw Object.assign(new Error('预设已更新或删除，请重新预览。'), { status: 409 });
      }
      if (/PGRST202/.test(error.message)) throw Object.assign(new Error('长期手册发布功能尚未启用，请同步数据库迁移。'), { status: 503 });
      throw error;
    }
  }
  const fields = validateShareInput({
    ...preset, title, customerLabel: 'ROVON', presetId: preset.id,
    watermarkText: 'ROVON Factory Showroom',
  }, settings);
  return locked(async () => {
    if ((await readPreset(preset.id))?.updatedAt !== preset.updatedAt) {
      throw Object.assign(new Error('预设已更新或删除，请重新预览。'), { status: 409 });
    }
    const now = new Date().toISOString();
    const shares = await readLocalJson(SHARES_FILE, []);
    const index = shares.findIndex(share => share.publishedPresetId === preset.id);
    const previous = shares[index] || {
      id: randomUUID(), token, shortCode, viewCount: 0, createdBy: userId, createdAt: now,
    };
    const share = {
      ...previous, ...fields, publishedPresetId: preset.id,
      publishedPresetUpdatedAt: preset.updatedAt, updatedAt: now,
    };
    if (index < 0) shares.unshift(share);
    else shares[index] = share;
    await writeLocalJson(SHARES_FILE, shares);
    return sanitizeAdminShare(share);
  });
}

export async function setPresetPublicationPaused(presetId, paused) {
  const revokedAt = paused ? new Date().toISOString() : null;
  if (!isSupabaseMode()) {
    return locked(async () => {
      const shares = await readLocalJson(SHARES_FILE, []);
      const index = shares.findIndex(share => share.publishedPresetId === presetId);
      if (index < 0) throw Object.assign(new Error('此预设尚未发布。'), { status: 404 });
      shares[index] = { ...shares[index], revokedAt };
      await writeLocalJson(SHARES_FILE, shares);
      return sanitizeAdminShare(shares[index]);
    });
  }
  const rows = await patchRows('catalog_share_links', `published_preset_id=eq.${encodeURIComponent(presetId)}`, { revoked_at: revokedAt });
  if (!rows.length) throw Object.assign(new Error('此预设尚未发布。'), { status: 404 });
  return sanitizeAdminShare(fromShareRow(rows[0]));
}

export async function createCatalogShare(input, settings, userId = null, quoteSnapshot = null) {
  const fields = validateShareInput(input, settings);
  const now = new Date().toISOString();
  if (quoteSnapshot && !fields.expiresAt) throw Object.assign(new Error('锁定报价需设置链接有效期。'), { status: 400 });
  const share = {
    id: randomUUID(),
    token: createShareToken(),
    quoteSnapshot,
    shortCode: createShortCode(6),
    ...fields,
    viewCount: 0,
    lastViewedAt: null,
    revokedAt: null,
    createdBy: userId || null,
    createdAt: now,
    updatedAt: now,
  };
  if (!isSupabaseMode()) {
    await locked(async () => {
      const shares = await readLocalJson(SHARES_FILE, []);
      shares.unshift(share);
      await writeLocalJson(SHARES_FILE, shares);
    });
    return sanitizeAdminShare(share);
  }
  const rows = await upsertRows('catalog_share_links', [toShareRow(share)]);
  return sanitizeAdminShare(fromShareRow(rows[0]));
}

export async function updateCatalogShare(id, patch) {
  const existing = await getCatalogShareById(id);
  if (!existing) throw Object.assign(new Error('分享链接不存在。'), { status: 404 });
  if (existing.publishedPresetId) throw Object.assign(new Error('请在常用手册预设中管理这条链接。'), { status: 409 });
  const now = new Date().toISOString();
  const next = { ...existing, updatedAt: now };
  if (patch.action === 'revoke') {
    next.revokedAt = now;
  } else if (patch.action === 'restore') {
    next.revokedAt = null;
  } else {
    if (patch.allowPdfDownload !== undefined) next.allowPdfDownload = patch.allowPdfDownload === true;
    if (patch.showSecondaryCurrency !== undefined) next.showSecondaryCurrency = patch.showSecondaryCurrency !== false;
    if (patch.watermarkEnabled !== undefined) next.watermarkEnabled = patch.watermarkEnabled !== false;
    if (patch.watermarkText !== undefined) next.watermarkText = normalizeWatermarkText(patch.watermarkText);
    if (patch.note !== undefined) next.note = String(patch.note || '').trim().slice(0, 300);
    if (patch.clearPassword === true) next.passwordHash = '';
    else if (typeof patch.password === 'string' && patch.password.trim()) next.passwordHash = hashSharePassword(patch.password);
    if (patch.expiresInDays !== undefined || patch.expiresAt !== undefined) next.expiresAt = parseExpiresAt(patch);
    if (patch.maxViews !== undefined) {
      const rawMax = patch.maxViews === '' || patch.maxViews === null ? 0 : Number(patch.maxViews);
      if (!Number.isInteger(rawMax) || rawMax < 0 || rawMax > 1000000) {
        throw Object.assign(new Error('最大查看次数无效。'), { status: 400 });
      }
      next.maxViews = rawMax;
    }
  }
  if (!isSupabaseMode()) {
    await locked(async () => {
      const shares = await readLocalJson(SHARES_FILE, []);
      const idx = shares.findIndex(item => item.id === id);
      if (idx < 0) throw Object.assign(new Error('分享链接不存在。'), { status: 404 });
      shares[idx] = next;
      await writeLocalJson(SHARES_FILE, shares);
    });
    return sanitizeAdminShare(next);
  }
  const rows = await patchRows('catalog_share_links', `id=eq.${encodeURIComponent(id)}`, {
    allow_pdf_download: next.allowPdfDownload,
    show_secondary_currency: next.showSecondaryCurrency,
    watermark_enabled: next.watermarkEnabled,
    watermark_text: next.watermarkText,
    note: next.note,
    password_hash: next.passwordHash,
    expires_at: next.expiresAt,
    max_views: next.maxViews,
    revoked_at: next.revokedAt,
    updated_at: next.updatedAt,
  });
  if (!rows[0]) throw Object.assign(new Error('分享链接不存在。'), { status: 404 });
  return sanitizeAdminShare(fromShareRow(rows[0]));
}

export async function deleteCatalogShare(id) {
  if (!id || typeof id !== 'string') throw Object.assign(new Error('分享链接不存在。'), { status: 404 });
  if ((await getCatalogShareById(id))?.publishedPresetId) {
    throw Object.assign(new Error('长期手册可在常用手册预设中暂停。'), { status: 409 });
  }
  if (!isSupabaseMode()) {
    return locked(async () => {
      const [shares, events] = await Promise.all([
        readLocalJson(SHARES_FILE, []),
        readLocalJson(VIEWS_FILE, []),
      ]);
      const nextShares = shares.filter(item => item.id !== id);
      if (nextShares.length === shares.length) throw Object.assign(new Error('分享链接不存在。'), { status: 404 });
      await writeLocalJson(SHARES_FILE, nextShares);
      await writeLocalJson(VIEWS_FILE, events.filter(ev => ev.shareId !== id));
      return { id, deleted: true };
    });
  }
  const rows = await deleteRows('catalog_share_links', `id=eq.${encodeURIComponent(id)}`);
  if (!rows.length) throw Object.assign(new Error('分享链接不存在。'), { status: 404 });
  return { id, deleted: true };
}

export async function recordShareEvent(share, { eventType, productId = null, productSku = null, meta = {} }) {
  if (!['view', 'product_click', 'whatsapp_inquiry', 'pdf_download'].includes(eventType)) {
    throw Object.assign(new Error('事件类型无效。'), { status: 400 });
  }
  const now = new Date().toISOString();
  const event = {
    id: randomUUID(),
    shareId: share.id,
    eventType,
    productId: productId ? String(productId).slice(0, 128) : null,
    productSku: productSku ? String(productSku).slice(0, 64) : null,
    meta: meta && typeof meta === 'object' ? meta : {},
    createdAt: now,
  };
  if (!isSupabaseMode()) {
    return locked(async () => {
      if (eventType === 'view') {
        const shares = await readLocalJson(SHARES_FILE, []);
        const current = shares.find(item => item.id === share.id);
        if (shareBlockReason(current) || current.passwordHash !== share.passwordHash) return null;
        current.viewCount = Number(current.viewCount || 0) + 1;
        current.lastViewedAt = now;
        await writeLocalJson(SHARES_FILE, shares);
      }
      const events = await readLocalJson(VIEWS_FILE, []);
      events.unshift(event);
      await writeLocalJson(VIEWS_FILE, events.slice(0, 5000));
      return event;
    });
  }
  if (eventType === 'view') {
    const response = await supabaseFetch('/rest/v1/rpc/record_catalog_view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_share_id: share.id, p_event_id: event.id, p_meta: event.meta, p_password_hash: share.passwordHash || '' }),
    });
    return (await response.json()) === true ? event : null;
  }
  await supabaseFetch('/rest/v1/catalog_share_views', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({
      id: event.id,
      share_id: event.shareId,
      event_type: event.eventType,
      product_id: event.productId,
      product_sku: event.productSku,
      meta: event.meta,
      created_at: event.createdAt,
    }),
  });
  return event;
}
