import { createHash } from 'node:crypto';
import { RETIRED_CATALOG_KEYS } from '@/lib/catalog/clearanceCatalog';

const retired = new Set(RETIRED_CATALOG_KEYS);
const settingIds = new Set(RETIRED_CATALOG_KEYS.map(key => `catalog:${key}`));
const keyOf = p => p.catalog_key || p.catalogKey || 'handbag';
function strings(value, result = new Set()) {
  if (typeof value === 'string') result.add(value);
  else if (Array.isArray(value)) value.forEach(v => strings(v, result));
  else if (value && typeof value === 'object') Object.values(value).forEach(v => strings(v, result));
  return result;
}
export function retirementFingerprint(snapshot) {
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}
export function planClearanceRetirement(snapshot, config = {}) {
  const products = snapshot.products.filter(p => retired.has(keyOf(p)));
  const settings = snapshot.settings.filter(s => settingIds.has(s.id));
  const kept = strings([snapshot.products.filter(p => !retired.has(keyOf(p))), snapshot.settings.filter(s => !settingIds.has(s.id)), snapshot.factory]);
  const candidates = strings([products, settings]), objects = new Map(), shared = new Set(), ignored = new Set();
  const productCodes = new Set(products.map(p => p.product_code || p.id));
  function cloudObject(value) {
    try {
      if (value.startsWith(config.url + '/storage/v1/object/public/')) {
        const parts = decodeURIComponent(new URL(value).pathname).split('/').slice(5);
        return { bucket: parts.shift(), path: parts.join('/') };
      }
      if (value.startsWith('products/') || value.startsWith('factory/')) return { bucket: config.productsBucket, path: value };
      if (value.startsWith('templates/')) return { bucket: config.templatesBucket, path: value };
    } catch { /* Non-storage references are never deletion targets. */ }
    return null;
  }
  const retainedObjects = new Set([...kept].map(cloudObject).filter(Boolean).map(o => `${o.bucket}/${o.path}`));
  for (const value of candidates) {
    if (config.url) {
      const object = cloudObject(value); if (!object) continue;
      const { bucket, path: objectPath } = object, identity = `${bucket}/${objectPath}`;
      if (retainedObjects.has(identity)) { shared.add(identity); continue; }
      const parts = objectPath.split('/');
      const owned = (bucket === config.productsBucket && parts[0] === 'products' && productCodes.has(parts[1]))
        || (bucket === config.templatesBucket && parts[0] === 'templates' && retired.has(parts[1]));
      if (!owned || !parts.every(p => p && p !== '.' && p !== '..' && !p.includes('\\'))) { ignored.add(identity); continue; }
      objects.set(identity, object);
    } else {
      if (!value.startsWith('/uploads/') && !value.startsWith('/catalog-templates/')) continue;
      if (kept.has(value)) { shared.add(value); continue; }
      if (!/^\/uploads\/[A-Za-z0-9._-]+$/.test(value) && !/^\/catalog-templates\/(schoolbag|men_bag|women_backpack)\/[A-Za-z0-9._-]+$/.test(value)) { ignored.add(value); continue; }
      objects.set(value, { path: value.slice(1) });
    }
  }
  return { fingerprint: retirementFingerprint(snapshot), products, settings, objects: [...objects.values()], shared: [...shared], ignored: [...ignored] };
}
