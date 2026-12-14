import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { register } from "node:module";
import { PGlite } from "@electric-sql/pglite";

// Part 1: Real Postgres migration + merge_customers + clearance trigger tests via PGlite
const db = new PGlite();
try {
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;" +
    "create schema auth; create table auth.users (id uuid primary key);" +
    "create schema storage; create table storage.buckets (id text primary key, name text, public boolean," +
    "file_size_limit bigint, allowed_mime_types text[])",
  );
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const migrations = (await readdir(dir)).filter(name => name.endsWith(".sql")).sort();
  const newMigrationName = "20261214120000_clearance_business_line_and_customer_merge.sql";

  // Run all migrations BEFORE the new one, seed a legacy clearance row in public.products, then run the new one!
  for (const name of migrations) {
    if (name === newMigrationName) {
      // Seed active factory numbering taxonomy (like production) BEFORE running migration
      await db.query(
        "insert into public.catalog_settings (id, settings) values ('factory:taxonomy', $1::jsonb) " +
        "on conflict (id) do update set settings = excluded.settings",
        [JSON.stringify({
          registry: {
            categories: [{ key: "travel", zh: "旅行包", en: "Travel Bags", active: true, skuPrefix: "TR", skuRanges: [2], skuActiveRange: 2 }],
            materials: [{ key: "pu", zh: "PU 仿皮", en: "PU Leather", active: true }],
          },
        })],
      );
      await db.query(
        "insert into public.products (product_code, title, image_path, image_url, price_rmb, manual_order) " +
        "values ('ROVON-001', '黑金尾货托特', 'products/ROVON-001/main.jpg', 'https://example.supabase.co/storage/v1/object/public/catalog-product-images/products/ROVON-001/main.jpg', 28.50, 1)",
      );
      await db.query(
        "insert into public.products (product_code, title, image_path, image_url, price_rmb, deleted_at) " +
        "values ('ROVON-999', '已删尾货', 'products/ROVON-999/main.jpg', 'https://example.supabase.co/storage/v1/object/public/catalog-product-images/products/ROVON-999/main.jpg', 19.00, now())",
      );
    }
    await db.exec((await readFile(new URL(name, dir), "utf8")).replace(/^create extension if not exists pgcrypto;\s*/i, ""));
  }

  // Verify idempotent migration copied ONLY active legacy clearance row without touching deleted rows.
  const migrated = (await db.query("select sku, business_line, category, material, listed, data from public.factory_products")).rows;
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].sku, "ROVON-001");
  assert.equal(migrated[0].business_line, "clearance");
  assert.equal(migrated[0].category, "clearance");
  assert.equal(migrated[0].material, "clearance");
  assert.equal(migrated[0].data.variants[0].priceCny, 28.5);

  // Verify factory taxonomy updates are NOT blocked by clearance rows.
  await db.query(
    "insert into public.catalog_settings (id, settings) values ('factory:taxonomy', $1::jsonb) " +
    "on conflict (id) do update set settings = excluded.settings",
    [JSON.stringify({
      registry: {
        categories: [{ key: "travel", zh: "旅行包", en: "Travel Bags", active: true }],
        materials: [{ key: "pu", zh: "PU 仿皮", en: "PU Leather", active: true }],
      },
    })],
  );

  // Verify factory row still enforces factory taxonomy while clearance row bypasses it.
  await assert.rejects(
    db.query(
      "insert into public.factory_products (business_line, sku, category, material, listed, data) " +
      "values ('factory', 'F-BAD', 'unknown_cat', 'pu', true, '{\"variants\":[{}]}'::jsonb)",
    ),
    /Factory category is missing or inactive/,
  );

  // Verify merge_customers transactional RPC
  const { rows: [target] } = await db.query(
    "insert into public.customers (name, contact, country, customer_key, remark, next_follow_date) " +
    "values ('Ahmed Main', '+234 8012345678', '尼日利亚', public.customer_match_key('+234 8012345678','Ahmed Main','尼日利亚'), '主备注', '2026-12-20') returning id",
  );
  const { rows: [source] } = await db.query(
    "insert into public.customers (name, contact, country, customer_key, remark, next_follow_date) " +
    "values ('Ahmed Dup', '08012345678', '尼日利亚', public.customer_match_key('08012345678','Ahmed Dup','尼日利亚'), '旧号备注', '2026-12-16') returning id",
  );
  // One order linked to target, one order linked to source, one unlinked order matching source key
  await db.query(
    "insert into public.orders (order_date, customer_id, customer_name, contact, country, product_line, quantity, sales_amount_rmb) " +
    "values ('2026-12-01', $1, 'Ahmed Main', '+234 8012345678', '尼日利亚', '男包', 50, 5000)",
    [target.id],
  );
  await db.query(
    "insert into public.orders (order_date, customer_id, customer_name, contact, country, product_line, quantity, sales_amount_rmb) " +
    "values ('2026-12-05', $1, 'Ahmed Dup', '08012345678', '尼日利亚', '女包', 30, 3000)",
    [source.id],
  );
  await db.query(
    "insert into public.orders (order_date, customer_id, customer_name, contact, country, product_line, quantity, sales_amount_rmb) " +
    "values ('2026-12-08', null, 'Ahmed Dup', '08012345678', '尼日利亚', '女包', 20, 2000)",
  );
  await db.query(
    "insert into public.customer_followups (customer_id, follow_date, channel, action_type, result, summary) " +
    "values ($1, '2026-12-09', 'WhatsApp', '常规跟进', '有兴趣', '旧记录跟进')",
    [source.id],
  );
  await db.query(
    "insert into public.catalog_share_links (token, short_code, title, customer_label, customer_id) " +
    "values ($1, 'ABC12345', 'Catalog', 'Ahmed Dup', $2)",
    ["t".repeat(40), source.id],
  );

  // Verify anon/authenticated cannot call merge_customers
  const { rows: [priv] } = await db.query(
    "select has_function_privilege('anon', 'public.merge_customers(uuid,uuid)', 'execute') as a, " +
    "has_function_privilege('authenticated', 'public.merge_customers(uuid,uuid)', 'execute') as u, " +
    "has_function_privilege('service_role', 'public.merge_customers(uuid,uuid)', 'execute') as s",
  );
  assert.deepEqual(priv, { a: false, u: false, s: true });

  const { rows: [mergeRes] } = await db.query(
    "select public.merge_customers($1, $2) as res",
    [source.id, target.id],
  );
  assert.equal(mergeRes.res.mergedOrders, 2);
  assert.equal(mergeRes.res.mergedFollowups, 1);
  assert.equal(mergeRes.res.mergedShares, 1);

  const remainingCustomers = (await db.query("select id, total_orders, total_quantity, total_sales_rmb, next_follow_date::text, remark from public.customers")).rows;
  assert.equal(remainingCustomers.length, 1);
  assert.equal(remainingCustomers[0].id, target.id);
  assert.equal(remainingCustomers[0].total_orders, 3);
  assert.equal(remainingCustomers[0].total_quantity, 100);
  assert.equal(Number(remainingCustomers[0].total_sales_rmb), 10000);
  assert.equal(remainingCustomers[0].next_follow_date, "2026-12-16");
  assert.match(remainingCustomers[0].remark, /主备注/);
  assert.match(remainingCustomers[0].remark, /旧号备注/);

  // Re-running full refresh must NOT resurrect deleted source customer!
  await db.exec("select public.refresh_customers_from_orders()");
  const afterRefresh = (await db.query("select id, total_orders from public.customers")).rows;
  assert.deepEqual(afterRefresh, [{ id: target.id, total_orders: 3 }]);
  console.log("PASS PGlite: clearance migration, taxonomy isolation, and transactional merge_customers");
} finally {
  await db.close();
}

// Part 2: Application-layer clearance businessLine + showroom share resolution test
const tempRoot = await mkdtemp(path.join(tmpdir(), "rovon-p0-p1-"));
process.env.CATALOG_DATA_SOURCE = "local";
process.env.CATALOG_LOCAL_ROOT = tempRoot;
register(new URL("./catalog/alias-loader.mjs", import.meta.url));

try {
  const { saveFactoryProduct, readFactoryProducts, readFactorySettings, saveFactorySettings } = await import("../src/lib/catalog/factoryRepository.js");
  const { selectCatalogProducts, catalogIssuesForItems } = await import("../src/lib/catalog/factoryCatalog.js");
  const { listedFactoryProducts } = await import("../src/lib/catalog/factoryAnalytics.js");
  const { buildPublicSharePayload } = await import("../src/lib/catalog/catalogShareResolver.js");

  const initialSettings = await readFactorySettings();
  await saveFactorySettings({ ...initialSettings, exchangeRate: 7.2 });

  // Save a factory product & two clearance products
  const factoryProd = await saveFactoryProduct({
    businessLine: "factory",
    sku: "2001",
    title: "常规工厂男包",
    category: "travel",
    material: "pu",
    gender: "male",
    images: ["/uploads/factory-1.jpg"],
    mainImage: "/uploads/factory-1.jpg",
    variants: [{ name: "Standard", l: 45, h: 28, w: 20, priceCny: 68, weightKg: 0.9, image: "" }],
    colors: ["black"],
    listed: true,
  });

  const c1 = await saveFactoryProduct({
    businessLine: "clearance",
    sku: "",
    title: "清仓女包A",
    images: ["/uploads/clearance-1.jpg"],
    mainImage: "/uploads/clearance-1.jpg",
    priceCny: 25,
    stockQty: 120,
    listed: true,
  });
  const c2 = await saveFactoryProduct({
    businessLine: "clearance",
    sku: "",
    title: "清仓女包B",
    images: ["/uploads/clearance-2.jpg"],
    mainImage: "/uploads/clearance-2.jpg",
    priceCny: 32,
    stockQty: null,
    listed: true,
  });

  assert.equal(c1.sku, "ROVON-001");
  assert.equal(c2.sku, "ROVON-002");
  assert.equal(c1.businessLine, "clearance");
  assert.equal(c1.stockQty, 120);

  const all = await readFactoryProducts();
  assert.equal(all.length, 3);

  // Factory analytics & default factory catalog MUST exclude clearance items!
  assert.deepEqual(listedFactoryProducts(all).map(p => p.id), [factoryProd.id]);
  assert.deepEqual(selectCatalogProducts(all, {}).map(p => p.id), [factoryProd.id]);

  // Clearance filter MUST return only clearance items and support price bounds!
  assert.deepEqual(
    selectCatalogProducts(all, { businessLine: "clearance" }).map(p => p.sku).sort(),
    ["ROVON-001", "ROVON-002"],
  );
  assert.deepEqual(
    selectCatalogProducts(all, { businessLine: "clearance", priceMin: 30 }).map(p => p.sku),
    ["ROVON-002"],
  );

  // Clearance share resolves cleanly into public showroom payload (never exposing internal title!)
  const payload = await buildPublicSharePayload({
    token: "x".repeat(40),
    shortCode: "CLR12345",
    title: "ROVON Clearance Stock",
    customerLabel: "Clearance Buyer",
    source: "filters",
    filters: { businessLine: "clearance" },
    currencies: { primary: "USD", secondary: "CNY" },
    showSecondaryCurrency: true,
    watermarkEnabled: true,
    allowPdfDownload: false,
  });
  assert.equal(payload.products.length, 2);
  assert.equal(payload.categories.length, 1);
  assert.equal(payload.categories[0].key, "clearance");
  assert.equal(payload.products.every(p => !("title" in p)), true);
  assert.equal(payload.products.find(p => p.sku === "ROVON-001").stockQty, 120);

  // Clearance issues check uses lightweight rules (no factory SKU ledger or material errors)
  const issues = catalogIssuesForItems([c1, c2], { exchangeRate: 7.2, colors: [] });
  assert.equal(issues.errors.length, 0);

  console.log("PASS App layer: clearance businessLine numbering, isolation, and showroom share resolution");
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
