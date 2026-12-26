import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { register } from "node:module";
import { PGlite } from "@electric-sql/pglite";

// Part 1: Real Postgres PGlite tests for 20261225120000_crm_step2_pipeline_radar_tags_risk.sql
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

  // 1. Privilege lockdown on Step 2 RPCs & helper functions
  for (const fn of [
    "public.pipeline_stage_rank(text)",
    "public.advance_customer_pipeline_stage(uuid,text)",
    "public.update_customer_crm_fields(uuid,text,text,text,text,text[],boolean,boolean)",
    "public.get_buyer_intent_radar(integer,integer)",
    "public.trg_advance_stage_on_share()",
    "public.trg_advance_stage_on_pi()",
    "public.trg_advance_stage_on_inquiry()",
  ]) {
    const { rows: [p] } = await db.query(
      "select has_function_privilege('anon', $1, 'EXECUTE') as a, " +
        "has_function_privilege('authenticated', $1, 'EXECUTE') as u, " +
        "has_function_privilege('service_role', $1, 'EXECUTE') as s",
      [fn],
    );
    assert.deepEqual(p, { a: false, u: false, s: true }, `Privilege mismatch on ${fn}`);
  }

  // 2. Auto pipeline progression: 新线索 -> share -> 已发画册 -> PI -> 报价/已发PI -> manual 待付定金 (never downgraded by another share) -> order -> 已成交
  const { rows: [lead] } = await db.query(
    "insert into public.customers (name, contact, country, customer_key) " +
      "values ('Accra Buyer', '+233 501112222', '加纳', public.customer_match_key('+233 501112222','Accra Buyer','加纳')) returning id, pipeline_stage",
  );
  assert.equal(lead.pipeline_stage, "新线索");

  // Creating a customer share advances 新线索 -> 已发画册
  const { rows: [share1] } = await db.query(
    "insert into public.catalog_share_links (token, short_code, title, customer_label, customer_id, source, filters, currencies) " +
      "values ($1, 'SH2001', '2026 Hot Bags', 'Accra Buyer', $2, 'filters', '{}'::jsonb, '{\"primary\":\"USD\"}'::jsonb) returning id",
    ["b".repeat(48), lead.id],
  );
  let cur = (await db.query("select pipeline_stage from public.customers where id = $1", [lead.id])).rows[0];
  assert.equal(cur.pipeline_stage, "已发画册");

  // Creating a PI advances 已发画册 -> 报价/已发PI
  await db.query(
    "insert into public.trade_documents (document_type, document_no, document_date, status, customer_id, data) " +
      "values ('pi', 'PI-202612-001', '2026-12-25', 'draft', $1, '{}'::jsonb)",
    [lead.id],
  );
  cur = (await db.query("select pipeline_stage from public.customers where id = $1", [lead.id])).rows[0];
  assert.equal(cur.pipeline_stage, "报价/已发PI");

  // Manually move to 待付定金 + set tags, lead_source, wa_channel via update_customer_crm_fields
  await db.query(
    "select public.update_customer_crm_fields($1, '待付定金', null, 'Facebook', 'WA2', array['大批发商', '旅行包', '旅行包', '  '], true, true)",
    [lead.id],
  );
  cur = (await db.query("select pipeline_stage, lead_source, wa_channel, tags from public.customers where id = $1", [lead.id])).rows[0];
  assert.equal(cur.pipeline_stage, "待付定金");
  assert.equal(cur.lead_source, "Facebook");
  assert.equal(cur.wa_channel, "WA2");
  assert.deepEqual(cur.tags.sort(), ["大批发商", "旅行包"].sort());

  // Creating another share MUST NOT downgrade 待付定金 back to 已发画册
  await db.query(
    "insert into public.catalog_share_links (token, short_code, title, customer_label, customer_id, source, filters, currencies) " +
      "values ($1, 'SH2002', '2026 New Arrival', 'Accra Buyer', $2, 'filters', '{}'::jsonb, '{\"primary\":\"USD\"}'::jsonb)",
    ["c".repeat(48), lead.id],
  );
  cur = (await db.query("select pipeline_stage from public.customers where id = $1", [lead.id])).rows[0];
  assert.equal(cur.pipeline_stage, "待付定金", "Share trigger must be forward-only");

  // 3. Buyer Intent Radar surfaces Accra Buyer (viewed share + clicked SKU + submitted #INQ), and excludes ordered/stopped leads
  await db.query(
    "insert into public.catalog_share_views (share_id, event_type, product_sku, created_at) values " +
      "($1, 'view', null, now() - interval '2 hours'), " +
      "($1, 'product_click', 'RV-2001', now() - interval '1 hour'), " +
      "($1, 'whatsapp_inquiry', 'RV-2002', now() - interval '30 minutes')",
    [share1.id],
  );
  await db.query(
    "insert into public.catalog_inquiries (short_code, share_id, share_short_code, share_title, customer_id, customer_label, order_mode, destination, total_styles, total_pcs, est_primary_total, items) " +
      "values ('INQ-RADAR1', $1, 'SH2001', '2026 Hot Bags', $2, 'Accra Buyer', 'ready_stock', 'Accra', 1, 100, 900, '[{\"orderCode\":\"RV-2003\",\"qty\":100}]'::jsonb)",
    [share1.id, lead.id],
  );

  // Lost lead should NOT appear in radar even if share was viewed
  const { rows: [lostLead] } = await db.query(
    "insert into public.customers (name, contact, country, customer_key) " +
      "values ('Lost Buyer', '+233 509998888', '加纳', public.customer_match_key('+233 509998888','Lost Buyer','加纳')) returning id",
  );
  await db.query(
    "select public.update_customer_crm_fields($1, '暂缓/丢单', '价格偏高', 'TikTok', 'WA3', array['价格敏感'], true, true)",
    [lostLead.id],
  );
  const { rows: [lostShare] } = await db.query(
    "insert into public.catalog_share_links (token, short_code, title, customer_label, customer_id, source, filters, currencies) " +
      "values ($1, 'SH2003', 'Old Share', 'Lost Buyer', $2, 'filters', '{}'::jsonb, '{\"primary\":\"USD\"}'::jsonb) returning id",
    ["d".repeat(48), lostLead.id],
  );
  await db.query(
    "insert into public.catalog_share_views (share_id, event_type, product_sku, created_at) values ($1, 'view', null, now() - interval '1 hour')",
    [lostShare.id],
  );
  // Creating a share must NOT revive a 暂缓/丢单 customer
  const lostAfterShare = (await db.query("select pipeline_stage, lost_reason from public.customers where id = $1", [lostLead.id])).rows[0];
  assert.equal(lostAfterShare.pipeline_stage, "暂缓/丢单");
  assert.equal(lostAfterShare.lost_reason, "价格偏高");

  const { rows: [radarRes] } = await db.query("select public.get_buyer_intent_radar(72, 10) as r");
  assert.equal(radarRes.r.length, 1);
  assert.equal(radarRes.r[0].customerId, lead.id);
  assert.equal(radarRes.r[0].inquiryCount, 1);
  assert.equal(radarRes.r[0].clickCount, 1);
  assert.equal(radarRes.r[0].waClickCount, 1);
  assert.equal(radarRes.r[0].waChannel, "WA2");
  assert.ok(radarRes.r[0].topSkus.includes("RV-2001"));
  assert.ok(radarRes.r[0].topSkus.includes("RV-2003"));

  // 4. Financial risk aggregation in customers_live + unpaid_desc sort + filter by tag/waChannel/riskOnly
  // Place two orders for Accra Buyer: one shipped-unpaid order (adjusted post-ship) and one paid pending-ship order
  const { rows: [ord1] } = await db.query(
    "insert into public.orders (order_date, customer_id, customer_name, contact, country, product_line, quantity, sales_amount_rmb, payment_status, deposit_amount_rmb, shipping_status) " +
      "values ('2026-12-20', $1, 'Accra Buyer', '+233 501112222', '加纳', '旅行包', 100, 10000, '已付全款', 0, '未发货') returning id",
    [lead.id],
  );
  await db.query("select confirm_order_shipment($1,gen_random_uuid(),'crm-test',jsonb_build_object('shipped_date',least(current_date,date '2026-12-20')),null)",[ord1.id]);
  await db.query(
    "update public.orders set payment_status = '定金', deposit_amount_rmb = 3000 where id = $1",
    [ord1.id],
  );
  await db.query(
    "insert into public.orders (order_date, customer_id, customer_name, contact, country, product_line, quantity, sales_amount_rmb, payment_status, deposit_amount_rmb, shipping_status) " +
      "values ('2026-12-21', $1, 'Accra Buyer', '+233 501112222', '加纳', '旅行包', 50, 5000, '已付全款', 0, '备货中')",
    [lead.id],
  );
  assert.ok(ord1.id);
  await db.query("select public.refresh_customer_stats_for_keys(null, array[$1::uuid])", [lead.id]);

  const { rows: [liveLead] } = await db.query(
    "select pipeline_stage, unpaid_balance_rmb, shipped_unpaid_rmb, shipped_unpaid_count, pending_ship_count, avg_order_value_rmb from public.customers_live where id = $1",
    [lead.id],
  );
  assert.equal(liveLead.pipeline_stage, "已成交", "Order must auto-transition customer to 已成交");
  assert.equal(Number(liveLead.unpaid_balance_rmb), 7000);
  assert.equal(Number(liveLead.shipped_unpaid_rmb), 7000);
  assert.equal(liveLead.shipped_unpaid_count, 1);
  assert.equal(liveLead.pending_ship_count, 1);
  assert.equal(Number(liveLead.avg_order_value_rmb), 7500);

  // Filter & sort checks via customer_list_page
  const { rows: [byTag] } = await db.query(
    "select public.customer_list_page($1::jsonb, 'unpaid_desc', 0, 20) as p",
    [JSON.stringify({ tag: "大批发商", waChannel: "WA2", riskOnly: "shipped_unpaid" })],
  );
  assert.equal(byTag.p.total, 1);
  assert.equal(byTag.p.rows[0].id, lead.id);

  // Overview stats exposes unpaid/shippedUnpaid counts, pipelineCounts, tags, leadSources, waChannels
  const { rows: [ov] } = await db.query("select public.get_customer_overview_stats('2026-12-31') as s");
  assert.equal(ov.s.counts.unpaid, 1);
  assert.equal(ov.s.counts.shippedUnpaid, 1);
  assert.equal(ov.s.pipelineCounts["已成交"], 1);
  assert.equal(ov.s.pipelineCounts["暂缓/丢单"], 1);
  assert.ok(ov.s.filterOptions.tags.includes("大批发商"));
  assert.ok(ov.s.filterOptions.waChannels.includes("WA2"));
  assert.ok(ov.s.filterOptions.leadSources.includes("Facebook"));

  // 5. Merge customers preserves union of tags, lead_source, wa_channel, and higher pipeline_stage
  await db.query("select public.merge_customers($1, $2)", [lostLead.id, lead.id]);
  const { rows: [merged] } = await db.query(
    "select pipeline_stage, lead_source, wa_channel, tags from public.customers where id = $1",
    [lead.id],
  );
  assert.equal(merged.pipeline_stage, "已成交");
  assert.equal(merged.lead_source, "Facebook");
  assert.equal(merged.wa_channel, "WA2");
  assert.ok(merged.tags.includes("大批发商"));
  assert.ok(merged.tags.includes("价格敏感"));

  console.log("PASS PGlite Step 2 CRM: auto pipeline triggers, Buyer Intent Radar, financial risk KPIs, tags/source/WA filtering, and merge preservation");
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
  formatIntentHeadline,
  formatRelativeHours,
  normalizeCustomerTags,
  pipelineStageRank,
  resolveEffectivePipelineStage,
  summarizeCustomerFinancialRisk,
} = await import("../src/lib/crm.ts");

assert.equal(resolveEffectivePipelineStage({ total_orders: 2, pipeline_stage: "新线索" }), "已成交");
assert.equal(resolveEffectivePipelineStage({ total_orders: 0, pipeline_stage: "已成交" }), "新线索");
assert.equal(resolveEffectivePipelineStage({ total_orders: 0, pipeline_stage: "待付定金" }), "待付定金");
assert.ok(pipelineStageRank("待付定金") > pipelineStageRank("报价/已发PI"));
assert.deepEqual(normalizeCustomerTags([" 大批发商 ", "旅行包", "大批发商", ""]), ["大批发商", "旅行包"]);
assert.equal(formatRelativeHours(0), "刚刚");
assert.equal(formatRelativeHours(5), "5 小时前");
assert.equal(formatRelativeHours(30), "1 天前");

const headline = formatIntentHeadline({
  customerId: "1",
  customerName: "Test",
  contact: null,
  country: null,
  waChannel: "WA1",
  pipelineStage: "已发画册",
  totalOrders: 0,
  totalSalesRmb: 0,
  viewCount: 3,
  clickCount: 4,
  waClickCount: 1,
  inquiryCount: 1,
  latestShareCode: "SH1",
  latestShareTitle: "Travel",
  latestInquiryCode: "INQ-99",
  lastActivityAt: new Date().toISOString(),
  hoursAgo: 2,
  topSkus: ["1001"],
  heatScore: 26,
});
assert.match(headline, /#INQ-99/);
assert.match(headline, /点看 4 款/);

const risk = summarizeCustomerFinancialRisk({
  unpaid_balance_rmb: 5000,
  shipped_unpaid_rmb: 5000,
  shipped_unpaid_count: 1,
  pending_ship_count: 0,
});
assert.equal(risk.hasRisk, true);
assert.equal(risk.isUrgentShippedUnpaid, true);

console.log("PASS App layer Step 2 CRM helpers");
