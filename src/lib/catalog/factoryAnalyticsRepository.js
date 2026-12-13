import { defaultPriceBands, normalizePriceBands } from '@/lib/catalog/factoryAnalytics';
import { readTaxonomySettings } from '@/lib/catalog/factoryTaxonomyRepository';
import { readCatalogSettingRow, writeCatalogSettingRow } from '@/lib/catalog/localStore';

const rowId = 'factory:analytics';
const localFile = 'factory-analytics-settings.json';
let queue = Promise.resolve();

export async function readAnalyticsSettings() {
  const [{ registry }, row] = await Promise.all([
    readTaxonomySettings(),
    readCatalogSettingRow(rowId, localFile),
  ]);
  const defaults = defaultPriceBands(registry), saved = row?.settings?.priceBands;
  const unconfiguredCategories = registry.categories.filter(c => !saved?.[c.key] && !['travel', 'shoulder', 'chest_waist'].includes(c.key)).map(c => c.key);
  return { priceBands: normalizePriceBands({ ...defaults, ...saved }, registry), updatedAt: row?.updated_at ?? null, isExample: !row, unconfiguredCategories };
}

export function saveAnalyticsSettings(input) {
  const run = async () => {
    const [{ registry }, previous] = await Promise.all([readTaxonomySettings(), readAnalyticsSettings()]);
    const priceBands = normalizePriceBands(input.priceBands, registry);
    if (input.updatedAt !== previous.updatedAt) throw Object.assign(new Error('价格段已在其他窗口更新，请刷新后重新设置。'), { status: 409 });
    const persistedAt = await writeCatalogSettingRow({
      rowId,
      localFileName: localFile,
      settings: { version: 1, priceBands },
      previousUpdatedAt: previous.updatedAt,
      onConflict: () => Object.assign(new Error('价格段已更新，请刷新后重试。'), { status: 409 }),
    });
    return { priceBands, updatedAt: persistedAt, isExample: false, unconfiguredCategories: [] };
  };
  const next = queue.then(run, run); queue = next.catch(() => {}); return next;
}
