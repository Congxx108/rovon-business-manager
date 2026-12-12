import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { catalogLocalRoot, isSupabaseMode } from '@/lib/catalog/dataSource';
import { getSupabaseConfig, supabaseFetch, uploadStorageObject, encodeStoragePath } from '@/lib/catalog/supabaseRest';
import { normalizeCustomTexture, normalizeTextureCrop, TEXTURE_OUTPUT } from '@/lib/catalog/factoryTextureModel';

const root = () => path.join(catalogLocalRoot(), 'factory-textures');
const objectPath = (id, source) => `factory/textures/${id}/${source ? 'source.jpg' : 'swatch.png'}`;
export async function readCustomTexture(value, source = false) {
  const texture = normalizeCustomTexture(value), id = source ? texture.sourceId : texture.id;
  if (isSupabaseMode()) {
    const bucket = getSupabaseConfig().productsBucket;
    const response = await supabaseFetch(`/storage/v1/object/authenticated/${bucket}/${encodeStoragePath(objectPath(id, source))}`, { cache: 'no-store' });
    return Buffer.from(await response.arrayBuffer());
  }
  return readFile(path.join(root(), id, source ? 'source.jpg' : 'swatch.png'));
}
async function saveFile(id, source, bytes) {
  const name = source ? 'source.jpg' : 'swatch.png';
  if (isSupabaseMode()) {
    await uploadStorageObject(getSupabaseConfig().productsBucket, objectPath(id, source), new File([bytes], name, { type: source ? 'image/jpeg' : 'image/png' }));
  } else {
    await mkdir(path.join(root(), id), { recursive: true });
    await writeFile(path.join(root(), id, name), bytes);
  }
}
export async function uploadFactoryTexture(file, previous, inputCrop) {
  const crop = normalizeTextureCrop(inputCrop), id = randomUUID();
  const { default: sharp } = await import('sharp');
  let source, sourceId;
  if (file?.size) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024) throw new Error('纹理请选择 3MB 内 JPG、PNG 或 WebP；页面会自动处理较大的原图。');
    source = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 40e6 }).rotate().resize(2400, 2400, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 94, chromaSubsampling: '4:4:4' }).toBuffer();
    sourceId = id;
  } else {
    const existing = normalizeCustomTexture(previous);
    source = await readCustomTexture(existing, true); sourceId = existing.sourceId;
  }
  const { width, height } = await sharp(source, { limitInputPixels: 40e6 }).metadata();
  const ratio = TEXTURE_OUTPUT.width / TEXTURE_OUTPUT.height;
  const cropWidth = Math.min(width, Math.max(1, Math.round(height * ratio)));
  const cropHeight = Math.min(height, Math.max(1, Math.round(width / ratio)));
  const left = Math.round((width - cropWidth) * crop.x), top = Math.round((height - cropHeight) * crop.y);
  const swatch = await sharp(source).extract({ left, top, width: cropWidth, height: cropHeight }).resize(TEXTURE_OUTPUT.width, TEXTURE_OUTPUT.height, { fit: 'cover' }).png({ compressionLevel: 9 }).toBuffer();
  // Immutable names keep old registry snapshots/PDF jobs stable during replacement.
  if (sourceId === id) await saveFile(sourceId, true, source);
  await saveFile(id, false, swatch);
  return { texture: { type: 'custom', id, sourceId, ...crop }, width: TEXTURE_OUTPUT.width, height: TEXTURE_OUTPUT.height,
    warning: cropWidth < TEXTURE_OUTPUT.width || cropHeight < TEXTURE_OUTPUT.height ? '原图的纹理区域较小，放大后可能不够清晰；可换一张更清晰的近景。' : '' };
}
export async function validateCustomTextureFiles(registry, previous) {
  const old = new Set((previous?.materials || []).filter(m => m.texture?.type === 'custom').map(m => JSON.stringify(m.texture)));
  const checked = new Set();
  for (const material of registry.materials) {
    const value = material.texture;
    if (value?.type !== 'custom' || old.has(JSON.stringify(value)) || checked.has(value.id)) continue;
    try {
      const { default: sharp } = await import('sharp');
      const [image, original] = await Promise.all([readCustomTexture(value), readCustomTexture(value, true)]);
      const meta = await sharp(image).metadata();
      if (meta.format !== 'png' || meta.width !== TEXTURE_OUTPUT.width || meta.height !== TEXTURE_OUTPUT.height || !(await sharp(original).metadata()).width) throw new Error('Invalid texture');
    } catch { throw new Error(`${material.zh}的纹理资源无效或已丢失，请重新上传。`); }
    checked.add(value.id);
  }
}
