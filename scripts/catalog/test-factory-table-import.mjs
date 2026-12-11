import { register } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
register('./alias-loader.mjs', import.meta.url);
process.env.CATALOG_DATA_SOURCE = 'local';
const root = await mkdtemp(path.join(os.tmpdir(), 'rovon-table-check-'));
process.env.CATALOG_LOCAL_ROOT = root;
await writeFile(path.join(root, 'catalog-settings.json'), JSON.stringify({ exchangeRate: 6.6 }));
const model = await import('../../src/lib/catalog/factoryCatalog.js');
const repo = await import('../../src/lib/catalog/factoryRepository.js');
const taxonomy = await import('../../src/lib/catalog/factoryTaxonomyRepository.js');
const importer = await import('../../src/lib/catalog/factoryTableImport.js');
const table = { currency: 'CNY', dimensionUnit: 'cm', weightUnit: 'kg', rows: [
  { row: 2, title: '001', category: '单肩包', material: '防水皮膜', price: 28, size: '小16*7.5*20，大20*8*25', weight: '小0.2/大0.26', colors: '黑，灰，蓝，深蓝，迷彩', sku: null },
  { row: 3, title: 'Unique B', category: '旅行包', material: '布', price: '小19大22', size: '小16*7*20，大18*7*22', weight: '小0.29/大0.355', colors: '咖/黄色/黑色', sku: '' },
  { row: 4, title: 'Unique C', category: '双肩包', material: '涤纶', price: 18, size: '竖款16*6*20', weight: 0.305, colors: '黑方格/黑GD/蓝格/黑格', sku: '' }
] };
let settings = await repo.readFactorySettings(), config = await taxonomy.readTaxonomySettings();
const old = await repo.saveFactoryProduct({ ...model.emptyProduct(), sku: 'EXISTING', variants: [{ name: '', l: 30, w: 10, h: 20, priceCny: 50, weightKg: 0.305 }] });
const plan = importer.planFactoryTableImport(table, [old], settings, config);
assert.equal(plan.incoming.length, 3);
const small = plan.incoming[0].fields.variants[0];
assert.deepEqual([small.l, small.w, small.h, small.priceCny, small.weightKg], [16, 7.5, 20, 26, 0.2]);
assert.equal(plan.incoming[0].fields.variants[1].priceCny, 28);
assert.equal(plan.incoming[1].fields.variants[1].weightKg, 0.355);
assert.equal(plan.incoming[2].fields.variants[0].weightKg, 0.305);
assert.equal(plan.incoming[2].fields.variants[0].name, 'Vertical');
assert.equal(plan.incoming[0].fields.colors.length, 5, 'Blue and Dark Blue stay distinct');
assert.equal(plan.incoming[0].fields.title, '001');
assert.ok(plan.incoming.every(p => p.fields.listed && p.fields.gender === 'male' && !p.fields.sku && !p.fields.mainImage));
for (const rows of [ [...table.rows, table.rows[0]], [{ ...table.rows[0], title: 1 }], [{ ...table.rows[0], colors: 'Unknown' }], [{ ...table.rows[0], price: '小26' }], [{ ...table.rows[0], weight: 0.3 }], [{ ...table.rows[0], size: '16*20' }], [{ ...table.rows[0], sku: 'OTHER' }]]) {
  assert.throws(() => importer.planFactoryTableImport({ ...table, rows }, [old], settings, config));
}
assert.throws(() => importer.planFactoryTableImport(table, [{ ...old, title: '001' }], settings, config), /同名/);
assert.throws(() => model.normalizeFactoryProduct({ ...old, variants: [{ ...old.variants[0], weightKg: -1 }] }, settings), /重量/);
assert.throws(() => model.normalizeFactoryProduct({ ...old, variants: [{ ...old.variants[0], weightKg: 0.0001 }] }, settings), /精度/);
const input = path.join(root, 'table.json'), output = path.join(root, 'audit');
await writeFile(input, JSON.stringify(table));
const run = extra => {
  const result = spawnSync(process.execPath, ['scripts/catalog/import-factory-table.mjs', `--input=${input}`, `--output=${output}`, '--expected-project=local', ...extra], { env: process.env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return result.stdout.trim().split('\n').filter(l => l.startsWith('{')).map(JSON.parse);
};
const dry = run([])[0]; assert.equal(dry.newProducts, 3); assert.equal((await repo.readFactoryProducts()).length, 1);
const applied = run(['--apply', `--expected-hash=${dry.fingerprint}`]).at(-1); assert.equal(applied.imported, 3);
let products = await repo.readFactoryProducts(); settings = await repo.readFactorySettings();
assert.deepEqual(products.find(p => p.id === old.id), old);
assert.equal(products.filter(p => p.title === '001').length, 1);
const repeat = run([])[0]; assert.equal(repeat.newProducts, 0); assert.equal(repeat.alreadyImported, 3);
let p = products.find(p => p.title === 'Unique C'); const id = p.id;
// Legacy clients omit the new field; SKU/status edits must keep the stored weight.
p = await repo.saveFactoryProduct({ ...p, sku: 'FINAL-001', variants: p.variants.map(({ weightKg, ...v }) => v) }, p.id);
assert.equal(p.id, id); assert.equal(p.variants[0].weightKg, 0.305);
p = await repo.saveFactoryProduct({ ...p, listed: false }, p.id);
assert.equal(p.variants[0].weightKg, 0.305);
p = await repo.saveFactoryProduct({ ...p, variants: p.variants.map(v => ({ ...v, weightKg: '' })) }, p.id);
assert.equal(p.variants[0].weightKg, null, 'Explicit blank may clear the weight');
const colorLimit = Array.from({ length: 64 }, (_, i) => ({ key: `test_${i}`, zh: `色${i}`, en: `Color ${i}`, hex: '#777777' }));
await assert.rejects(repo.saveFactorySettings({ ...settings, colors: [...settings.colors, ...colorLimit] }), /64/);
const extraColors = colorLimit.slice(0, 30);
settings = await repo.saveFactorySettings({ ...settings, colors: [...settings.colors, ...extraColors] });
assert.ok(settings.colors.length > 24);
assert.ok((await readFile(path.join(output, 'result.json'), 'utf8')).includes('existingProductsUnchanged'));
console.log('PASS table conversion, fixed IDs, precise weights, listed male products, name collisions, dry-run/apply/read-back/retry and legacy edits');
