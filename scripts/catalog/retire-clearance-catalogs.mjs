// One-time, audited purge. Dry-run by default; never delete storage through SQL.
import { register } from 'node:module';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
register('./alias-loader.mjs', import.meta.url);
const { planClearanceRetirement, retirementFingerprint } = await import('../../src/lib/catalog/clearanceRetirement.js');
const { readTable, deleteRows, deleteStorageObject, getSupabaseConfig } = await import('../../src/lib/catalog/supabaseRest.js');
const args = new Set(process.argv.slice(2)), option = name => process.argv.slice(2).find(s => s.startsWith(name + '='))?.slice(name.length + 1);
const cloud = args.has('--supabase'), apply = args.has('--apply'), root = path.resolve(option('--root') || process.cwd());
async function json(file, fallback) { try { return JSON.parse(await readFile(path.join(root, file), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; } }
async function all(table) {
  const result = [];
  for (let offset = 0; ; offset += 500) { const rows = await readTable(table, `select=*&order=id.asc&limit=500&offset=${offset}`); result.push(...rows); if (rows.length < 500) return result; }
}
async function snapshot() {
  if (cloud) { const [products, settings, factory] = await Promise.all([all('products'), all('catalog_settings'), all('factory_products')]); return { products, settings, factory }; }
  const settings = [];
  for (const [id, file] of [['default','catalog-settings.json'],['catalog:schoolbag','catalog-settings.schoolbag.json'],['catalog:men_bag','catalog-settings.men_bag.json'],['catalog:women_backpack','catalog-settings.women_backpack.json'],['factory:global','factory-settings.json'],['factory:taxonomy','factory-taxonomy.json']]) {
    const saved = await json(file, null); if (saved) settings.push({ id, file, settings: saved });
  }
  return { products: await json('products.json', []), settings, factory: await json('factory-products.json', []) };
}
async function main() {
  if (cloud) {
    for (const file of ['.env.local', '.env']) {
      let content; try { content = await readFile(path.join(process.cwd(), file), 'utf8'); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
      for (const line of content.split(/\r?\n/)) { const match = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/); if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, ''); }
    }
  }
  const config = cloud ? getSupabaseConfig() : {}, project = cloud ? new URL(config.url).hostname.split('.')[0] : 'local';
  if (cloud && option('--expected-project') !== project) throw new Error('Provide the verified --expected-project before reading/purging Supabase.');
  const before = await snapshot(), plan = planClearanceRetirement(before, config);
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', project, fingerprint: plan.fingerprint, products: plan.products.map(p => p.product_code || p.id), settings: plan.settings.map(s => s.id), deleteObjects: plan.objects, sharedObjectsKept: plan.shared, unownedObjectsKept: plan.ignored }, null, 2));
  if (!apply) return;
  if (option('--expected-hash') !== plan.fingerprint) throw new Error('Snapshot changed or no --expected-hash: rerun dry-run and review the exact targets.');
  if (retirementFingerprint(await snapshot()) !== plan.fingerprint) throw new Error('Data changed during preflight; nothing deleted.');
  for (const object of plan.objects) {
    if (cloud) await deleteStorageObject(object.bucket, object.path);
    else {
      const publicRoot = path.resolve(root, 'public'), target = path.resolve(publicRoot, object.path);
      if (!target.startsWith(publicRoot + path.sep)) throw new Error('Image escaped the verified public directory.');
      try { await unlink(target); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
  }
  if (cloud) {
    for (const product of plan.products) {
      const rows = await deleteRows('products', `id=eq.${encodeURIComponent(product.id)}&catalog_key=eq.${encodeURIComponent(product.catalog_key)}&updated_at=eq.${encodeURIComponent(product.updated_at)}`);
      if (rows.length !== 1) throw new Error('Product changed; purge incomplete, rerun audit.');
    }
    for (const setting of plan.settings) {
      const rows = await deleteRows('catalog_settings', `id=eq.${encodeURIComponent(setting.id)}&updated_at=eq.${encodeURIComponent(setting.updated_at)}`);
      if (rows.length !== 1) throw new Error('Setting changed; purge incomplete, rerun audit.');
    }
  } else {
    const targets = new Set(plan.products.map(p => p.id));
    if (targets.size) await writeFile(path.join(root, 'products.json'), JSON.stringify(before.products.filter(p => !targets.has(p.id)), null, 2) + '\n');
    for (const setting of plan.settings) await unlink(path.join(root, setting.file));
  }
  const after = await snapshot(), remaining = planClearanceRetirement(after, config);
  if (remaining.products.length || remaining.settings.length) throw new Error('Retired records remain; purge incomplete.');
  const expectedProducts = before.products.filter(p => !plan.products.includes(p)), expectedSettings = before.settings.filter(s => !plan.settings.includes(s));
  if (JSON.stringify(after.products) !== JSON.stringify(expectedProducts) || JSON.stringify(after.settings) !== JSON.stringify(expectedSettings) || JSON.stringify(after.factory) !== JSON.stringify(before.factory)) throw new Error('Retained data differs from preflight; inspect before further actions.');
  console.log(JSON.stringify({ result: 'PASS', deletedProducts: plan.products.length, deletedSettings: plan.settings.length, deletedObjects: plan.objects.length, retainedProducts: after.products.length, factoryProducts: after.factory.length, retainedRowsUnchanged: true }));
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
