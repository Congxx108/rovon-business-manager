import { isSupabaseMode } from '@/lib/catalog/dataSource';
import { defaultTaxonomy, normalizeTaxonomy } from '@/lib/catalog/factoryTaxonomy';
import { readFactoryProducts, readLocalSkuLedger } from '@/lib/catalog/factoryRepository';
import { factoryWriteLock } from '@/lib/catalog/factoryWriteLock';
import { validateCustomTextureFiles } from '@/lib/catalog/factoryTextureRepository';
import { readCatalogSettingRow, readLocalJson, writeCatalogSettingRow } from '@/lib/catalog/localStore';

const rowId = 'factory:taxonomy';
const localFile = 'factory-taxonomy.json';
let taxonomyCache = null;
const TAXONOMY_CACHE_TTL_MS = 15_000;

export async function readTaxonomySettings() {
  if (isSupabaseMode()) {
    const now = Date.now();
    if (taxonomyCache && taxonomyCache.expiresAt > now) return taxonomyCache.value;
    const row = await readCatalogSettingRow(rowId, localFile);
    const value = { registry: normalizeTaxonomy(row?.settings?.registry ?? defaultTaxonomy()), updatedAt: row?.updated_at ?? null };
    taxonomyCache = { value, expiresAt: now + TAXONOMY_CACHE_TTL_MS };
    return value;
  }
  const row = await readLocalJson(localFile, null);
  return { registry: normalizeTaxonomy(row?.settings?.registry ?? defaultTaxonomy()), updatedAt: row?.updated_at ?? null };
}

export function saveTaxonomySettings(input) {
  return factoryWriteLock(async () => {
    const registry = normalizeTaxonomy(input.registry), previous = await readTaxonomySettings();
    if (input.updatedAt !== previous.updatedAt) throw Object.assign(new Error('品类与材质已在其他窗口更新，请刷新后重试。'), { status: 409 });
    await validateCustomTextureFiles(registry, previous.registry);
    const products = await readFactoryProducts();
    if (!isSupabaseMode()) {
      const ledger = await readLocalSkuLedger(products);
      for (const [sku, entry] of Object.entries(ledger.occupied)) {
        if (!entry.prefix) continue;
        const category = registry.categories.find(c => c.key === entry.category);
        if (category?.skuPrefix !== entry.prefix || !category.skuRanges?.includes(Number(sku[0]))) throw new Error(`${sku} 所属的品类缩写和已使用号段不能移除或改配。`);
      }
    }
    const brandRow = await readCatalogSettingRow('factory:global', 'factory-settings.json');
    const brand = isSupabaseMode() ? brandRow?.settings : brandRow;
    for (const [field, attr] of [['categories', 'category'], ['materials', 'material']]) {
      for (const item of previous.registry[field]) if (!registry[field].some(r => r.key === item.key)) {
        if (products.some(p => p[attr] === item.key)) throw new Error(`${item.zh}已被产品使用，只能停用，不能删除。`);
        if (field === 'categories' && Object.values(brand?.templates?.[item.key] || {}).some(Boolean)) throw new Error(`${item.zh}仍有关联模板，请先清除模板或改为停用。`);
      }
    }
    taxonomyCache = null;
    const updatedAt = await writeCatalogSettingRow({
      rowId,
      localFileName: localFile,
      settings: { version: 1, registry },
      previousUpdatedAt: previous.updatedAt,
      onConflict: () => Object.assign(new Error('分类配置已更新，请刷新后重试。'), { status: 409 }),
    });
    const result = { registry, updatedAt };
    if (isSupabaseMode()) taxonomyCache = { value: result, expiresAt: Date.now() + TAXONOMY_CACHE_TTL_MS };
    return result;
  });
}
