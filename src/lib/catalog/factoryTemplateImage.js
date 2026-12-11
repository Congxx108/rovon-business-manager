export const MAX_FACTORY_TEMPLATE_BYTES = 20 * 1024 * 1024;
export const MAX_INLINE_TEMPLATE_BYTES = 4 * 1024 * 1024;

export function validateFactoryTemplateImage(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      !Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_FACTORY_TEMPLATE_BYTES) {
    throw new Error('整页模板请选择 20MB 内 JPG、PNG 或 WebP 图片。');
  }
}
