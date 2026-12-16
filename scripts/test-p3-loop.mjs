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

  // Exercise the production functions with real tables, triggers and grants.
  const rows = Array.from({ length: 20 }, (_, i) => ({
    id: i ? randomUUID() : prodUuidA, businessLine: 'clearance', category: 'clearance',
    mainImage: '/uploads/' + i + '.jpg', variants: [{ priceCny: 30 }], listed: true,
  }));
  await db.query('update catalog_share_links set max_views=1 where id=$1', [share.id]);
  await db.exec("set role service_role");
  const batch = async () => (await db.query("select id,sku from public.insert_clearance_batch($1)",[JSON.stringify(rows)])).rows;
  const first = await batch();
  assert.equal(new Set(first.map(row => row.sku)).size,20);
  assert.deepEqual(await batch(),first);
  const take = async () => (await db.query("select public.record_catalog_view($1,$2,'{}','') ok",[share.id,randomUUID()])).rows[0].ok;
  assert.deepEqual(await Promise.all([take(),take()]),[true,false]);
  assert.equal((await db.query("select count(*)::int n from public.catalog_share_views where share_id=$1 and event_type='view'",[share.id])).rows[0].n,1);
  const workspace = (await db.query("select public.customer_workspace($1) w",[target.id])).rows[0].w;
  assert.equal(workspace.customer.id,target.id);
  assert.equal(workspace.shares[0].view_count,1);
  const result = (await db.query("select public.catalog_sales_dashboard(current_date,60) d")).rows[0].d;
  assert.equal(result.products.length,1);
  assert.equal(result.products[0].id,prodUuidA);
  const order = {order_no:null,order_date:'2026-12-16',customer_name:'Test',country:'Test',product_line:'其他',
    quantity:2,sales_amount_rmb:60,order_status:'已成交',payment_status:'已付全款',deposit_amount_rmb:0,
    payment_currency:'RMB',rmb_payment_method:'微信',shipping_status:'未发货',is_refund_or_cancelled:false};
  const orderLines = [1,2].map(suffix=>({product_line:'其他',quantity:1,sales_amount_rmb:30,sort_order:suffix,
    catalog_snapshot:{productId:prodUuidA,catalogSku:'ROVON-001',orderCode:'ROVON-001-'+suffix,suffix,
      category:'其他',categoryEnglish:'Other',title:'Test',referenceCny:30,specification:'Test'}}));
  const submission = randomUUID();
  const save = async inquiry => (await db.query("select public.save_order_workspace(null,null,$1,$2,true,$3,null,null,$4,$5) o",
    [JSON.stringify(order),JSON.stringify(orderLines),target.id,inquiry,submission])).rows[0].o;
  await assert.rejects(save(randomUUID()),/来源询盘/);
  const saved = await save(inq.id);
  assert.equal((await save(inq.id)).id, saved.id);
  const refreshed = (await db.query("select public.customer_workspace($1) w",[target.id])).rows[0].w;
  assert.equal(refreshed.customer.total_orders,1);
  assert.equal(refreshed.items.length,2);
  assert.equal(refreshed.orders[0].id,saved.id);
  const filtered = (await db.query("select public.order_list_page($1,0,50,array['未发货']) x",[JSON.stringify({pattern:'%Test%',pendingShipping:'1'})])).rows[0].x;
  assert.equal(filtered.total,1);
  assert.deepEqual(filtered.repeatIds,[]);
  const after = (await db.query("select public.catalog_sales_dashboard(current_date,60) d")).rows[0].d;
  assert.equal(after.sales[0].orderCount,1);
  assert.equal(after.sales[0].totalQty,2);
  await db.exec("reset role");
  for (const name of ['order_list_page(jsonb,integer,integer,text[])','save_inquiry_pi(uuid,integer,text,text,date,uuid,uuid,jsonb,uuid,uuid)','save_order_workspace(uuid,timestamptz,jsonb,jsonb,boolean,uuid,uuid,integer,uuid,uuid)','insert_clearance_batch(jsonb)','customer_workspace(uuid)','catalog_sales_dashboard(date,integer)','record_catalog_view(uuid,uuid,jsonb,text)']) {
    const priv = (await db.query("select has_function_privilege('anon',$1,'execute') or has_function_privilege('authenticated',$1,'execute') as exposed",[name])).rows[0];
    assert.equal(priv.exposed,false);
  }
} finally {
  await db.close();
}

// Part 2: Isolated local-store tests for catalogInquiryRepository + security scope + idempotency
const sandbox = await mkdtemp(path.join(tmpdir(), "rovon-p3-loop-"));
process.env.CATALOG_DATA_SOURCE = "local";
process.env.CATALOG_LOCAL_ROOT = sandbox;
register(new URL("./catalog/alias-loader.mjs", import.meta.url));

try {
  const { uploadClearanceBatch } = await import("@/lib/catalog/clearanceUpload");
  const jobs = Array.from({length:20},(_,i)=>({id: randomUUID(), file:{size: i===0 ? 3000000 : 100000, i}}));
  let batches=0, writes=0;
  const upload = async files => {
    assert.ok(files.length <= 5 && files.reduce((sum,f)=>sum+f.size,0) <= 3500000);
    batches++;
    return files.map(f=>f.i===7?{error:'retry'}:{url:'image-'+f.i});
  };
  const paused = await uploadClearanceBatch(jobs,async f=>f,upload,async rows=>{writes++;return rows;},()=>{});
  assert.equal(batches,4);
  assert.equal(writes,1);
  assert.equal(paused.failed[0].job.file.i,7);
  assert.deepEqual(paused.saved.map(r=>r.id),jobs.filter(j=>j.file.i!==7).map(j=>j.id));
  const retry = await uploadClearanceBatch([jobs[1]],async()=>assert.fail(),upload,async rows=>rows,()=>{});
  assert.equal(retry.saved[0].image,'image-1');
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
  const { buildShowroomConversionInsights, salesByProduct, buildFactorySalesInsights } = await import("../src/lib/sku-analytics.ts");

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

  const lines = Array.from({length:31},(_,i)=>({
    order_id:String(i),order_date:'2026-12-01',quantity:1,sales_amount_rmb:100-i,
    catalog_snapshot:{productId:String(i), catalogSku:'S'+i,orderCode:'S'+i}
  }));
  const ranked = buildFactorySalesInsights({items:lines,products:[],todayYmd:'2026-12-16'});
  assert.equal(ranked.topSkus.some(s=>s.productId==='30'),false);
  const allSales = salesByProduct([...lines,lines[30]]);
  const tail = buildShowroomConversionInsights({products:[{id:'30',listed:true}],sales:allSales,
    demandItems:[{productId:'30',inquiryCount:1}],totalInquiries:1,totalProductClicks:0});
  assert.equal(tail.highInquiryLowConversionSkus[0].orderCount,1);
  assert.equal(tail.highInquiryLowConversionSkus[0].soldQty,2);
  const conv = buildShowroomConversionInsights({
    products: [factoryProd, outOfScopeClearance],
    sales: [],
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
