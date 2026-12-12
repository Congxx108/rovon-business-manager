import { randomUUID } from 'node:crypto';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { catalogLocalRoot, isSupabaseMode } from '@/lib/catalog/dataSource';
import { readTable, upsertRows, patchRows, deleteRows } from '@/lib/catalog/supabaseRest';
import { normalizeFactoryFilters, defaultFactoryFilters } from '@/lib/catalog/factoryCatalog';
import { normalizeProductIds } from '@/lib/catalog/factorySelection';
import { DEFAULT_CURRENCY_SELECTION } from '@/lib/catalog/factoryCurrencies';
import { taxonomyOf } from '@/lib/catalog/factoryTaxonomy';
import { factoryWriteLock as locked } from '@/lib/catalog/factoryWriteLock';
import { listPresetPublications } from '@/lib/catalog/catalogShareRepository';

const LOCAL_FILE = 'catalog-presets.json';

async function readLocalPresets() {
  try {
    const list = JSON.parse(await readFile(path.join(catalogLocalRoot(), LOCAL_FILE), 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

async function writeLocalPresets(list) {
  const dir = catalogLocalRoot();
  await mkdir(dir, { recursive: true });
  const target = path.join(dir, LOCAL_FILE);
  const tmp = `${target}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(list, null, 2) + '\n', 'utf8');
  await rename(tmp, target);
}

function fromRow(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    source: row.source === 'selected' ? 'selected' : 'filters',
    filters: row.filters || {},
    productIds: Array.isArray(row.product_ids) ? row.product_ids : [],
    currencies: row.currencies && typeof row.currencies === 'object' ? row.currencies : { ...DEFAULT_CURRENCY_SELECTION },
    exportMode: row.export_mode === 'combined' ? 'combined' : 'separate',
    templateCategory: row.template_category || '',
    createdBy: row.created_by || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toRow(preset) {
  return {
    id: preset.id,
    name: preset.name,
    description: preset.description,
    source: preset.source,
    filters: preset.filters,
    product_ids: preset.productIds,
    currencies: preset.currencies,
    export_mode: preset.exportMode,
    template_category: preset.templateCategory || null,
    created_by: preset.createdBy || null,
    created_at: preset.createdAt,
    updated_at: preset.updatedAt,
  };
}

function normalizeCurrenciesInput(raw, settings) {
  const base = raw && typeof raw === 'object' ? raw : DEFAULT_CURRENCY_SELECTION;
  const primary = String(base.primary || DEFAULT_CURRENCY_SELECTION.primary).trim().toUpperCase();
  const secondary = String(base.secondary || DEFAULT_CURRENCY_SELECTION.secondary).trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(primary) || !/^[A-Z]{3}$/.test(secondary)) {
    throw Object.assign(new Error('预设币种代码格式无效。'), { status: 400 });
  }
  if (primary === secondary) {
    throw Object.assign(new Error('预设主币种和副币种不能相同。'), { status: 400 });
  }
  if (settings?.currencies?.length) {
    const valid = new Set(settings.currencies.map(c => c.code));
    if (!valid.has(primary) || !valid.has(secondary)) {
      throw Object.assign(new Error('预设币种不在当前工厂币种配置中。'), { status: 400 });
    }
  }
  return { primary, secondary };
}

export function validatePresetInput(input, settings) {
  if (!input || typeof input !== 'object') {
    throw Object.assign(new Error('预设参数无效。'), { status: 400 });
  }
  const name = String(input.name ?? '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > 80) {
    throw Object.assign(new Error('请输入 1–80 字的预设名称。'), { status: 400 });
  }
  const description = String(input.description ?? '').trim().slice(0, 300);
  const source = input.source === 'selected' ? 'selected' : 'filters';
  let filters = defaultFactoryFilters(settings);
  let productIds = [];
  if (source === 'filters') {
    filters = normalizeFactoryFilters(input.filters || {}, settings);
  } else {
    productIds = normalizeProductIds(input.productIds);
    if (!productIds.length) {
      throw Object.assign(new Error('自选预设至少需要包含 1 款产品。'), { status: 422 });
    }
  }
  const currencies = normalizeCurrenciesInput(input.currencies, settings);
  const exportMode = input.exportMode === 'combined' ? 'combined' : 'separate';
  const categories = taxonomyOf(settings).categories;
  let templateCategory = String(input.templateCategory || '').trim();
  if (templateCategory && !categories.some(c => c.key === templateCategory)) {
    templateCategory = '';
  }
  return { name, description, source, filters, productIds, currencies, exportMode, templateCategory };
}

export async function listCatalogPresets() {
  if (!isSupabaseMode()) {
    const list = await readLocalPresets();
    return [...list].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }
  try {
    const rows = await readTable('catalog_presets', 'select=*&order=updated_at.desc,id.desc&limit=200');
    return rows.map(fromRow);
  } catch (e) {
    if (/catalog_presets/i.test(String(e?.message || '')) && /does not exist|schema cache|Could not find|404|PGRST205/i.test(String(e?.message || ''))) {
      return [];
    }
    throw e;
  }
}

export async function getCatalogPreset(id) {
  if (!id || typeof id !== 'string') return null;
  if (!isSupabaseMode()) {
    const list = await readLocalPresets();
    return list.find(item => item.id === id) || null;
  }
  const rows = await readTable('catalog_presets', `select=*&id=eq.${encodeURIComponent(id)}&limit=1`);
  return rows[0] ? fromRow(rows[0]) : null;
}

export async function createCatalogPreset(input, settings, userId = null) {
  const fields = validatePresetInput(input, settings);
  const now = new Date().toISOString();
  const preset = {
    id: randomUUID(),
    ...fields,
    createdBy: userId || null,
    createdAt: now,
    updatedAt: now,
  };
  if (!isSupabaseMode()) {
    return locked(async () => {
      const list = await readLocalPresets();
      list.unshift(preset);
      await writeLocalPresets(list);
      return preset;
    });
  }
  const rows = await upsertRows('catalog_presets', [toRow(preset)]);
  return fromRow(rows[0]);
}

export async function updateCatalogPreset(id, input, settings) {
  if (!id || typeof id !== 'string') throw Object.assign(new Error('预设不存在。'), { status: 404 });
  const existing = await getCatalogPreset(id);
  if (!existing) throw Object.assign(new Error('预设不存在或已被删除。'), { status: 404 });
  const merged = {
    name: input.name !== undefined ? input.name : existing.name,
    description: input.description !== undefined ? input.description : existing.description,
    source: input.source !== undefined ? input.source : existing.source,
    filters: input.filters !== undefined ? input.filters : existing.filters,
    productIds: input.productIds !== undefined ? input.productIds : existing.productIds,
    currencies: input.currencies !== undefined ? input.currencies : existing.currencies,
    exportMode: input.exportMode !== undefined ? input.exportMode : existing.exportMode,
    templateCategory: input.templateCategory !== undefined ? input.templateCategory : existing.templateCategory,
  };
  const fields = validatePresetInput(merged, settings);
  const now = new Date().toISOString();
  const updated = { ...existing, ...fields, updatedAt: now };
  if (!isSupabaseMode()) {
    return locked(async () => {
      const list = await readLocalPresets();
      const index = list.findIndex(item => item.id === id);
      if (index < 0) throw Object.assign(new Error('预设不存在或已被删除。'), { status: 404 });
      list[index] = updated;
      await writeLocalPresets(list);
      return updated;
    });
  }
  const rows = await patchRows('catalog_presets', `id=eq.${encodeURIComponent(id)}`, {
    name: updated.name,
    description: updated.description,
    source: updated.source,
    filters: updated.filters,
    product_ids: updated.productIds,
    currencies: updated.currencies,
    export_mode: updated.exportMode,
    template_category: updated.templateCategory || null,
    updated_at: updated.updatedAt,
  });
  if (!rows[0]) throw Object.assign(new Error('预设不存在或已被删除。'), { status: 404 });
  return fromRow(rows[0]);
}

export async function deleteCatalogPreset(id) {
  if (!id || typeof id !== 'string') throw Object.assign(new Error('预设不存在。'), { status: 404 });
  const publicationConflict = () => Object.assign(new Error('此预设有长期链接，请暂停链接并保留预设，以便日后恢复原地址。'), { status: 409 });
  if (!isSupabaseMode()) {
    return locked(async () => {
      if ((await listPresetPublications()).some(share => share.publishedPresetId === id)) throw publicationConflict();
      const list = await readLocalPresets();
      const next = list.filter(item => item.id !== id);
      if (next.length === list.length) throw Object.assign(new Error('预设不存在或已被删除。'), { status: 404 });
      await writeLocalPresets(next);
      return { id, deleted: true };
    });
  }
  let rows;
  try {
    rows = await deleteRows('catalog_presets', `id=eq.${encodeURIComponent(id)}`);
  } catch (error) {
    if ((/23503/.test(error.message) && /published_preset/.test(error.message))
      || (/23514/.test(error.message) && /catalog_share_publication_scope/.test(error.message))) throw publicationConflict();
    throw error;
  }
  if (!rows.length) throw Object.assign(new Error('预设不存在或已被删除。'), { status: 404 });
  return { id, deleted: true };
}
