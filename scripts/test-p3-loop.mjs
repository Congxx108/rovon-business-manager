import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { register } from "node:module";
import { PGlite } from "@electric-sql/pglite";

// Part 1: Real Postgres migration + RLS + merge_customers inquiry rebinding via PGlite
const db = new PGlite();
try {
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;" +
    "create schema auth; create table auth.users (id uuid primary key);" +
    "create schema storage; create table storage.buckets (id text primary key, name text, public boolean," +
    "file_size_limit bigint, allowed_mime_types text[])",
  );
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const migrations = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  for (const name of migrations) {
    await db.exec(
      (await readFile(new URL(name, dir), "utf8")).replace(
        /^create extension if not exists pgcrypto;\s*/i,
        "",
      ),
    );
  }

  // Verify RLS is enabled and revoked from anon/authenticated on catalog_inquiries
  const rlsRow = (
    await db.query(
      "select relrowsecurity from pg_class where relname = 'catalog_inquiries' and relnamespace = 'public'::regnamespace",
    )
  ).rows[0];
  assert.equal(rlsRow?.relrowsecurity, true, "catalog_inquiries must have RLS enabled");

  const privs = (
    await db.query(
      "select has_table_privilege('anon', 'public.catalog_inquiries', 'SELECT') as anon_sel," +
      " has_table_privilege('authenticated', 'public.catalog_inquiries', 'SELECT') as auth_sel," +
      " has_table_privilege('service_role', 'public.catalog_inquiries', 'INSERT') as svc_ins",
    )
  ).rows[0];
  assert.equal(privs.anon_sel, false);
  assert.equal(privs.auth_sel, false);
  assert.equal(privs.svc_ins, true);

  // Create target + source customers, share link, and showroom inquiry linked to source
  const {
    rows: [target],
  } = await db.query(
    "insert into public.customers (name, contact, country, customer_key) " +
    "values ('Lagos Target', '+234 8099990001', '尼日利亚', public.customer_match_key('+234 8099990001','Lagos Target','尼日利亚')) returning id",
  );
  const {
    rows: [source],
  } = await db.query(
    "insert into public.customers (name, contact, country, customer_key) " +
    "values ('Lagos Dup', '08099990001', '尼日利亚', public.customer_match_key('08099990001','Lagos Dup','尼日利亚')) returning id",
  );
  const {
    rows: [share],
  } = await db.query(
    "insert into public.catalog_share_links (token, short_code, title, customer_label, customer_id, source, filters, currencies) " +
    "values ($1, 'SH1234', 'Travel Showroom', 'Lagos Dup', $2, 'filters', '{}'::jsonb, '{\"primary\":\"USD\",\"secondary\":\"CNY\"}'::jsonb) returning id",
    ["t".repeat(48), source.id],
  );
  const {
    rows: [inq],
  } = await db.query(
    "insert into public.catalog_inquiries (short_code, share_id, share_short_code, share_title, customer_id, customer_label, order_mode, destination, total_styles, total_pcs, items) " +
    "values ('INQ-7K4M', $1, 'SH1234', 'Travel Showroom', $2, 'Lagos Dup', 'oem', 'Lagos', 2, 120, '[{\"orderCode\":\"2001\",\"qty\":120}]'::jsonb) returning id",
    [share.id, source.id],
  );

  // Merge source -> target and verify catalog_inquiries rebinding
  const {
    rows: [merged],
  } = await db.query("select public.merge_customers($1, $2) as res", [source.id, target.id]);
  assert.equal(merged.res.mergedShares, 1);
  assert.equal(merged.res.mergedInquiries, 1);

  const inqAfter = (
    await db.query("select customer_id from public.catalog_inquiries where id = $1", [inq.id])
  ).rows[0];
  assert.equal(inqAfter.customer_id, target.id);

  // Verify get_showroom_sku_demand() SQL RPC aggregation + archived exclusion + service_role-only grant
  const prodUuidA = randomUUID();
  const prodUuidB = randomUUID();
  await db.query(
    "insert into public.catalog_inquiries (short_code, share_id, items, status) values " +
    "('INQ-DEM1', $1, $2::jsonb, 'new'), ('INQ-ARCH', $1, $3::jsonb, 'archived')",
    [
      share.id,
      JSON.stringify([
        { productId: prodUuidA, qty: 30 },
        { productId: prodUuidA, qty: 20 },
      ]),
      JSON.stringify([{ productId: prodUuidB, qty: 99 }]),
    ],
  );
  await db.query(
    "insert into public.catalog_share_views (share_id, event_type, product_id) values ($1, 'product_click', $2), ($1, 'product_click', $3)",
    [share.id, prodUuidA, prodUuidB],
  );
  const demandRow = (await db.query("select public.get_showroom_sku_demand() as d")).rows[0];
  assert.equal(demandRow.d.totalInquiries, 2, "must count non-archived inquiries only");
  assert.equal(demandRow.d.totalProductClicks, 2);
  const itemA = demandRow.d.items.find((x) => x.productId === prodUuidA);
  const itemB = demandRow.d.items.find((x) => x.productId === prodUuidB);
  assert.equal(itemA?.inquiryCount, 1, "duplicate lines in one inquiry count as 1 inquiry");
  assert.equal(itemA?.inquiryPcs, 50);
  assert.equal(itemA?.productClicks, 1);
  assert.equal(itemB?.inquiryCount, 0, "archived inquiry must not contribute to demand");
  assert.equal(itemB?.productClicks, 1);

  const rpcPrivs = (
    await db.query(
      "select has_function_privilege('anon', 'public.get_showroom_sku_demand()', 'EXECUTE') as anon_exec," +
      " has_function_privilege('authenticated', 'public.get_showroom_sku_demand()', 'EXECUTE') as auth_exec," +
      " has_function_privilege('service_role', 'public.get_showroom_sku_demand()', 'EXECUTE') as svc_exec",
    )
  ).rows[0];
  assert.equal(rpcPrivs.anon_exec, false);
  assert.equal(rpcPrivs.auth_exec, false);
  assert.equal(rpcPrivs.svc_exec, true);
} finally {
  await db.close();
}

// Part 2: Isolated local-store tests for catalogInquiryRepository + security scope + idempotency
const sandbox = await mkdtemp(path.join(tmpdir(), "rovon-p3-loop-"));
process.env.CATALOG_DATA_SOURCE = "local";
process.env.CATALOG_LOCAL_ROOT = sandbox;
register(new URL("./catalog/alias-loader.mjs", import.meta.url));

try {
  const { saveFactoryProduct, readFactorySettings, saveFactorySettings } = await import(
    "@/lib/catalog/factoryRepository"
  );
  const { createCatalogShare } = await import("@/lib/catalog/catalogShareRepository");
  const { resolveShareProducts, resolveShareProductsByIds } = await import("@/lib/catalog/catalogShareResolver");
  const {
    createCatalogInquiry,
    listCatalogInquiries,
    getCatalogInquiryById,
    updateCatalogInquiry,
    deleteCatalogInquiry,
    readShowroomSkuDemand,
  } = await import("@/lib/catalog/catalogInquiryRepository");
  const { buildShowroomConversionInsights } = await import("../src/lib/sku-analytics.ts");

  const initSettings = await readFactorySettings();
  const settings = await saveFactorySettings({ ...initSettings, exchangeRate: 7.2 });

  const factoryProd = await saveFactoryProduct({
    id: randomUUID(),
    businessLine: "factory",
    sku: "2001",
    title: "Internal Secret Name 2001",
    category: "travel",
    material: "pu",
    gender: "male",
    mainImage: "/uploads/test-2001.jpg",
    images: ["/uploads/test-2001.jpg"],
    colors: ["black", "brown"],
    variants: [{ name: "Standard", l: 45, h: 28, w: 22, priceCny: 72, weightKg: 1.1 }],
    listed: true,
  });

  const outOfScopeClearance = await saveFactoryProduct({
    id: randomUUID(),
    businessLine: "clearance",
    sku: "ROVON-001",
    title: "Clearance Bag Out Of Scope",
    mainImage: "/uploads/clr-1.jpg",
    images: ["/uploads/clr-1.jpg"],
    priceCny: 25,
    listed: true,
  });

  const share = await createCatalogShare(
    {
      title: "Travel Line Showroom",
      customerLabel: "Accra Buyer",
      source: "filters",
      filters: { businessLine: "factory", category: "travel" },
      currencies: { primary: "USD", secondary: "CNY" },
    },
    settings,
  );

  const resolved = await resolveShareProducts(share);
  assert.equal(resolved.products.length, 1);
  assert.equal(resolved.products[0].id, factoryProd.id);

  // Targeted resolver must also filter strictly by share scope without scanning all products
  const targeted = await resolveShareProductsByIds(share, [factoryProd.id, outOfScopeClearance.id]);
  assert.equal(targeted.products.length, 1);
  assert.equal(targeted.products[0].id, factoryProd.id);

  // Submit inquiry with valid product + injected out-of-scope product + tampered price
  const created = await createCatalogInquiry(
    share,
    {
      shortCode: "INQ-7K4M",
      orderMode: "oem",
      destination: "Accra, Ghana",
      waCode: "MAIN",
      items: [
        {
          productId: factoryProd.id,
          orderCode: "2001",
          qty: 50,
          colors: ["black", "invalid_color"],
          unitPricePrimary: 0.01, // must be ignored
          referenceCny: 1, // must be ignored
        },
        {
          productId: outOfScopeClearance.id,
          orderCode: "ROVON-001",
          qty: 100,
        },
      ],
    },
    resolved.products,
    resolved.settings,
    resolved.registry,
    resolved.currencyPlan,
  );

  assert.equal(created.shortCode, "INQ-7K4M");
  assert.equal(created.totalStyles, 1, "Out-of-scope clearance product must be stripped");
  assert.equal(created.totalPcs, 50);
  assert.equal(created.items[0].referenceCny, 72, "Must compute authoritative server CNY price");
  assert.equal(created.estCnyTotal, 3600);
  assert.deepEqual(created.items[0].colors, ["black"], "Invalid colors must be filtered out");
  assert.equal(created.orderMode, "oem");
  assert.equal(created.destination, "Accra, Ghana");

  // Idempotent update on duplicate tap with same shortCode + shareId
  const updatedTap = await createCatalogInquiry(
    share,
    {
      shortCode: "INQ-7K4M",
      orderMode: "oem",
      destination: "Accra, Ghana",
      items: [{ productId: factoryProd.id, orderCode: "2001", qty: 80, colors: ["black"] }],
    },
    resolved.products,
    resolved.settings,
    resolved.registry,
    resolved.currencyPlan,
  );
  assert.equal(updatedTap.id, created.id);
  assert.equal(updatedTap.totalPcs, 80);

  const bySearch = await listCatalogInquiries({ search: "#INQ-7K4M" });
  assert.equal(bySearch.length, 1);
  assert.equal(bySearch[0].totalPcs, 80);

  const byCode = await getCatalogInquiryById("INQ-7K4M");
  assert.equal(byCode?.id, created.id);

  // Demand aggregation & high-inquiry low-conversion SKU analytics
  const demand = await readShowroomSkuDemand();
  assert.equal(demand.totalInquiries, 1);
  assert.equal(demand.items.length, 1);
  assert.equal(demand.items[0].inquiryCount, 1);
  assert.equal(demand.items[0].inquiryPcs, 80);

  const conv = buildShowroomConversionInsights({
    products: [factoryProd, outOfScopeClearance],
    topSkus: [],
    demandItems: [
      { productId: factoryProd.id, inquiryCount: 3, inquiryPcs: 150, productClicks: 9, lastInquiryAt: "2026-12-14T00:00:00Z" },
      { productId: outOfScopeClearance.id, inquiryCount: 0, inquiryPcs: 0, productClicks: 4, lastInquiryAt: "" },
    ],
    totalInquiries: 3,
    totalProductClicks: 13,
  });
  assert.equal(conv.showroomSummary.zeroOrderInquiredCount, 1);
  assert.equal(conv.highInquiryLowConversionSkus.length, 2);
  assert.equal(conv.highInquiryLowConversionSkus[0].productId, factoryProd.id);
  assert.equal(conv.highInquiryLowConversionSkus[0].signal, "high_inquiry_zero_order");
  assert.equal(conv.highInquiryLowConversionSkus[1].signal, "high_clicks_no_inquiry");

  const quoted = await updateCatalogInquiry(created.id, { status: "quoted" });
  assert.equal(quoted.status, "quoted");
  await deleteCatalogInquiry(created.id);
  assert.equal((await listCatalogInquiries()).length, 0);

  console.log("P3 showroom inquiry loop + high-inquiry analytics + migration tests passed.");
} finally {
  await rm(sandbox, { recursive: true, force: true });
}
