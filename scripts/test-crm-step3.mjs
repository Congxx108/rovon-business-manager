import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { register } from "node:module";
import { PGlite } from "@electric-sql/pglite";

// Part 1: Real Postgres PGlite tests for 20261225150000_crm_step3_samples_and_timeline.sql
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

  // 1. RLS & privilege lockdown on Step 3 table and RPCs
  const { rows: [rls] } = await db.query(
    "select relrowsecurity as rls_on from pg_class where oid = 'public.customer_samples'::regclass",
  );
  assert.equal(rls.rls_on, true, "RLS must be enabled on customer_samples");

  const { rows: [tblPriv] } = await db.query(
    "select has_table_privilege('anon', 'public.customer_samples', 'SELECT') as a, " +
      "has_table_privilege('authenticated', 'public.customer_samples', 'SELECT') as u, " +
      "has_table_privilege('service_role', 'public.customer_samples', 'INSERT') as s",
  );
  assert.deepEqual(tblPriv, { a: false, u: false, s: true });

  for (const fn of [
    "public.trg_customer_samples_advance_stage()",
    "public.save_customer_sample(uuid,uuid,text,text,integer,numeric,text,text,text,text,date,date,uuid,text,integer)",
    "public.customer_workspace(uuid)",
    "public.merge_customers(uuid,uuid)",
  ]) {
    const { rows: [p] } = await db.query(
      "select has_function_privilege('anon', $1, 'EXECUTE') as a, " +
        "has_function_privilege('authenticated', $1, 'EXECUTE') as u, " +
        "has_function_privilege('service_role', $1, 'EXECUTE') as s",
      [fn],
    );
    assert.deepEqual(p, { a: false, u: false, s: true }, `Privilege mismatch on ${fn}`);
  }

  // 2. Sample creation advances prospect to '寄样/确认细节' and dispatch sets +7d reminder
  const { rows: [prospect] } = await db.query(
    "insert into public.customers (name, contact, country, customer_key) " +
      "values ('Dakar Moussa', '+221 771112233', '塞内加尔', public.customer_match_key('+221 771112233','Dakar Moussa','塞内加尔')) returning id, pipeline_stage",
  );
  assert.equal(prospect.pipeline_stage, "新线索");

  const { rows: [{ res: s1 }] } = await db.query(
    "select public.save_customer_sample($1, null, 'OEM打样', 'TR-1001 黑色压印Logo', 2, 300, '待收样费', '准备中', 'DHL', null, null, null, null, '客户要求1680D面料', 7) as res",
    [prospect.id],
  );
  assert.equal(s1.sample.status, "准备中");
  assert.equal(s1.reminderApplied, false);

  const { rows: [pAfterPrep] } = await db.query(
    "select pipeline_stage, next_follow_date from public.customers where id = $1",
    [prospect.id],
  );
  assert.equal(pAfterPrep.pipeline_stage, "寄样/确认细节");
  assert.equal(pAfterPrep.next_follow_date, null);

  // Dispatch sample -> auto +7d follow-up reminder
  const { rows: [{ res: s1Shipped }] } = await db.query(
    "select public.save_customer_sample($1, $2, 'OEM打样', 'TR-1001 黑色压印Logo', 2, 300, '已收样费', '已寄出', 'DHL', 'DHL998877', '2026-12-20'::date, null, null, '已寄出', 7) as res",
    [prospect.id, s1.sample.id],
  );
  assert.equal(s1Shipped.sample.status, "已寄出");
  assert.equal(s1Shipped.reminderApplied, true);
  assert.equal(s1Shipped.nextFollowDate, "2026-12-27");

  // Earlier existing reminder is NOT overwritten by a later sample dispatch
  await db.query("update public.customers set next_follow_date = '2026-12-22'::date where id = $1", [prospect.id]);
  const { rows: [{ res: s2 }] } = await db.query(
    "select public.save_customer_sample($1, null, '色卡/配件', 'PU色卡', 1, 0, '免费样', '已寄出', '顺丰', 'SF1122', '2026-12-21'::date, null, null, null, 10) as res",
    [prospect.id],
  );
  assert.equal(s2.reminderApplied, false);
  assert.equal(s2.nextFollowDate, "2026-12-22");

  // 3. '不再跟进' customer does not get auto reminder on sample dispatch
  const { rows: [stoppedCust] } = await db.query(
    "insert into public.customers (name, contact, country, customer_key, last_follow_result) " +
      "values ('Stopped Lead', '+234 800001111', '尼日利亚', public.customer_match_key('+234 800001111','Stopped Lead','尼日利亚'), '不再跟进') returning id",
  );
  const { rows: [{ res: stoppedSample }] } = await db.query(
    "select public.save_customer_sample($1, null, '现货样', 'SC-201', 1, 0, '免费样', '已寄出', 'DHL', 'DHL001', '2026-12-20'::date, null, null, null, 7) as res",
    [stoppedCust.id],
  );
  assert.equal(stoppedSample.reminderApplied, false);
  assert.equal(stoppedSample.nextFollowDate, null);

  // 4. Ordered customer keeps '已成交' stage even after adding samples; workspace returns samples + payments
  const { rows: [vip] } = await db.query(
    "insert into public.customers (name, contact, country, customer_key) " +
      "values ('Dubai VIP', '+971 501234567', '阿联酋', public.customer_match_key('+971 501234567','Dubai VIP','阿联酋')) returning id",
  );
  const { rows: [ord] } = await db.query(
    "insert into public.orders (order_no, order_date, customer_name, customer_id, contact, country, product_line, quantity, sales_amount_rmb, payment_status, deposit_amount_rmb, shipping_status, shipping_date) " +
      "values ('RO202612001', '2026-12-10', 'Dubai VIP', $1, '+971 501234567', '阿联酋', '拉杆箱', 200, 30000, '已付全款', 30000, '未发货', '2026-12-15') returning id",
    [vip.id],
  );
  await db.query("select confirm_order_shipment($1,gen_random_uuid(),'crm-test',jsonb_build_object('shipped_date',least(current_date,date '2026-12-15')),null)",[ord.id]);
  await db.query(
    "select public.refresh_customer_stats_for_keys(array[public.customer_match_key('+971 501234567','Dubai VIP','阿联酋')], array[$1::uuid])",
    [vip.id],
  );
  await db.query(
    "insert into public.order_payments (order_id, payment_date, payment_type, payment_currency, foreign_amount, amount_rmb, rmb_payment_method) " +
      "values ($1, '2026-12-10', '全款', 'USD', 4200, 30000, '公户TT')",
    [ord.id],
  );
  await db.query(
    "select public.save_customer_sample($1, null, '现货样', 'TR-880 28寸', 1, 0, '免费样', '已寄出', 'UPS', 'UPS123', '2026-12-18'::date, null, null, null, 7)",
    [vip.id],
  );

  const { rows: [{ ws }] } = await db.query("select public.customer_workspace($1) as ws", [vip.id]);
  assert.equal(ws.customer.pipeline_stage, "已成交", "Ordered customer must not be downgraded by sample");
  assert.equal(ws.samples.length, 1);
  assert.equal(ws.samples[0].sku_summary, "TR-880 28寸");
  assert.equal(ws.payments.length, 1);
  assert.equal(Number(ws.payments[0].amount_rmb), 30000);

  // 5. merge_customers migrates customer_samples cleanly
  const { rows: [{ m }] } = await db.query(
    "select public.merge_customers($1, $2) as m",
    [prospect.id, vip.id],
  );
  assert.equal(m.mergedSamples, 2);
  const { rows: mergedSamples } = await db.query(
    "select id from public.customer_samples where customer_id = $1",
    [vip.id],
  );
  assert.equal(mergedSamples.length, 3);

  // 5b. Migration #38: follow-up <-> pipeline_stage bidirectional alignment & last_follow_desc sort
  const { rows: [lead] } = await db.query(
    "insert into public.customers (name, contact, country, customer_key) " +
      "values ('Accra Kwame', '+233 245558899', '加纳', public.customer_match_key('+233 245558899','Accra Kwame','加纳')) returning id",
  );
  await db.query(
    "select public.save_customer_followup($1, '2026-12-20'::date, 'WhatsApp', '报价/PI', '已发PI待确认', '已发正式PI报价', '2026-12-27'::date, false)",
    [lead.id],
  );
  const { rows: [leadAfterQuote] } = await db.query(
    "select pipeline_stage, next_follow_date::text as nfd from public.customers where id = $1",
    [lead.id],
  );
  assert.equal(leadAfterQuote.pipeline_stage, "报价/已发PI", "Follow-up 报价/PI must advance prospect stage");
  assert.equal(leadAfterQuote.nfd, "2026-12-27");

  // Marking 不再跟进 moves prospect to 暂缓/丢单 and clears reminder
  await db.query(
    "select public.save_customer_followup($1, '2026-12-22'::date, 'WhatsApp', '常规跟进', '不再跟进', '客户预算暂缓', null, false)",
    [lead.id],
  );
  const { rows: [leadStopped] } = await db.query(
    "select pipeline_stage, lost_reason, next_follow_date, follow_priority from public.customers_live where id = $1",
    [lead.id],
  );
  assert.equal(leadStopped.pipeline_stage, "暂缓/丢单");
  assert.equal(leadStopped.next_follow_date, null);
  assert.equal(leadStopped.follow_priority, "不再跟进");

  // Manually reviving prospect out of 暂缓/丢单 wakes up follow_priority from 不再跟进
  await db.query(
    "select public.update_customer_crm_fields($1, '报价/已发PI', null, null, null, null, true, false)",
    [lead.id],
  );
  const { rows: [leadRevived] } = await db.query(
    "select pipeline_stage, follow_priority, last_follow_result from public.customers_live where id = $1",
    [lead.id],
  );
  assert.equal(leadRevived.pipeline_stage, "报价/已发PI");
  assert.equal(leadRevived.follow_priority, "意向跟进");

  // Moving back to 暂缓/丢单 via board/stage control clears pending next_follow_date
  await db.query("update public.customers set next_follow_date = '2026-12-30' where id = $1", [lead.id]);
  await db.query(
    "select public.update_customer_crm_fields($1, '暂缓/丢单', '价格不匹配', null, null, null, true, false)",
    [lead.id],
  );
  const { rows: [leadPaused] } = await db.query(
    "select pipeline_stage, lost_reason, next_follow_date from public.customers where id = $1",
    [lead.id],
  );
  assert.equal(leadPaused.pipeline_stage, "暂缓/丢单");
  assert.equal(leadPaused.lost_reason, "价格不匹配");
  assert.equal(leadPaused.next_follow_date, null);

  // customer_list_page supports last_follow_desc sort
  const { rows: [{ page: sortedByFollow }] } = await db.query(
    "select public.customer_list_page('{}'::jsonb, 'last_follow_desc', 0, 10) as page",
  );
  assert.equal(sortedByFollow.rows[0].id, lead.id, "Most recently followed customer should sort first");
} finally {
  await db.close();
}

// Part 2: Application-layer tests (timeline builder, WA templates, chat-snippet parser)
const root = new URL("../", import.meta.url);
register(
  `data:text/javascript,${encodeURIComponent(`
    import { existsSync } from "node:fs";
    import { fileURLToPath } from "node:url";
    const root = ${JSON.stringify(root.href)};
    export async function resolve(specifier, context, next) {
      let target = specifier;
      if (specifier.startsWith("@/")) target = new URL("src/" + specifier.slice(2), root).href;
      else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL) {
        target = new URL(specifier, context.parentURL).href;
      }
      if (target.startsWith("file://") && !/\\.(?:[cm]?js|tsx?|json)$/.test(target)) {
        for (const ext of [".ts", ".tsx", ".js"]) {
          if (existsSync(fileURLToPath(target + ext))) return next(target + ext, context);
        }
      }
      return next(target, context);
    }
  `)}`,
);

const timelineMod = await import("../src/lib/crm-timeline.ts");
const waMod = await import("../src/lib/wa-templates.ts");
const aiMod = await import("../src/lib/ai-helpers.ts");
const dedupMod = await import("../src/lib/customer-dedup.ts");

// 6. Panoramic timeline merges all 7 sources in reverse chronological order
const events = timelineMod.buildCustomerActivityTimeline({
  followups: [
    {
      id: "f1",
      customer_id: "c1",
      follow_date: "2026-12-24",
      channel: "WhatsApp",
      action_type: "报价/PI",
      result: "已发PI待确认",
      summary: "发了 PI-2026-01",
      next_follow_date: "2026-12-28",
      created_at: "2026-12-24T10:00:00Z",
    },
  ],
  shares: [
    {
      id: "sh1",
      shortCode: "SH101",
      title: "2026 Travel Bags",
      viewCount: 5,
      lastViewedAt: "2026-12-25T08:00:00Z",
      createdAt: "2026-12-20T09:00:00Z",
      topClickedSkus: [{ sku: "TR-1001", count: 3 }],
    },
  ],
  inquiries: [
    {
      id: "q1",
      shortCode: "INQ901",
      orderMode: "ready_stock",
      currencyPrimary: "USD",
      totalStyles: 2,
      totalPcs: 300,
      estPrimaryTotal: 2400,
      status: "new",
      linkedPiId: null,
      linkedOrderId: null,
      items: [{ orderCode: "1001", qty: 300 }],
      createdAt: "2026-12-23T12:00:00Z",
    },
  ],
  documents: [
    {
      id: "d1",
      document_no: "PI-2026-01",
      document_type: "pi",
      document_date: "2026-12-22",
      status: "issued",
      current_version: 1,
      customer_id: "c1",
      order_id: null,
      created_at: "2026-12-22T09:00:00Z",
      updated_at: "2026-12-22T09:00:00Z",
      data: { currency: "USD", items: [{ id: "1" }] },
    },
  ],
  orders: [
    {
      id: "o1",
      order_no: "RO202612001",
      order_date: "2026-12-10",
      customer_name: "VIP",
      contact: "+234 801",
      country: "尼日利亚",
      product_line: "旅行包",
      quantity: 100,
      sales_amount_rmb: 12000,
      sales_amount_effective_rmb: 12000,
      order_status: "正常",
      payment_status: "已付全款",
      deposit_amount_rmb: 12000,
      payment_currency: "USD",
      rmb_payment_method: "公户TT",
      payment_remark: null,
      shipping_status: "已发货",
      shipping_method: "货代",
      shipping_company: "广州仓",
      tracking_no: "GZ888",
      shipping_date: "2026-12-15",
      shipping_remark: null,
      is_refund_or_cancelled: false,
      remark: null,
      created_at: "2026-12-10T09:00:00Z",
      updated_at: "2026-12-15T09:00:00Z",
    },
  ],
  payments: [
    {
      id: "p1",
      order_id: "o1",
      payment_date: "2026-12-11",
      payment_type: "全款",
      payment_currency: "USD",
      foreign_amount: 1680,
      amount_rmb: 12000,
      rmb_payment_method: "公户TT",
      remark: null,
      created_at: "2026-12-11T09:00:00Z",
    },
  ],
  samples: [
    {
      id: "sp1",
      customer_id: "c1",
      sample_type: "OEM打样",
      sku_summary: "TR-1001 黑色",
      quantity: 2,
      sample_fee_rmb: 200,
      fee_status: "已收样费",
      status: "已寄出",
      courier: "DHL",
      tracking_no: "DHL123",
      shipped_date: "2026-12-21",
      received_date: null,
      linked_pi_id: null,
      notes: "寄给客户确认面料",
      created_at: "2026-12-21T09:00:00Z",
      updated_at: "2026-12-21T09:00:00Z",
    },
  ],
});

assert.equal(events[0].id, "share-view-sh1", "Most recent event should come first");
assert.equal(events.length, 9);
const counts = timelineMod.countTimelineByCategory(events);
assert.deepEqual(counts, { all: 9, followup: 1, catalog: 3, trade: 4, sample: 1 });

// 7. Multi-language WhatsApp templates
assert.equal(waMod.detectWaLanguageFromCountry("塞内加尔"), "FR");
assert.equal(waMod.detectWaLanguageFromCountry("墨西哥"), "ES");
assert.equal(waMod.detectWaLanguageFromCountry("阿联酋"), "AR");
assert.equal(waMod.detectWaLanguageFromCountry("尼日利亚"), "EN");

const frCatalog = waMod.renderWaTemplate("send_catalog", "FR", {
  customerName: "Moussa",
  shareUrl: "https://catalog.rovonglobal.com/c/abc?wa=wa1",
});
assert.match(frCatalog, /Bonjour Moussa/);
assert.match(frCatalog, /https:\/\/catalog\.rovonglobal\.com\/c\/abc\?wa=wa1/);

const arSample = waMod.renderWaTemplate("sample_followup", "AR", {
  customerName: "Tariq",
  sampleSku: "TR-1001",
  trackingNo: "DHL9988",
});
assert.match(arSample, /TR-1001/);
assert.match(arSample, /DHL9988/);

const sendHref = waMod.buildWhatsAppSendHref("+221 77-111-2233", "Hello ROVON");
assert.equal(sendHref, "https://wa.me/221771112233?text=Hello%20ROVON");

// 8. Chat-snippet deterministic parser (WhatsApp header stripping + CRM suggestions)
const parsed = aiMod.parseCustomerTextDeterministic(
  "[12/25, 10:15] Ahmed Lagos: Hi please send PI for TR-1001 x 300 pcs OEM custom logo travel bag, contact +234 803 555 0199, will confirm next week.",
);
assert.equal(parsed.customerName, "Ahmed Lagos");
assert.equal(parsed.contact, "+234 803 555 0199");
assert.equal(parsed.country, "尼日利亚");
assert.equal(parsed.skuHints[0].code, "TR-1001");
assert.equal(parsed.skuHints[0].quantity, 300);
assert.equal(parsed.suggestedActionType, "报价/PI");
assert.equal(parsed.suggestedPipelineStage, "报价/已发PI");
assert.ok(parsed.suggestedTags?.includes("OEM定制"));
assert.ok(parsed.suggestedTags?.includes("旅行包"));
assert.ok(parsed.suggestedNextFollowDate && /^\d{4}-\d{2}-\d{2}$/.test(parsed.suggestedNextFollowDate));
assert.ok(parsed.suggestedSummary && parsed.suggestedSummary.includes("TR-1001×300"));

// 9. Secondary contact duplicate detection
const dupGroups = dedupMod.findSuspectedDuplicateCustomers([
  {
    id: "c-a",
    name: "Lagos Boss A",
    contact: "+234 801 111 2222",
    country: "尼日利亚",
    total_orders: 3,
    total_sales_rmb: 50000,
    last_order_date: "2026-12-01",
    secondary_contacts: [{ id: "sc1", role: "采购", channel: "WhatsApp", value: "+234 809 777 8888" }],
  },
  {
    id: "c-b",
    name: "Buyer B",
    contact: "0809-777-8888",
    country: "尼日利亚",
    total_orders: 0,
    total_sales_rmb: 0,
    last_order_date: null,
    secondary_contacts: [],
  },
]);
assert.equal(dupGroups.length, 1, "Secondary contact phone match must detect suspected duplicate");
assert.deepEqual(dupGroups[0].members.map((m) => m.id), ["c-a", "c-b"]);

console.log("test-crm-step3: all PGlite + app-layer assertions passed.");
