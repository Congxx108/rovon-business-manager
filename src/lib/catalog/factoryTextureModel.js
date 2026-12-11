// Shared client/server schema. IDs resolve to system-owned files, never arbitrary URLs.
export const TEXTURE_OUTPUT = Object.freeze({ width: 810, height: 160 });
const validId = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
export function normalizeTextureCrop(input = {}) {
  const x = input.x === undefined ? 0.5 : Number(input.x), y = input.y === undefined ? 0.5 : Number(input.y);
  if (![x, y].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) throw new Error('纹理取景位置需在 0–100% 范围内。');
  return { x, y };
}
export function normalizeCustomTexture(value) {
  if (!value || value.type !== 'custom' || !validId(value.id) || !validId(value.sourceId)) throw new Error('自定义纹理无效，请通过本系统上传。');
  return { type: 'custom', id: value.id, sourceId: value.sourceId, ...normalizeTextureCrop(value) };
}
export const texturePreviewUrl = (value, source = false) => value?.type === 'custom'
  ? `/api/catalog/factory/textures?id=${source ? value.sourceId : value.id}${source ? '&source=1' : ''}`
  : value ? `/api/catalog/factory/textures?builtin=${encodeURIComponent(value)}` : '';
