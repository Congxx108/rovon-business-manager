import { register } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import env from '@next/env';

register('./alias-loader.mjs', import.meta.url);
env.loadEnvConfig(process.cwd());
const { readFactoryProducts } = await import('../../src/lib/catalog/factoryRepository.js');
const { readFactoryOrder } = await import('../../src/lib/catalog/factoryOrderRepository.js');
const { readTaxonomySettings } = await import('../../src/lib/catalog/factoryTaxonomyRepository.js');
const { getSupabaseConfig, readTable, supabaseFetch } = await import('../../src/lib/catalog/supabaseRest.js');
const { isSupabaseMode } = await import('../../src/lib/catalog/dataSource.js');
const { seedFactoryNumbering } = await import('../../src/lib/catalog/factoryTaxonomy.js');
const { sortFactoryProductsForCatalog } = await import('../../src/lib/catalog/factoryCatalog.js');
const { importFingerprint } = await import('../../src/lib/catalog/factoryTableImport.js');
const { factoryNumberingEnabled, factorySpecType, inferFactorySpecs, isFactorySku, nextFactorySku } = await import('../../src/lib/catalog/factorySku.js');

const args = process.argv.slice(2);
const arg = flag => args.find(value => value.startsWith(`${flag}=`))?.slice(flag.length + 1);
const apply = args.includes('--apply');
const project = isSupabaseMode() ? new URL(getSupabaseConfig().url).hostname.split('.')[0] : 'local';
if (arg('--expected-project') !== project || !arg('--output')) throw new Error('Provide --expected-project and --output for this product database.');
if (apply && !isSupabaseMode()) throw new Error('The reviewed batch is applied by the Supabase transaction. Use the Local editor for Local test records.');

const [products, taxonomy, catalogOrder] = await Promise.all([readFactoryProducts(), readTaxonomySettings(), readFactoryOrder()]);
const enabled = factoryNumberingEnabled(taxonomy.registry);
const registry = enabled ? taxonomy.registry : seedFactoryNumbering(taxonomy.registry);
async function recordedNumbers() {
  if (!isSupabaseMode() || !enabled) return [];
  const values = [];
  for (let offset = 0; ; offset += 500) {
    const page = await readTable('factory_sku_ledger', `select=sku&released_at=is.null&order=sku.asc&limit=500&offset=${offset}`);
    values.push(...page.map(row => row.sku));
    if (page.length < 500) return values;
  }
}
const occupied = new Set([...await recordedNumbers(), ...products.flatMap(p => [p.sku, p.legacySku]).filter(isFactorySku)]);
const overrides = arg('--specs') ? JSON.parse(await readFile(arg('--specs'), 'utf8')) : [];
if (!Array.isArray(overrides)) throw new Error('Confirmed specifications must be an array.');
const confirmed = new Map(overrides.map(entry => [entry.id, entry]));
if (confirmed.size !== overrides.length) throw new Error('Confirmed specifications contain duplicate product IDs.');

const entries = sortFactoryProductsForCatalog(products, { registry, catalogOrder }).filter(p => !p.numbered && !p.deletionPending).map(p => {
  const category = registry.categories.find(c => c.key === p.category);
  const material = registry.materials.find(m => m.key === p.material);
  const spec = confirmed.get(p.id) || inferFactorySpecs(p.variants);
  confirmed.delete(p.id);
  if (spec && (p.variants.length !== 2 || !factorySpecType(spec.variantType) || !Array.isArray(spec.suffixes) || spec.suffixes.length !== 2 || !spec.suffixes.includes(1) || !spec.suffixes.includes(2))) throw new Error(`Invalid specification mapping for ${p.id}.`);
  const sku = !p.sku && category?.active && category.skuActiveRange ? nextFactorySku(category.skuActiveRange, occupied) : '';
  if (sku) occupied.add(sku);
  const review = p.sku ? '核对旧货号' : !sku ? '确认品类发号段' : p.variants.length === 2 && !spec ? '确认双规格对应' : '待核对';
  return {
    id: p.id, updatedAt: p.updatedAt, category: p.category, categoryName: category?.zh || p.category, materialName: material?.zh || p.material,
    title: p.title || '', listed: p.listed, legacySku: p.sku, sku, display: sku ? `${category.skuPrefix}-${sku}` : '',
    variantType: spec?.variantType || '', suffixes: spec?.suffixes || [], review,
    variants: p.variants.map(({ name, l, h, w, priceCny, weightKg }) => ({ name, l, h, w, priceCny, weightKg }))
  };
});
if (confirmed.size) throw new Error('Confirmed specification IDs include an unknown or already numbered product.');
const fingerprint = importFingerprint({ project, registry, entries });
const preview = { project, fingerprint, entries };
const output = path.resolve(arg('--output'));
await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(preview, null, 2) + '\n');
console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', fingerprint, total: entries.length, proposed: entries.filter(e => e.sku).length,
  awaitingSpecs: entries.filter(e => e.review === '确认双规格对应').length, legacy: entries.filter(e => e.legacySku).length }));
if (!apply) process.exit(0);

if (!enabled || arg('--expected-hash') !== fingerprint) throw new Error('Review the exact new dry-run and verify the numbering migration is installed.');
const proposed = entries.filter(entry => !entry.legacySku);
if (!proposed.length || proposed.some(e => e.review !== '待核对')) throw new Error('Confirm all specification mappings and configured categories before applying the batch.');
const p_plan = proposed.map(({ id, updatedAt, category, sku, variantType, suffixes }) => ({ id, updatedAt, category, sku, variantType, suffixes }));
const response = await supabaseFetch('/rest/v1/rpc/apply_factory_sku_plan', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p_plan, p_taxonomy_version: taxonomy.updatedAt })
});
if (await response.json() !== p_plan.length) throw new Error('Unexpected number of issued products.');
const byId = new Map((await readFactoryProducts()).map(p => [p.id, p]));
const beforeById = new Map(products.map(p => [p.id, p]));
function productData(p) {
  const { sku, numbered, specsLocked, variantType, updatedAt, variants, ...rest } = p;
  return { ...rest, variants: variants.map(({ name, suffix, ...dimensionsAndPrice }) => dimensionsAndPrice) };
}
for (const entry of p_plan) {
  const p = byId.get(entry.id);
  if (!p?.numbered || p.sku !== entry.sku || p.category !== entry.category || (p.variantType || '') !== entry.variantType ||
    p.variants.some((v, i) => (v.suffix || null) !== (entry.suffixes[i] || null) || (v.suffix ? v.name !== factorySpecType(entry.variantType).names[v.suffix - 1] : v.name !== beforeById.get(entry.id).variants[i].name)) ||
    importFingerprint(productData(p)) !== importFingerprint(productData(beforeById.get(entry.id)))) throw new Error(`Issued product failed read-back: ${entry.id}`);
}
console.log(JSON.stringify({ verified: p_plan.length }));
