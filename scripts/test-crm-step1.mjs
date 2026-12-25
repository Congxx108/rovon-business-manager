import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { register } from "node:module";
import { PGlite } from "@electric-sql/pglite";

// Part 1: Real Postgres PGlite tests for 20261225090000_crm_step1_live_metrics_contacts_inquiries.sql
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

  // 1. Verify privilege lockdown on new view & functions
  for (const fn of [
    "public.compute_customer_days_since_last_order(date,date)",
    "public.compute_customer_follow_priority(integer,numeric,date,text,date)",
    "public.compute_customer_follow_suggestion(text)",
    "public.customer_list_page(jsonb,text,integer,integer)",
    "public.update_customer_profile(uuid,text,text,text,date,text,date,text,text,text,text,text,text,jsonb,text)",
  ]) {
    const { rows: [p] } = await db.query(
      "select has_function_privilege('anon', $1, 'EXECUTE') as a, " +
        "has_function_privilege('authenticated', $1, 'EXECUTE') as u, " +
        "has_function_privilege('service_role', $1, 'EXECUTE') as s",
      [fn],
    );
    assert.deepEqual(p, { a: false, u: false, s: true }, `Privilege mismatch on ${fn}`);
  }
  const { rows: [viewPriv] } = await db.query(
    "select has_table_privilege('anon', 'public.customers_live', 'SELECT') as a, " +
      "has_table_privilege('authenticated', 'public.customers_live', 'SELECT') as u, " +
      "has_table_privilege('service_role', 'public.customers_live', 'SELECT') as s",
  );
  assert.deepEqual(viewPriv, { a: false, u: false, s: true }, "customers_live must be service_role only");

  // 2. Verify live aging (simulate stale stored fields on an old high-value customer)
  const oldDate = "2025-01-10";
  const { rows: [cOld] } = await db.query(
    "insert into public.customers (name, contact, country, customer_key, first_order_date, last_order_date, total_orders, total_quantity, total_sales_rmb, next_follow_date, default_buyer_name, remark) " +
      "values ('Lagos VIP', '+234 8011112222', '尼日利亚', public.customer_match_key('+234 8011112222','Lagos VIP','尼日利亚'), $1, $1, 2, 400, 35000, '2026-12-20', 'LAGOS STAR TRADING LTD', '老客户偏好PU大包') returning id",
    [oldDate],
  );
  // Corrupt stored static columns directly (bypassing nothing, just verifying live view ignores stale values)
  await db.exec("alter table public.customers disable trigger set_customers_derived_fields");
  await db.query(
    "update public.customers set days_since_last_order = 0, follow_priority = '近期已下单' where id = $1",
    [cOld.id],
  );
  await db.exec("alter table public.customers enable trigger set_customers_derived_fields");

  const { rows: [liveOld] } = await db.query(
    "select days_since_last_order, follow_priority from public.customers_live where id = $1",
    [cOld.id],
  );
  assert.ok(liveOld.days_since_last_order >= 120, `Expected live days >= 120, got ${liveOld.days_since_last_order}`);
  assert.equal(liveOld.follow_priority, "优先跟进");

  // 3. Verify '不再跟进' auto-clears reminder & excludes customer from due counts and active priorities
  const { rows: [cStopped] } = await db.query(
    "insert into public.customers (name, contact, country, customer_key, next_follow_date) " +
      "values ('Stopped Lead', '+233 200999888', '加纳', public.customer_match_key('+233 200999888','Stopped Lead','加纳'), '2026-12-01') returning id",
  );
  await db.query(
    "select public.save_customer_followup($1, '2026-12-24', 'WhatsApp', '常规跟进', '不再跟进', '客户已转行不做箱包', null, false)",
    [cStopped.id],
  );
  const { rows: [stoppedLive] } = await db.query(
    "select follow_priority, next_follow_date from public.customers_live where id = $1",
    [cStopped.id],
  );
  assert.equal(stoppedLive.follow_priority, "不再跟进");
  assert.equal(stoppedLive.next_follow_date, null);

  const { rows: [overview] } = await db.query(
    "select public.get_customer_overview_stats('2026-12-30') as s",
  );
  assert.equal(overview.s.counts.due, 1, "Only cOld should be in due count, not cStopped");
  assert.ok(overview.s.filterOptions.followPriorities.includes("优先跟进"));
  assert.ok(overview.s.filterOptions.followPriorities.includes("不再跟进"));

  const { rows: [dash] } = await db.query(
    "select public.business_dashboard_summary('2026-12-01', '2026-12-31', 'day', '2026-12-25') as d",
  );
  assert.equal(dash.d.dueToday, 1);

  // 4. Verify update_customer_profile: primary contact change anchors unlinked historical orders + rejects conflicts
  await db.query(
    "insert into public.orders (order_date, customer_id, customer_name, contact, country, product_line, quantity, sales_amount_rmb) " +
      "values ('2025-01-10', null, 'Lagos VIP', '+234 8011112222', '尼日利亚', '旅行包', 200, 18000)",
  );

  // Conflict check against cStopped's contact must throw clear error
  await assert.rejects(
    db.query(
      "select public.update_customer_profile($1, 'Lagos VIP', '+233 200999888', '尼日利亚', null, null, null, null, null, null, null, null, null, '[]'::jsonb, null)",
      [cOld.id],
    ),
    /Stopped Lead/,
  );

  // Valid contact change + secondary_contacts + shipping_warehouse
  const secondary = [
    { id: "sc-1", role: "采购", channel: "WhatsApp", value: "+234 8099887766", note: "采购经理 Musa" },
    { id: "sc-2", role: "国内货代", channel: "微信", value: "gz_huodai_88", note: "广州仓张生" },
  ];
  await db.query(
    "select public.update_customer_profile($1, 'Lagos VIP', '+234 8077776666', '尼日利亚', '2026-12-24', '已联系-有兴趣', '2026-12-28', '老客户偏好PU大包', 'LAGOS STAR TRADING LTD', 'Lagos Market Rd 12', 'USD', 'FOB', 'T/T', $2::jsonb, '广州三元里义乌通货代仓 唛头RV-88')",
    [cOld.id, JSON.stringify(secondary)],
  );

  // Unlinked historical order MUST still be found for cOld via anchored customer_id!
  const linkedOrders = (await db.query("select id, customer_id from public.find_customer_orders($1)", [cOld.id])).rows;
  assert.equal(linkedOrders.length, 1);
  assert.equal(linkedOrders[0].customer_id, cOld.id);

  // 5. Verify customer_list_page full-field search (warehouse / secondary contact / buyer name / remark) & multi-sort
  for (const term of ["义乌通货代", "8099887766", "LAGOS STAR", "偏好PU大包"]) {
    const { rows: [page] } = await db.query(
      "select public.customer_list_page($1::jsonb, 'sales_desc', 0, 20) as p",
      [JSON.stringify({ pattern: `%${term}%` })],
    );
    assert.equal(page.p.total, 1, `Full-field search failed for term: ${term}`);
    assert.equal(page.p.rows[0].id, cOld.id);
  }

  const { rows: [silentSort] } = await db.query(
    "select public.customer_list_page('{}'::jsonb, 'silent_desc', 0, 20) as p",
  );
  assert.equal(silentSort.p.rows[0].id, cOld.id);

  // 6. Verify customer_workspace includes linked #INQ showroom inquiries
  const { rows: [share] } = await db.query(
    "insert into public.catalog_share_links (token, short_code, title, customer_label, customer_id, source, filters, currencies) " +
      "values ($1, 'SH9001', '2026 Travel', 'Lagos VIP', $2, 'filters', '{}'::jsonb, '{\"primary\":\"USD\"}'::jsonb) returning id",
    ["a".repeat(48), cOld.id],
  );
  await db.query(
    "insert into public.catalog_inquiries (short_code, share_id, share_short_code, share_title, customer_id, customer_label, order_mode, destination, total_styles, total_pcs, est_primary_total, items) " +
      "values ('INQ-9M2K', $1, 'SH9001', '2026 Travel', $2, 'Lagos VIP', 'ready_stock', 'Lagos', 2, 150, 1200, '[{\"orderCode\":\"2001\",\"qty\":150}]'::jsonb)",
    [share.id, cOld.id],
  );
  await db.exec("set role service_role");
  const { rows: [ws] } = await db.query("select public.customer_workspace($1) as w", [cOld.id]);
  await db.exec("reset role");
  assert.equal(ws.w.customer.follow_priority, "优先跟进");
  assert.equal(ws.w.inquiries.length, 1);
  assert.equal(ws.w.inquiries[0].short_code, "INQ-9M2K");

  // 7. Verify merge_customers preserves secondary_contacts, distinct primary contact, and shipping_warehouse
  const { rows: [cDup] } = await db.query(
    "insert into public.customers (name, contact, country, customer_key, shipping_warehouse, secondary_contacts) " +
      "values ('Lagos Backup', '+234 8055554444', '尼日利亚', public.customer_match_key('+234 8055554444','Lagos Backup','尼日利亚'), '白沟直发顺达仓库', $1::jsonb) returning id",
    [JSON.stringify([{ id: "d1", role: "财务", channel: "电话", value: "+234 8012312312", note: "财务号" }])],
  );
  await db.query("select public.merge_customers($1, $2)", [cDup.id, cOld.id]);
  const { rows: [afterMerge] } = await db.query(
    "select shipping_warehouse, secondary_contacts from public.customers where id = $1",
    [cOld.id],
  );
  assert.match(afterMerge.shipping_warehouse, /义乌通货代/);
  assert.match(afterMerge.shipping_warehouse, /白沟直发顺达仓库/);
  const mergedValues = afterMerge.secondary_contacts.map((x) => x.value);
  assert.ok(mergedValues.includes("+234 8099887766"));
  assert.ok(mergedValues.includes("+234 8012312312"));
  assert.ok(mergedValues.includes("+234 8055554444"), "Distinct source primary contact must be preserved in secondary_contacts");

  console.log("PASS PGlite Step 1 CRM: live aging, stop-follow exclusion, safe contact edit, full search/sort, #INQ workspace, and merge preservation");
} finally {
  await db.close();
}

// Part 2: Application-layer helper unit checks
register(
  "data:text/javascript," +
    encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    try { return await next(specifier, context); }
    catch (e) {
      if (specifier.startsWith(".") && !specifier.endsWith(".ts") && !specifier.endsWith(".js")) {
        return next(specifier + ".ts", context);
      }
      throw e;
    }
  }
`),
);

const {
  computeAverageRepurchaseCycleDays,
  formatSecondaryContactsSummary,
  hydrateCustomerLiveMetrics,
  normalizeSecondaryContacts,
} = await import("../src/lib/followups.ts");

const aged = hydrateCustomerLiveMetrics(
  {
    total_orders: 3,
    total_sales_rmb: 25000,
    last_order_date: "2026-08-01",
    last_follow_result: "已联系-有兴趣",
    days_since_last_order: 0,
    follow_priority: "近期已下单",
  },
  "2026-12-25",
);
assert.equal(aged.days_since_last_order, 146);
assert.equal(aged.follow_priority, "优先跟进");

const stopped = hydrateCustomerLiveMetrics(
  {
    total_orders: 3,
    total_sales_rmb: 25000,
    last_order_date: "2026-08-01",
    last_follow_result: "不再跟进",
  },
  "2026-12-25",
);
assert.equal(stopped.follow_priority, "不再跟进");

assert.equal(computeAverageRepurchaseCycleDays("2026-01-01", "2026-04-01", 4), 30);
assert.equal(computeAverageRepurchaseCycleDays("2026-01-01", "2026-01-01", 2), null);
assert.equal(computeAverageRepurchaseCycleDays("2026-01-01", "2026-04-01", 1), null);

const cleaned = normalizeSecondaryContacts([
  { role: "采购", channel: "WhatsApp", value: " +234 80111 ", note: "Ahmed" },
  { role: "重复", channel: "WhatsApp", value: "+234 80111" },
  { role: "空值", channel: "微信", value: "   " },
]);
assert.equal(cleaned.length, 1);
assert.equal(formatSecondaryContactsSummary(cleaned), "采购/WhatsApp: +234 80111 (Ahmed)");
assert.ok(randomUUID());

console.log("PASS App layer Step 1 CRM helpers");
