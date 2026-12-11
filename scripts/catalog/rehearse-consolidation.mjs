import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { register } from 'node:module';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PDFDocument, PDFArray, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { setFixtureUser } from './auth-fixture.mjs';
import { catalogImportSql, copyCatalogObjects, planCatalogSnapshot } from './catalog-transfer.mjs';

register('./alias-loader.mjs', import.meta.url);

const [snapshotPath, mapPath] = process.argv.slice(2);
if (!snapshotPath || !mapPath) throw new Error('Supply the private snapshot and the approved owner-map files.');
const snapshot = JSON.parse(await readFile(snapshotPath, 'utf8'));
const approval = JSON.parse(await readFile(mapPath, 'utf8'));
const origin = 'http://127.0.0.1:3212';
const sourceDir = path.dirname(snapshotPath);
const stage = await mkdtemp(path.join(path.dirname(sourceDir), 'rovon-catalog-rehearsal-'));
assert.throws(() => planCatalogSnapshot(snapshot, origin), /active catalog account/);
const plan = planCatalogSnapshot(snapshot, origin, approval);
assert.equal(plan.rows.catalog_staff.filter(row => row.role === 'owner' && row.active).length, 1);
assert.equal(plan.rows.catalog_staff.reduce((n, row) => n + row.source_profile_ids.length, 0),
  snapshot.accounts.filter(account => account.active || account.user_id).length);
await copyCatalogObjects(sourceDir, stage, plan.files);
await copyCatalogObjects(sourceDir, stage, plan.files);
await writeFile(path.join(stage, 'file-map.json'), JSON.stringify(plan.files, null, 2) + '\n');
const importSql = catalogImportSql(plan);
console.log('Verified source files, approved account mapping and copied destination objects.');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const db = new PGlite();
const plainTables = ['customers','order_items','order_number_aliases','order_number_counters','orders',
  'trade_document_settings','trade_document_versions','trade_documents'];
const migrationDir = path.resolve('supabase/migrations');
const migrationNames = (await readdir(migrationDir)).filter(name => name.endsWith('.sql')).sort();
const catalogMigration = migrationNames.find(name => name.endsWith('_integrate_catalog_data.sql'));
assert.ok(catalogMigration);
const oldFetch = globalThis.fetch;
const readRuntimeTable = table => db.query('select * from public.' + table);
const record = async table => (await db.query("select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]') as value from " + table + " t")).rows[0].value;
const summarizeBusiness = async () => ({
  tables: await Promise.all(plainTables.map(async name => {
    const rows = await record('public.' + name);
    if (name === 'order_items') for (const row of rows) {
      if (row.catalog_snapshot === null) delete row.catalog_snapshot;
    }
    return rows;
  })),
  bucket: (await db.query("select * from storage.buckets where id='trade-document-files'")).rows,
});

function describePdf(pdf) {
  const pages = pdf.getPages();
  const byRef = new Map(pages.map((page, index) => [page.ref.toString(), index]));
  return pages.map(page => {
    const stream = page.node.Contents();
    const streams = stream instanceof PDFArray ? stream.asArray().map(ref => pdf.context.lookup(ref)) : [stream];
    return {
      size: page.getSize(),
      content: streams.filter(s => s instanceof PDFRawStream).map(s => hash(decodePDFRawStream(s).decode())),
      links: page.node.Annots()?.asArray().map(ref => byRef.get(
        pdf.context.lookup(ref).get(PDFName.of('Dest'))?.get(0)?.toString())) ?? [],
    };
  });
}

try {
  await db.exec(
    'create role anon; create role authenticated; create role service_role bypassrls;' +
    'create schema auth; create table auth.users (id uuid primary key);' +
    'create schema storage; create table storage.buckets (id text primary key,name text,public boolean,' +
    'file_size_limit bigint,allowed_mime_types text[]);'
  );
  for (const file of migrationNames.filter(name => name < catalogMigration)) {
    const sql = await readFile(path.join(migrationDir, file), 'utf8');
    await db.exec(sql.replace(/^create extension if not exists pgcrypto;\s*/i, ''));
  }
  for (const row of plan.rows.catalog_staff) await db.query('insert into auth.users (id) values ($1)', [row.user_id]);

  const sampleOrder = (await db.query(
    "insert into public.orders (order_date,customer_name,contact,country,product_line,quantity,sales_amount_rmb) " +
    "values ('2026-12-11','Isolation fixture','fixture-only','Nigeria','背包',3,90) returning id"
  )).rows[0].id;
  await db.query("insert into public.order_items (order_id,product_line,quantity,sales_amount_rmb) values ($1,'背包',3,90)",[sampleOrder]);
  const trade = (await db.query(
    "select public.save_trade_document(null,null,'pi',null,'2026-12-11',$1,null,'{}') as data", [sampleOrder]
  )).rows[0].data;
  await db.query("select public.issue_trade_document($1,$2,$3,$4)",
    [trade.id, trade.revision, 'versions/' + trade.id + '/' + randomUUID() + '.pdf', hash('isolated-pdf')]);
  const baseline = await summarizeBusiness();

  for (const file of migrationNames.filter(name => name >= catalogMigration)) {
    await db.exec(await readFile(path.join(migrationDir, file), 'utf8'));
  }
  const invalid = structuredClone(plan);
  invalid.rows.products[0].price_rmb = -1;
  await assert.rejects(db.exec(catalogImportSql(invalid)), /check constraint/);
  await db.exec('rollback');
  assert.deepEqual(await record('public.catalog_staff'), []);
  assert.deepEqual(await record('public.factory_products'), []);
  await db.exec(importSql);
  await db.exec(importSql);
  await db.exec('begin; update public.products set title = title || \' CHECK\' where id = (select min(id::text)::uuid from public.products); commit;');
  await assert.rejects(db.exec(importSql), /Target catalog differs/);
  await db.exec('rollback');
  // Restore the rehearsal copy via a separate transaction and original version fields.
  const original = plan.rows.products.toSorted((a, b) => a.id.localeCompare(b.id))[0];
  await db.exec('begin; alter table public.products disable trigger user;');
  await db.query('update public.products set title = $1,updated_at = $2 where id = $3',
    [original.title, original.updated_at, original.id]);
  await db.exec('alter table public.products enable trigger user; commit;');
  await db.exec(importSql);
  assert.deepEqual(await summarizeBusiness(), baseline);
  const privilegeRows = (await db.query(
    "select t.relname, t.relrowsecurity, has_table_privilege('anon',t.oid,'SELECT') as anon_reads, " +
    "has_table_privilege('authenticated',t.oid,'SELECT') as employee_reads " +
    "from pg_class t join pg_namespace n on n.oid=t.relnamespace where n.nspname='public' " +
    "and t.relname in ('catalog_staff','products','catalog_settings','factory_products','factory_sku_ledger')"
  )).rows;
  assert.equal(privilegeRows.length, 5);
  assert.ok(privilegeRows.every(row => row.relrowsecurity && !row.anon_reads && !row.employee_reads));

  await db.exec("begin; set local role service_role;");
  const draft = (await db.query("insert into public.factory_products(category,material,listed,data) values (" +
    "'travel','nylon',false,'{\"numbered\":true,\"specsLocked\":false,\"variants\":[{}]}'::jsonb) returning id,sku")).rows[0];
  assert.match(draft.sku, /^1[0-9]{3}$/);
  assert.ok(!plan.rows.factory_sku_ledger.some(row => row.sku === draft.sku && !row.released_at));
  await db.query('delete from public.factory_products where id=$1',[draft.id]);
  assert.ok((await db.query('select released_at from public.factory_sku_ledger where product_id=$1',[draft.id])).rows[0].released_at);
  await db.exec('rollback');
  await db.exec(importSql);
  console.log('Verified atomic rollback, safe retry, unchanged orders/private PI, access policy and live numbering rules.');

  const copied = new Map(plan.files.map(file => [file.bucket + '/' + file.name, file]));
  const originals = new Map(snapshot.objects.map(file => [file.bucket + '/' + file.name, file]));
  const byName = { ...snapshot.rows };
  const allowed = new Set(['factory_products','catalog_settings','profiles','catalog_staff','products']);
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (!['GET', undefined].includes(init.method)) throw new Error('Unexpected mutating rehearsal HTTP request');
    if (url.origin !== origin && url.origin !== snapshot.catalog.origin) throw new Error('Unexpected remote rehearsal request');
    const target = url.origin === origin;
    const object = url.pathname.match(/^\/storage\/v1\/object\/(?:public|authenticated)\/(.+)$/);
    if (object) {
      const file = (target ? copied : originals).get(decodeURIComponent(object[1]));
      return file ? new Response(await readFile(path.join(target ? stage : sourceDir, 'objects', file.file)),
        { headers: { 'content-type': file.mime } }) : new Response(null, { status: 404 });
    }
    if (/^\/catalog-templates\/(?:cover|back-cover|about)\.jpg$/.test(url.pathname)) {
      return new Response(await readFile(path.join('public', url.pathname)), { headers: { 'content-type': 'image/jpeg' } });
    }
    const table = url.pathname.split('/').at(-1);
    assert.ok(allowed.has(table), 'Unexpected table queried by the catalog');
    let rows;
    if (target) rows = (await readRuntimeTable(table)).rows;
    else rows = byName[table];
    assert.ok(Array.isArray(rows));
    for (const [name, value] of url.searchParams.entries()) {
      if (value.startsWith('eq.')) rows = rows.filter(row => String(row[name]) === value.slice(3));
      if (value === 'is.null') rows = rows.filter(row => row[name] === null);
    }
    const offset = Number(url.searchParams.get('offset') || 0);
    const limit = Number(url.searchParams.get('limit') || rows.length);
    return Response.json(rows.slice(offset, offset + limit));
  };
  process.env.CATALOG_SUPABASE_URL = snapshot.catalog.origin;
  process.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY = 'source-fixture';
  process.env.CATALOG_SUPABASE_PRODUCTS_BUCKET = snapshot.catalog.buckets.products;
  process.env.CATALOG_SUPABASE_TEMPLATES_BUCKET = snapshot.catalog.buckets.templates;
  process.env.NEXT_PUBLIC_SUPABASE_URL = origin;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'unified-fixture';

  const factory = await import('../../src/lib/catalog/factoryRepository.js');
  const { readFactoryOrder } = await import('../../src/lib/catalog/factoryOrderRepository.js');
  const { createCombinedFactoryPdf } = await import('../../src/lib/catalog/factoryPdf.js');
  const { createCatalogPdfBlob } = await import('../../src/lib/catalog/pdfCatalog.js');
  const { readProducts } = await import('../../src/lib/catalog/productsRepository.js');
  const { readSettings } = await import('../../src/lib/catalog/settingsRepository.js');
  const { getSupabaseConfig } = await import('../../src/lib/catalog/supabaseRest.js');
  const { authorizeCatalogUser, requireAuthorizedUser } = await import('../../src/lib/catalog/auth.js');

  async function render(source) {
    process.env.CATALOG_DATA_SOURCE = source;
    const [products, settings, order, clearance, clearanceSettings] = await Promise.all([
      factory.readFactoryProducts(), factory.readFactorySettings(), readFactoryOrder(), readProducts('handbag'), readSettings('handbag'),
    ]);
    const factoryPdf = await createCombinedFactoryPdf(products, { ...settings, catalogOrder: order }, {
      versionDate: '2026-12-11', allowOmissions: true, imageLoader: factory.readFactoryImage, testData: true,
    });
    const clearancePdf = await createCatalogPdfBlob(clearance, { ...clearanceSettings, catalogKey: 'handbag' });
    return {
      factoryProducts: products.length, clearanceProducts: clearance.length,
      factoryPages: describePdf(await PDFDocument.load(factoryPdf.bytes)),
      clearancePages: describePdf(await PDFDocument.load(await clearancePdf.arrayBuffer())),
    };
  }

  // Relative built-in template paths are resolved to the rehearsal source only.
  const servedFetch = globalThis.fetch;
  globalThis.fetch = (url, init) => servedFetch(String(url).startsWith('/') ? new URL(url, origin) : url, init);
  const source = await render('supabase');
  const target = await render('unified');
  assert.deepEqual(target, source);
  assert.equal(getSupabaseConfig().url, origin);
  assert.equal(getSupabaseConfig().productsBucket, 'catalog-product-images');

  const owner = plan.rows.catalog_staff.find(row => row.role === 'owner');
  const verified = { id: owner.user_id, email: owner.email, email_confirmed_at: '2026-12-11' };
  setFixtureUser(verified);
  assert.equal((await requireAuthorizedUser(new Request(origin + '/api/catalog/session'))).role, 'owner');
  await assert.rejects(authorizeCatalogUser({ ...verified, id: randomUUID() }), error => error.status === 403);
  await db.exec('begin; update public.catalog_staff set active=false;');
  try { await assert.rejects(authorizeCatalogUser(verified), error => error.status === 403); }
  finally { await db.exec('rollback'); }
  assert.deepEqual(await summarizeBusiness(), baseline);
  await db.exec(importSql);

  console.log(JSON.stringify({
    rehearsal: stage, objects: plan.files.length, fileBytes: plan.files.reduce((sum, file) => sum + file.size, 0),
    factoryStyles: target.factoryProducts, factoryPages: target.factoryPages.length,
    catalogLinks: target.factoryPages.flatMap(page => page.links).length, clearanceStyles: target.clearanceProducts,
    clearancePages: target.clearancePages.length, factoryLedgerEntries: plan.rows.factory_sku_ledger.length,
    archivedImagesAlreadyMissing: plan.missingArchivedReferences, sourcePdfPageContentMatches: true,
    ownerLoginByBusinessIdentity: true, businessHistoryUnchanged: true,
  }, null, 2));
} catch (error) {
  const message = String(error.message).split('\n')[0].slice(0, 250);
  console.error('Catalog rehearsal failed (' + (error.code || error.name) + '): ' + message);
  console.error(error.stack?.split('\n').find(line => line.includes('rehearse-consolidation.mjs:')) || '');
  process.exitCode = 1;
} finally {
  globalThis.fetch = oldFetch;
  await db.close();
}
