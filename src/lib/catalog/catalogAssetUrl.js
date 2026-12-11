export function catalogAssetUrl(path) {
  if (typeof path !== 'string') return path;
  // The three built-in templates are distributed with the application.
  if (/^\/(?:uploads|catalog-templates\/[a-z_]+)\//i.test(path)) {
    const [name, version] = path.split('?', 2);
    return '/api/catalog/local-image?path=' + encodeURIComponent(name) + (version ? '&' + version : '');
  }
  return path;
}
