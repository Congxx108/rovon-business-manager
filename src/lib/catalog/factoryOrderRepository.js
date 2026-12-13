import { readFactoryProducts } from '@/lib/catalog/factoryRepository';
import { readTaxonomySettings } from '@/lib/catalog/factoryTaxonomyRepository';
import { factoryWriteLock } from '@/lib/catalog/factoryWriteLock';
import { chapterOrderKey, normalizeFactoryOrder } from '@/lib/catalog/factoryOrder';
import { readCatalogSettingRow, writeCatalogSettingRow } from '@/lib/catalog/localStore';

const rowId = 'factory:order';
const localFile = 'factory-order.json';
const conflict = () => Object.assign(new Error('出册顺序或款式清单已变化。当前调整已保留，请载入最新顺序后重新调整。'), { status: 409 });

export async function readFactoryOrder() {
  const row = await readCatalogSettingRow(rowId, localFile);
  return { chapters: normalizeFactoryOrder(row?.settings?.chapters), updatedAt: row?.updated_at ?? null };
}

export function saveFactoryOrder(input) {
  return factoryWriteLock(async () => {
    if (!input || !Array.isArray(input.changes) || !input.changes.length || input.changes.length > 2500) throw new Error('请选择需要保存的顺序调整。');
    const [previous, products, { registry }] = await Promise.all([readFactoryOrder(), readFactoryProducts(), readTaxonomySettings()]);
    if (input.updatedAt !== previous.updatedAt) throw conflict();
    const byId = new Map(products.filter(p => p.businessLine === 'factory' && !p.deletionPending).map(p => [p.id, p]));
    const chapters = new Map(previous.chapters.map(c => [chapterOrderKey(c.category, c.material), { ...c, ids: c.ids.filter(id => { const p = byId.get(id); return p?.category === c.category && p.material === c.material; }) }]));
    const changed = new Set();
    for (const change of input.changes) {
      if (!change || !registry.categories.some(c => c.key === change.category) || !registry.materials.some(m => m.key === change.material)) throw conflict();
      const key = chapterOrderKey(change.category, change.material);
      if (changed.has(key)) throw new Error('出册章节不能重复。');
      changed.add(key);
      if (change.ids === null) { chapters.delete(key); continue; }
      const [chapter] = normalizeFactoryOrder([change]);
      if (chapter.ids.some(id => { const p = byId.get(id); return !p || p.category !== chapter.category || p.material !== chapter.material; })) throw conflict();
      chapters.set(key, chapter);
    }
    const saved = normalizeFactoryOrder([...chapters.values()].filter(c => registry.categories.some(x => x.key === c.category) && registry.materials.some(x => x.key === c.material)));
    const persistedAt = await writeCatalogSettingRow({
      rowId,
      localFileName: localFile,
      settings: { version: 1, chapters: saved },
      previousUpdatedAt: previous.updatedAt,
      onConflict: conflict,
    });
    return { chapters: saved, updatedAt: persistedAt };
  });
}
