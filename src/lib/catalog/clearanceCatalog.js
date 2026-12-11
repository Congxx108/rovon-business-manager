export const CLEARANCE_CATALOG_KEYS = Object.freeze(['handbag']);
export const RETIRED_CATALOG_KEYS = Object.freeze(['schoolbag', 'men_bag', 'women_backpack']);
export function normalizeClearanceCatalog(value) {
  const key = String(value || 'handbag').trim().toLowerCase();
  if (key !== 'handbag') throw Object.assign(new Error('该尾货业务已停止；当前仅支持尾货女包。'), { status: 410 });
  return key;
}
