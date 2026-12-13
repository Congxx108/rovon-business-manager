async function loadImageForCanvas(file) {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file);
    } catch {
      // Fall back to HTMLImageElement below.
    }
  }
  const sourceUrl = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('图片无法加载。'));
      image.src = sourceUrl;
    });
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

async function canvasToJpegBlob(canvas, quality) {
  if ('convertToBlob' in canvas) {
    return canvas.convertToBlob({ type: 'image/jpeg', quality });
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('图片压缩失败。'))),
      'image/jpeg',
      quality
    );
  });
}

/**
 * Resize and flatten an image to JPEG in the browser.
 * @param {File} file
 * @param {{
 *   allowedTypes?: string[],
 *   invalidTypeMessage?: string,
 *   maxInputBytes?: number,
 *   maxInputMessage?: string,
 *   thresholdBytes?: number,
 *   maxWidth?: number,
 *   maxHeight?: number,
 *   quality?: number,
 *   maxOutputBytes?: number,
 *   maxOutputMessage?: string,
 *   fileName?: string,
 * }} options
 */
export async function compressImageInBrowser(file, options = {}) {
  const {
    allowedTypes,
    invalidTypeMessage = '仅支持图片文件。',
    maxInputBytes,
    maxInputMessage,
    thresholdBytes = 0,
    maxWidth = 1600,
    maxHeight = 1600,
    quality = 0.88,
    maxOutputBytes,
    maxOutputMessage,
    fileName,
  } = options;

  if (allowedTypes ? !allowedTypes.includes(file.type) : !file.type?.startsWith('image/')) {
    throw new Error(invalidTypeMessage);
  }
  if (maxInputBytes && file.size > maxInputBytes) {
    throw new Error(maxInputMessage || invalidTypeMessage);
  }
  if (thresholdBytes && file.size <= thresholdBytes) {
    return file;
  }

  const image = await loadImageForCanvas(file);
  try {
    const sourceWidth = image.width || image.naturalWidth;
    const sourceHeight = image.height || image.naturalHeight;
    if (!sourceWidth || !sourceHeight) throw new Error('图片无法加载。');

    const scale = Math.min(1, maxWidth / sourceWidth, maxHeight / sourceHeight);
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    const canvas = 'OffscreenCanvas' in window
      ? new OffscreenCanvas(width, height)
      : Object.assign(document.createElement('canvas'), { width, height });
    const context = canvas.getContext('2d');
    if (!context) throw new Error('图片处理失败');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);

    const blob = await canvasToJpegBlob(canvas, quality);
    if (!blob || (maxOutputBytes && blob.size > maxOutputBytes)) {
      throw new Error(maxOutputMessage || '图片压缩后仍然过大，请换用较小图片。');
    }
    const outputName = fileName || `${String(file.name || 'product').replace(/\.[^.]+$/, '')}.jpg`;
    return new File([blob], outputName, { type: 'image/jpeg', lastModified: Date.now() });
  } finally {
    if (typeof image.close === 'function') image.close();
  }
}
