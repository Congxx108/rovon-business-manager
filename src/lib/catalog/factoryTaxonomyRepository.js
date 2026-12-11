import { randomUUID } from 'node:crypto';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { catalogLocalRoot, isSupabaseMode } from '@/lib/catalog/dataSource';
import { readTable, patchRows, supabaseFetch } from '@/lib/catalog/supabaseRest';
import { defaultTaxonomy, normalizeTaxonomy } from '@/lib/catalog/factoryTaxonomy';
import { readFactoryProducts, readLocalSkuLedger } from '@/lib/catalog/factoryRepository';
import { factoryWriteLock } from '@/lib/catalog/factoryWriteLock';
import { validateCustomTextureFiles } from '@/lib/catalog/factoryTextureRepository';
const rowId = 'factory:taxonomy';
const file = name => path.join(catalogLocalRoot(), name);
async function readLocal(name) { try { return JSON.parse(await readFile(file(name), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; return null; } }
export async function readTaxonomySettings() {
  const row = isSupabaseMode() ? (await readTable('catalog_settings', `select=settings,updated_at&id=eq.${encodeURIComponent(rowId)}&limit=1`))[0] : await readLocal('factory-taxonomy.json');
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
    const brand = isSupabaseMode() ? (await readTable('catalog_settings', 'select=settings&id=eq.factory%3Aglobal&limit=1'))[0]?.settings : await readLocal('factory-settings.json');
    for (const [field, attr] of [['categories', 'category'], ['materials', 'material']]) {
      for (const item of previous.registry[field]) if (!registry[field].some(r => r.key === item.key)) {
        if (products.some(p => p[attr] === item.key)) throw new Error(`${item.zh}已被产品使用，只能停用，不能删除。`);
        if (field === 'categories' && Object.values(brand?.templates?.[item.key] || {}).some(Boolean)) throw new Error(`${item.zh}仍有关联模板，请先清除模板或改为停用。`);
      }
    }
    const row = { id: rowId, settings: { version: 1, registry }, updated_at: new Date(Math.max(Date.now(), (Date.parse(previous.updatedAt) || 0) + 1)).toISOString() };
    if (isSupabaseMode()) {
      if (previous.updatedAt) {
        const rows = await patchRows('catalog_settings', `id=eq.${encodeURIComponent(rowId)}&updated_at=eq.${encodeURIComponent(previous.updatedAt)}`, row);
        if (!rows.length) throw Object.assign(new Error('分类配置已更新，请刷新后重试。'), { status: 409 });
        return { registry, updatedAt: rows[0].updated_at };
      }
      try {
        const response = await supabaseFetch('/rest/v1/catalog_settings', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(row) });
        return { registry, updatedAt: (await response.json())[0].updated_at };
      } catch (e) { if (/23505|duplicate key/i.test(e.message)) throw Object.assign(new Error('分类配置已更新，请刷新后重试。'), { status: 409 }); throw e; }
    }
    await mkdir(path.dirname(file('factory-taxonomy.json')), { recursive: true });
    const target = file('factory-taxonomy.json'), tmp = `${target}.${randomUUID()}.tmp`;
    await writeFile(tmp, JSON.stringify(row, null, 2) + '\n'); await rename(tmp, target);
    return { registry, updatedAt: row.updated_at };
  });
}
