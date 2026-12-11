export const chapterOrderKey = (category, material) => `${category}/${material}`;
const keyPattern = /^[a-z][a-z0-9_]{0,31}$/;
export function normalizeFactoryOrder(chapters = []) {
  if (!Array.isArray(chapters) || chapters.length > 2500) throw new Error('出册顺序格式无效。');
  const keys = new Set();
  let total = 0;
  return chapters.map(chapter => {
    if (!chapter || typeof chapter.category !== 'string' || typeof chapter.material !== 'string' || !keyPattern.test(chapter.category) || !keyPattern.test(chapter.material)) throw new Error('出册章节无效。');
    const key = chapterOrderKey(chapter.category, chapter.material);
    if (keys.has(key)) throw new Error('出册章节不能重复。');
    keys.add(key);
    if (!Array.isArray(chapter.ids) || (total += chapter.ids.length) > 100000 || chapter.ids.some(id => typeof id !== 'string' || !id.length || id.length > 128) || new Set(chapter.ids).size !== chapter.ids.length) throw new Error('款式顺序包含无效或重复产品。');
    return { category: chapter.category, material: chapter.material, ids: [...chapter.ids] };
  });
}
export function savedChapterOrder(config, category, material) {
  return config?.chapters?.find(chapter => chapter.category === category && chapter.material === material);
}
// Items arrive in the default price/SKU/ID order. New items retain that order at the end.
export function applyFactoryChapterOrder(items, config, category, material) {
  const chapter = savedChapterOrder(config, category, material);
  if (!chapter) return items;
  const rank = new Map(chapter.ids.map((id, index) => [id, index]));
  return items.slice().sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
}
// Only replace visible slots; filtered-out and unlisted products retain their positions.
export function mergeVisibleFactoryOrder(fullIds, visibleIds) {
  const visible = new Set(visibleIds), full = new Set(fullIds);
  if (visible.size !== visibleIds.length || visibleIds.some(id => !full.has(id))) throw new Error('款式清单已变化，请重新载入后调整。');
  let index = 0;
  return fullIds.map(id => visible.has(id) ? visibleIds[index++] : id);
}
export function moveFactoryOrder(ids, selectedIds, targetId, placement = 'before') {
  const selected = new Set(selectedIds);
  if (!selected.size || selected.has(targetId) || !ids.includes(targetId)) return ids;
  const moving = ids.filter(id => selected.has(id)), remaining = ids.filter(id => !selected.has(id));
  const index = remaining.indexOf(targetId) + (placement === 'after' ? 1 : 0);
  return [...remaining.slice(0, index), ...moving, ...remaining.slice(index)];
}
