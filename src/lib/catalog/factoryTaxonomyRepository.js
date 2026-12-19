import { cache } from 'react';
import { isSupabaseMode } from '@/lib/catalog/dataSource';
import { defaultTaxonomy, normalizeTaxonomy } from '@/lib/catalog/factoryTaxonomy';
import { readFactoryProducts, readProductCategories, readLocalSkuLedger } from '@/lib/catalog/factoryRepository';
import { factoryWriteLock } from '@/lib/catalog/factoryWriteLock';
import { validateCustomTextureFiles } from '@/lib/catalog/factoryTextureRepository';
import { readCatalogSettingRow, readLocalJson, writeCatalogSettingRow } from '@/lib/catalog/localStore';

const rowId = 'factory:taxonomy';
const localFile = 'factory-taxonomy.json';
async function readFreshTaxonomy() {
  if (isSupabaseMode()) {
    const row = await readCatalogSettingRow(rowId, localFile);
    const value = { registry: normalizeTaxonomy(row?.settings?.registry ?? defaultTaxonomy()), updatedAt: row?.updated_at ?? null };
    return value;
  }
  const row = await readLocalJson(localFile, null);
  return { registry: normalizeTaxonomy(row?.settings?.registry ?? defaultTaxonomy()), updatedAt: row?.updated_at ?? null };
}

export const readTaxonomySettings = cache(readFreshTaxonomy);

export function saveTaxonomySettings(input) {
  return factoryWriteLock(async () => {
    const registry = normalizeTaxonomy(input.registry), previous = await readFreshTaxonomy();
    if (input.updatedAt !== previous.updatedAt) throw Object.assign(new Error('品类与材质已在其他窗口更新，请刷新后重试。'), { status: 409 });
    if (previous.registry.clearanceCategories.some(row => !registry.clearanceCategories.some(c => c.key === row.key))) {
      throw new Error('尾货品类仅支持停用，以保留已入库款式的品类归属。');
    }
    await validateCustomTextureFiles(registry, previous.registry);
    const products = isSupabaseMode() ? await readProductCategories() : await readFactoryProducts();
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
    const updatedAt = await writeCatalogSettingRow({
      rowId,
      localFileName: localFile,
      settings: { version: 1, registry },
      previousUpdatedAt: previous.updatedAt,
      onConflict: () => Object.assign(new Error('分类配置已更新，请刷新后重试。'), { status: 409 }),
    });
    return { registry, updatedAt };
  });
}
