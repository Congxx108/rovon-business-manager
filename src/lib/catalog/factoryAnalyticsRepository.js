import { randomUUID } from 'node:crypto';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { catalogLocalRoot, isSupabaseMode } from '@/lib/catalog/dataSource';
import { readTable, patchRows, supabaseFetch } from '@/lib/catalog/supabaseRest';
import { defaultPriceBands, normalizePriceBands } from '@/lib/catalog/factoryAnalytics';
import { readTaxonomySettings } from '@/lib/catalog/factoryTaxonomyRepository';

const rowId = 'factory:analytics';
const filePath = () => path.join(catalogLocalRoot(), 'factory-analytics-settings.json');
let queue = Promise.resolve();
export async function readAnalyticsSettings() {
  const { registry } = await readTaxonomySettings();
  let row;
  if (isSupabaseMode()) row = (await readTable('catalog_settings', `select=settings,updated_at&id=eq.${encodeURIComponent(rowId)}&limit=1`))[0];
  else {
    try { row = JSON.parse(await readFile(filePath(), 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  const defaults = defaultPriceBands(registry), saved = row?.settings?.priceBands;
  const unconfiguredCategories = registry.categories.filter(c => !saved?.[c.key] && !['travel', 'shoulder', 'chest_waist'].includes(c.key)).map(c => c.key);
  return { priceBands: normalizePriceBands({ ...defaults, ...saved }, registry), updatedAt: row?.updated_at ?? null, isExample: !row, unconfiguredCategories };
}
export function saveAnalyticsSettings(input) {
  const run = async () => {
    const { registry } = await readTaxonomySettings();
    const priceBands = normalizePriceBands(input.priceBands, registry);
    const previous = await readAnalyticsSettings();
    if (input.updatedAt !== previous.updatedAt) throw Object.assign(new Error('价格段已在其他窗口更新，请刷新后重新设置。'), { status: 409 });
    const updatedAt = new Date(Math.max(Date.now(), (Date.parse(previous.updatedAt) || 0) + 1)).toISOString();
    const row = { id: rowId, settings: { version: 1, priceBands }, updated_at: updatedAt };
    let persistedAt = updatedAt;
    if (isSupabaseMode()) {
      if (previous.updatedAt) {
        const rows = await patchRows('catalog_settings', `id=eq.${encodeURIComponent(rowId)}&updated_at=eq.${encodeURIComponent(previous.updatedAt)}`, row);
        if (!rows.length) throw Object.assign(new Error('价格段已更新，请刷新后重试。'), { status: 409 });
        persistedAt = rows[0].updated_at;
      } else {
        // INSERT, not upsert: concurrent first saves must not silently overwrite.
        try {
          const response = await supabaseFetch('/rest/v1/catalog_settings', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(row) });
          persistedAt = (await response.json())[0].updated_at;
        }
        catch (e) { if (/23505|duplicate key/i.test(e.message)) throw Object.assign(new Error('价格段已更新，请刷新后重试。'), { status: 409 }); throw e; }
      }
    } else {
      await mkdir(path.dirname(filePath()), { recursive: true });
      const tmp = `${filePath()}.${randomUUID()}.tmp`;
      await writeFile(tmp, JSON.stringify(row, null, 2) + '\n'); await rename(tmp, filePath());
    }
    return { priceBands, updatedAt: persistedAt, isExample: false, unconfiguredCategories: [] };
  };
  const next = queue.then(run, run); queue = next.catch(() => {}); return next;
}
