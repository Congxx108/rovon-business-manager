import { catalogRequest, getCurrentUser, setFixtureUser } from "./auth-fixture.mjs";
import { register } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, rm, rmdir, access } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
register('./alias-loader.mjs', import.meta.url);
process.env.CATALOG_DATA_SOURCE = 'local';
const temporary = await mkdtemp(path.join(os.tmpdir(), 'rovon-delete-check-'));
process.env.CATALOG_LOCAL_ROOT = temporary;
const model = await import('../../src/lib/catalog/factoryCatalog.js');
const repo = await import('../../src/lib/catalog/factoryRepository.js');
const batchApi = await import('../../src/app/api/catalog/factory/products/route.js');
const singleApi = await import('../../src/app/api/catalog/factory/products/[id]/route.js');
const { FEATURE_PATHS } = await import('../../src/lib/catalog/factoryFeatureIcons.js');
const bytes = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#ffffff' } }).png().toBuffer();
const upload = () => repo.uploadFactoryImage(new File([bytes], 'test.png', { type: 'image/png' }));
const request = body => { const r = catalogRequest('http://localhost/api/catalog/factory/products', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); r.cookies = { get: () => undefined }; return r; };
const version = p => ({ id: p.id, updatedAt: p.updatedAt });
const exists = async url => { try { await access(path.join(temporary, 'public', url.slice(1))); return true; } catch { return false; } };
const create = (sku, images, extra = {}) => repo.saveFactoryProduct({ ...model.emptyProduct(), sku, images, mainImage: images[0] || '', ...extra });
const originalFetch = globalThis.fetch;
try {
  await writeFile(path.join(temporary, 'catalog-settings.json'), JSON.stringify({ exchangeRate: 8 }));
  assert.equal(model.emptyProduct().listed, true);
  assert.equal(model.emptyProduct('travel', 'pu', false).listed, false);
  assert.equal(model.FEATURES.filter(f => !f.legacy).length, 11);
  for (const f of model.FEATURES) { assert.ok(FEATURE_PATHS[f.key]); model.normalizeFactoryProduct({ ...model.emptyProduct(), feature: { icon: f.key, text: f.en } }); }
  const history = await upload(), shared = await upload(), template = await upload(), exclusive = await upload();
  let first = await create('DELETE-A', [history, shared, template]);
  first = await repo.saveFactoryProduct({ ...first, images: [shared, template, exclusive], mainImage: exclusive }, first.id);
  const second = await create('DELETE-B', [shared], { listed: false });
  let settings = await repo.readFactorySettings();
  await writeFile(path.join(temporary, 'factory-settings.json'), JSON.stringify({ ...settings, templates: { travel: { cover: template } } }));
  await assert.rejects(repo.deleteFactoryProducts([]), /请选择/);
  await assert.rejects(repo.deleteFactoryProducts([version(first), version(first)]), /请选择/);
  let result = await repo.deleteFactoryProducts([{ ...version(first), updatedAt: 'stale' }]);
  assert.equal(result.deleted.length, 0); assert.equal(await exists(history), true);
  result = await (await singleApi.DELETE(request(version(first)), { params: Promise.resolve({ id: first.id }) })).json();
  assert.deepEqual(result.deleted, [first.id]); assert.deepEqual(result.failed, []);
  assert.equal(await exists(history), false); assert.equal(await exists(exclusive), false);
  assert.equal(await exists(shared), true); assert.equal(await exists(template), true);
  result = await (await batchApi.DELETE(request({ items: [version(second)] }))).json();
  assert.deepEqual(result.deleted, [second.id]); assert.equal(await exists(shared), false); assert.equal(await exists(template), true);
  assert.deepEqual(await repo.readFactoryProducts(), []);
  // Successful purge frees the SKU and leaves no deleted/archived row.
  const reused = await create('DELETE-A', []);
  assert.notEqual(reused.id, first.id);
  const a = await create('BATCH-A', [await upload()]), b = await create('BATCH-B', [await upload()], { listed: false });
  result = await repo.deleteFactoryProducts([version(a), { ...version(b), updatedAt: 'old' }]);
  assert.deepEqual(result.deleted, [a.id]); assert.equal(result.failed[0].id, b.id); assert.equal(await exists(b.mainImage), true);
  // A file-system failure leaves the original product for retry, blocks edits
  // and PDF selection, then a retry erases it without a cleanup history table.
  const brokenUrl = `/uploads/${randomUUID()}.jpg`;
  const brokenPath = path.join(temporary, 'public', brokenUrl.slice(1));
  await mkdir(brokenPath);
  const broken = await create('RETRY', [brokenUrl]);
  result = await repo.deleteFactoryProducts([version(broken)]);
  assert.equal(result.failed.length, 1);
  const pending = (await repo.readFactoryProducts()).find(p => p.id === broken.id);
  assert.equal(pending.deletionPending, true);
  assert.equal(model.selectCatalogProducts([pending]).length, 0);
  await assert.rejects(repo.saveFactoryProduct(pending, pending.id), /正在永久删除/);
  await assert.rejects(create('STEAL-PENDING', [brokenUrl]), /正在删除/);
  await rmdir(brokenPath); // Exact empty test directory, never recursive.
  result = await repo.deleteFactoryProducts([version(pending), version(b), version(reused)]);
  assert.equal(result.failed.length, 0); assert.deepEqual(await repo.readFactoryProducts(), []);
  const persisted = await readFile(path.join(temporary, 'factory-products.json'), 'utf8');
  assert.equal(persisted.trim(), '[]');
  console.log('PASS local permanent/bulk purge, image history, shared/template protection, stale conflicts, partial failure/retry, SKU reuse, new/legacy features');

  // Cloud contract test: an in-memory REST/Storage emulator. No live cloud writes.
  process.env.CATALOG_DATA_SOURCE = 'supabase';
  process.env.CATALOG_SUPABASE_URL = 'https://test.invalid';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-only';
  process.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY = 'test-only';
  const cloudUrl = name => `https://test.invalid/storage/v1/object/public/product-images/factory/${name}.jpg`;
  const cloudShared = cloudUrl(randomUUID()), cloudOld = cloudUrl(randomUUID()), cloudTemplate = cloudUrl(randomUUID()), cloudLegacy = cloudUrl(randomUUID());
  const cloudProduct = (sku, images) => { const p = { ...model.emptyProduct(), id: randomUUID(), sku, images, imageHistory: images, mainImage: images[0], createdAt: '2026-10-05T00:00:00.000Z', updatedAt: '2026-10-05T00:00:00.000Z' }; return { id: p.id, sku, category: p.category, material: p.material, listed: p.listed, data: p, created_at: p.createdAt, updated_at: p.updatedAt }; };
  let rows = [cloudProduct('CLOUD-A', [cloudShared, cloudOld, cloudTemplate]), cloudProduct('CLOUD-B', [cloudShared, cloudLegacy])];
  const legacyRows = [...Array.from({ length: 500 }, (_, i) => ({ id: i })), { id: 500, image: cloudLegacy }];
  let failStorage = true;
  const removed = [], methods = [];
  globalThis.fetch = async (url, options = {}) => {
    const u = new URL(url), method = options.method || 'GET'; methods.push(`${method} ${u.pathname}`);
    if (u.pathname === '/auth/v1/user') return Response.json({ id: 'staff' });
    if (u.pathname === '/rest/v1/profiles') return Response.json([{ id: 'staff', active: true, role: 'assistant' }]);
    if (u.pathname === '/rest/v1/products') { const offset = Number(u.searchParams.get('offset') || 0); return Response.json(legacyRows.slice(offset, offset + 500)); }
    if (u.pathname === '/rest/v1/catalog_settings') return Response.json([{ settings: { templates: { travel: { cover: cloudTemplate } } } }]);
    if (u.pathname === '/rest/v1/factory_products') {
      if (method === 'GET') {
        const id = u.searchParams.get('id');
        return Response.json(id ? rows.filter(r => 'eq.' + r.id === id) : rows);
      }
      const matches = r => `eq.${r.id}` === u.searchParams.get('id') && `eq.${r.updated_at}` === u.searchParams.get('updated_at');
      const found = rows.filter(matches);
      if (method === 'PATCH') { const patch = JSON.parse(options.body); rows = rows.map(r => matches(r) ? patch : r); return Response.json(found.map(() => patch)); }
      if (method === 'DELETE') { rows = rows.filter(r => !matches(r)); return Response.json(found); }
    }
    if (u.pathname === '/storage/v1/object/product-images' && method === 'DELETE') {
      const paths = JSON.parse(options.body).prefixes;
      if (failStorage && paths[0] === cloudOld.split('product-images/')[1]) { failStorage = false; return new Response('test storage unavailable', { status: 503 }); }
      removed.push(...paths); return Response.json(paths.map(name => ({ name })));
    }
    throw new Error(`Unexpected test request ${method} ${u.pathname}`);
  };
  const staff = await getCurrentUser();
  setFixtureUser(null);
  assert.equal((await batchApi.DELETE(request({ items: [] }))).status, 401);
  assert.equal((await singleApi.DELETE(request({}), { params: Promise.resolve({ id: rows[0].id }) })).status, 401);
  setFixtureUser(staff);
  let cloud = await repo.readFactoryProducts();
  result = await repo.deleteFactoryProducts(cloud.map(version));
  assert.equal(result.failed.length, 1); assert.equal(result.deleted.length, 1);
  assert.equal(rows.length, 1); assert.equal(rows[0].data.deletionPending, true);
  assert.ok(!removed.includes(cloudShared.split('product-images/')[1]), 'failed first product still references the shared image');
  cloud = await repo.readFactoryProducts();
  const authorized = request({ items: cloud.map(version) }); authorized.headers.set('Authorization', 'Bearer test-only');
  result = await (await batchApi.DELETE(authorized)).json();
  assert.equal(result.failed.length, 0); assert.equal(rows.length, 0);
  assert.ok(removed.includes(cloudShared.split('product-images/')[1]));
  assert.ok(removed.includes(cloudOld.split('product-images/')[1]));
  assert.ok(!removed.includes(cloudTemplate.split('product-images/')[1]));
  assert.ok(!removed.includes(cloudLegacy.split('product-images/')[1]), 'legacy reference past the first page remains protected');
  assert.ok(methods.includes('DELETE /rest/v1/factory_products'));
  console.log('PASS cloud CAS reservation/hard DELETE, exact Storage API paths, failure/retry, shared/template references, batch/single authentication');
} finally {
  globalThis.fetch = originalFetch;
  // Restrict recursive test cleanup to the freshly created OS-temp workspace.
  if (path.dirname(temporary) === path.resolve(os.tmpdir()) && path.basename(temporary).startsWith('rovon-delete-check-')) await rm(temporary, { recursive: true, force: true });
}
