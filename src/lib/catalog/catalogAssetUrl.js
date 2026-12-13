export function catalogAssetUrl(path) {
  if (typeof path !== 'string') return path;
  // The three built-in templates are distributed with the application.
  if (/^\/(?:uploads|catalog-templates\/[a-z_]+)\//i.test(path)) {
    const [name, version] = path.split('?', 2);
    return '/api/catalog/local-image?path=' + encodeURIComponent(name) + (version ? '&' + version : '');
  }
  return path;
}

export function factoryImageSrc(url, retry = 0) {
  if (!url || typeof url !== 'string') return '';
  if (/^https?:\/\/.+\/storage\/v1\/object\/public\//i.test(url)) {
    return retry ? `${url}${url.includes('?') ? '&' : '?'}retry=${retry}` : url;
  }
  return `/api/catalog/factory/images?url=${encodeURIComponent(url)}${retry ? `&retry=${retry}` : ''}`;
}
