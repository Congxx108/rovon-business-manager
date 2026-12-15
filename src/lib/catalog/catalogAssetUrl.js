const CONFIGURED_R2_BASE = String(process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');

function isDirectCdnUrl(url) {
  if (/^https?:\/\/.+\/storage\/v1\/object\/public\//i.test(url)) return true;
  if (CONFIGURED_R2_BASE && url.startsWith(`${CONFIGURED_R2_BASE}/`)) return true;
  if (/^https:\/\/media\.rovonglobal\.com\/(?:factory|products|handbag)\//i.test(url)) return true;
  if (/^https:\/\/pub-[a-z0-9]+\.r2\.dev\/(?:factory|products|handbag)\//i.test(url)) return true;
  return false;
}

function withVariantSuffix(url, variant) {
  if (variant !== 'thumb' && variant !== 'full') return url;
  const suffix = variant === 'full' ? '_f.jpg' : '_t.jpg';
  const [clean, query] = url.split('?', 2);
  let rewritten = clean;
  if (/\/storage\/v1\/object\/public\/[^/]+\/factory\/[0-9a-f-]{36}\.jpg$/i.test(clean)) {
    rewritten = clean.replace(/\.jpg$/i, suffix);
  } else if (
    (CONFIGURED_R2_BASE && clean.startsWith(`${CONFIGURED_R2_BASE}/`)) ||
    /^https:\/\/(?:media\.rovonglobal\.com|pub-[a-z0-9]+\.r2\.dev)\//i.test(clean)
  ) {
    if (/\/(?:factory|products|handbag)\/.+(?<!_[tf])\.(?:jpe?g|png|webp)$/i.test(clean)) {
      rewritten = clean.replace(/\.(?:jpe?g|png|webp)$/i, suffix);
    }
  }
  return query ? `${rewritten}?${query}` : rewritten;
}

export function catalogAssetUrl(path) {
  if (typeof path !== 'string') return path;
  // The three built-in templates are distributed with the application.
  if (/^\/(?:uploads|catalog-templates\/[a-z_]+)\//i.test(path)) {
    const [name, version] = path.split('?', 2);
    return '/api/catalog/local-image?path=' + encodeURIComponent(name) + (version ? '&' + version : '');
  }
  return path;
}

export function factoryImageSrc(url, retry = 0, variant = '') {
  if (!url || typeof url !== 'string') return '';
  if (isDirectCdnUrl(url)) {
    const target = withVariantSuffix(url, variant);
    return retry ? `${target}${target.includes('?') ? '&' : '?'}retry=${retry}` : target;
  }
  return `/api/catalog/factory/images?url=${encodeURIComponent(url)}${retry ? `&retry=${retry}` : ''}`;
}
