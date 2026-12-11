// No workbook edits. Dry-run first, then apply the exact reviewed fingerprint.
import { register } from 'node:module';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import env from '@next/env';
register('./alias-loader.mjs', import.meta.url);
env.loadEnvConfig(process.cwd());
const arg = key => process.argv.slice(2).find(v => v.startsWith(key + '='))?.slice(key.length + 1);
const apply = process.argv.includes('--apply');
if (!arg('--input') || !arg('--output')) throw new Error('Provide --input and private --output directories.');
const { getDataSource } = await import('../../src/lib/catalog/dataSource.js');
const { getSupabaseConfig, readTable, supabaseFetch } = await import('../../src/lib/catalog/supabaseRest.js');
const repo = await import('../../src/lib/catalog/factoryRepository.js');
const taxonomyRepo = await import('../../src/lib/catalog/factoryTaxonomyRepository.js');
const { planFactoryTableImport, importFingerprint } = await import('../../src/lib/catalog/factoryTableImport.js');
const { normalizeFactoryProduct } = await import('../../src/lib/catalog/factoryCatalog.js');
const cloud = getDataSource() === 'supabase';
const project = cloud ? new URL(getSupabaseConfig().url).hostname.split('.')[0] : 'local';
if (arg('--expected-project') !== project) throw new Error('Target project mismatch.');
const inputPath = path.resolve(arg('--input')), output = path.resolve(arg('--output'));
await mkdir(output, { recursive: true });
const input = JSON.parse(await readFile(inputPath, 'utf8'));
if (input.source && input.sourceSha256 && createHash('sha256').update(await readFile(input.source)).digest('hex') !== input.sourceSha256) throw new Error('Source workbook changed since extraction; stop before import.');
async function allSettings() {
  if (!cloud) return [];
  const rows = [];
  for (let offset = 0; ; offset += 500) { const page = await readTable('catalog_settings', `select=*&order=id.asc&limit=500&offset=${offset}`); rows.push(...page); if (page.length < 500) return rows; }
}
async function snapshot() {
  const [products, settings, taxonomy, rawSettings] = await Promise.all([repo.readFactoryProducts(), repo.readFactorySettings(), taxonomyRepo.readTaxonomySettings(), allSettings()]);
  return { products, settings, taxonomy, rawSettings };
}
const before = await snapshot();
const plan = planFactoryTableImport(input, before.products, before.settings, before.taxonomy);
const fingerprint = importFingerprint({ input, before, plan });
await writeFile(path.join(output, 'plan.json'), JSON.stringify({ project, fingerprint, sourceSha256: input.sourceSha256, ...plan }, null, 2));
console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', project, fingerprint, sourceRows: input.rows.length, newProducts: plan.incoming.length, alreadyImported: plan.skipped.length, existingProducts: before.products.length, newMaterials: plan.additions.materials.map(m => m.zh), newColors: plan.additions.colors.length, totalColors: plan.colors.length, dualSizeProducts: plan.incoming.filter(p => p.fields.variants.length === 2).length }));
if (!apply) process.exit(0);
if (arg('--expected-hash') !== fingerprint) throw new Error('Source or database changed; rerun and review dry-run.');
if (importFingerprint(await snapshot()) !== importFingerprint(before)) throw new Error('Database changed during preflight; nothing written.');
await writeFile(path.join(output, 'before.json'), JSON.stringify(before, null, 2), { flag: 'wx' });
if (plan.additions.categories.length || plan.additions.materials.length) await taxonomyRepo.saveTaxonomySettings({ registry: plan.registry, updatedAt: before.taxonomy.updatedAt });
if (plan.additions.colors.length) {
  const latest = await repo.readFactorySettings();
  if (latest.updatedAt !== before.settings.updatedAt) throw new Error('Brand settings changed; stop before saving colors.');
  await repo.saveFactorySettings({ ...latest, colors: plan.colors });
}
const now = new Date().toISOString(), savedSettings = await repo.readFactorySettings();
const records = plan.incoming.map(({ id, fields }) => ({ ...normalizeFactoryProduct(fields, savedSettings), id, createdAt: now, updatedAt: now, imageHistory: [] }));
// INSERT only, in a single atomic REST request. Deterministic IDs prevent duplicate retries.
if (cloud && records.length) {
  const rows = records.map(p => ({ id: p.id, sku: null, category: p.category, material: p.material, listed: p.listed, data: p, created_at: p.createdAt, updated_at: p.updatedAt }));
  const response = await supabaseFetch('/rest/v1/factory_products', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(rows) });
  if ((await response.json()).length !== records.length) throw new Error('Unexpected insert count.');
} else if (!cloud && records.length) {
  const target = path.join(process.env.CATALOG_LOCAL_ROOT || process.cwd(), 'factory-products.json'), tmp = target + '.import.tmp';
  await writeFile(tmp, JSON.stringify([...records, ...before.products], null, 2)); await rename(tmp, target);
}
const after = await snapshot();
for (const old of before.products) if (importFingerprint(after.products.find(p => p.id === old.id)) !== importFingerprint(old)) throw new Error('An existing product changed; inspect verification report.');
for (const entry of plan.incoming) {
  const actual = after.products.find(p => p.id === entry.id);
  if (!actual || importFingerprint(normalizeFactoryProduct(actual, after.settings)) !== importFingerprint(entry.fields)) throw new Error(`Read-back mismatch for ${entry.title}`);
}
if (after.products.length !== before.products.length + records.length) throw new Error('Final product count mismatch.');
const protectedSettings = before.rawSettings.filter(r => !['factory:global','factory:taxonomy'].includes(r.id));
for (const old of protectedSettings) if (importFingerprint(after.rawSettings.find(r => r.id === old.id)) !== importFingerprint(old)) throw new Error('Unrelated settings changed.');
const report = { project, sourceSha256: input.sourceSha256, imported: records.length, skipped: plan.skipped.length, total: after.products.length, existingProductsUnchanged: true, unrelatedSettingsUnchanged: true, mappings: [...plan.incoming, ...plan.skipped].map(({ row, title, id }) => ({ row, title, id })) };
await writeFile(path.join(output, 'result.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...report, mappings: undefined }));
