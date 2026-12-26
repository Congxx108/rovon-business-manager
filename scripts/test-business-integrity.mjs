import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
try {
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;" +
    "create schema auth; create table auth.users (id uuid primary key);" +
    "create schema storage; create table storage.buckets (id text primary key, name text, public boolean," +
    "file_size_limit bigint, allowed_mime_types text[])",
  );
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const name of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) {
    await db.exec((await readFile(new URL(name, dir), "utf8")).replace(/^create extension if not exists pgcrypto;\s*/i, ""));
  }

  const id = randomUUID();
  const { rows: [customer] } = await db.query(
    "insert into public.customers (name,contact,country,customer_key,remark,last_follow_date,last_follow_result,next_follow_date) " +
    "values ('Demo Coast','+233 200000001','加纳',public.customer_match_key('+233 200000001','Demo Coast','加纳'),'客户长期备注','2026-12-10','最新跟进','2026-12-15') returning id",
  );
  const result = await db.query(
    "insert into public.orders (id,order_date,customer_name,contact,country,product_line,quantity,sales_amount_rmb,payment_status,deposit_amount_rmb,payment_currency) " +
    "values ($1,'2026-12-11','Demo Coast','00233200000001','加纳','男包',200,10000,'定金',3000,'USD') returning order_no", [id],
  );
  const orderNo = result.rows[0].order_no;
  await db.exec("select public.refresh_customers_from_orders()");
  assert.deepEqual((await db.query("select id,total_orders from public.customers")).rows, [{ id: customer.id, total_orders: 1 }]);

  await db.query("select public.save_customer_followup($1,'2026-12-05','WhatsApp','常规跟进','','补录旧情况',null,false)", [customer.id]);
  const getCustomer = async () => (await db.query(
    "select last_follow_date::text,next_follow_date::text,remark from public.customers where id=$1", [customer.id],
  )).rows[0];
  assert.deepEqual(await getCustomer(), { last_follow_date: "2026-12-10", next_follow_date: "2026-12-15", remark: "客户长期备注" });
  await db.query("select public.save_customer_followup($1,'2026-12-12','WhatsApp','常规跟进','','更新现状',null,true)", [customer.id]);
  assert.equal((await getCustomer()).next_follow_date, null);

  const actor = randomUUID();
  const record = (paymentId, amount, waived, reason = null) => db.query(
    "select public.record_order_payment($1,$2,'2026-12-12','全款','RMB',null,$3,'微信',null,$4,$5,$6)",
    [id, paymentId, amount, waived, reason, actor],
  );
  const firstPayment = randomUUID();
  await Promise.all([record(firstPayment, 1, 0), record(firstPayment, 1, 0)]);
  const getPayment = async () => (await db.query(
    "select payment_status,received_amount_rmb,waived_amount_rmb from public.orders where id=$1", [id],
  )).rows[0];
  assert.deepEqual(await getPayment(), { payment_status: "定金", received_amount_rmb: "3001.00", waived_amount_rmb: "0.00" });
  await db.query("update public.orders set payment_status='已付全款',deposit_amount_rmb=0 where id=$1", [id]);
  assert.equal((await getPayment()).payment_status, "定金");
  await assert.rejects(db.query("update public.orders set shipping_status='已发货' where id=$1", [id]), /尾款结清/);
  await assert.rejects(record(randomUUID(), 0, 7000, "测试减免错误"), /不得超过/);
  const finalPayment = randomUUID();
  await record(finalPayment, 6900, 99, "尾款减免");
  assert.deepEqual(await getPayment(), { payment_status: "已付全款", received_amount_rmb: "9901.00", waived_amount_rmb: "99.00" });
  await assert.rejects(db.query("update public.orders set shipping_status='已发货' where id=$1", [id]),/批次/);
  await db.query("select confirm_order_shipment($1,gen_random_uuid(),'test',jsonb_build_object('shipped_date',current_date),null)", [id]);
  await assert.rejects(db.query("select public.delete_order_payment($1,$2)", [id, finalPayment]),/再次确认/);
  await db.query("select remove_payment_confirmed($1,$2,true)",[id,finalPayment]);
  assert.equal((await getPayment()).payment_status, "定金");

  const created = await db.query(
    "select public.save_trade_document_for_customer(null,null,'pi',null,'2026-12-12',null,null,'{}',$1) as doc",
    [customer.id],
  );
  const doc = created.rows[0].doc;
  assert.equal(doc.customer_id, customer.id);
  const draftOrder = {
    order_date: "2026-12-12", customer_name: "Buyer contact nickname", country: "加纳", product_line: "男包",
    quantity: 3, sales_amount_rmb: 90, order_status: "已成交", payment_status: "定金",
    deposit_amount_rmb: 0, shipping_status: "未发货", is_refund_or_cancelled: false,
  };
  const items = [{ product_line: "男包", quantity: 3, sales_amount_rmb: 90, sort_order: 0 }];
  const convert = (revision) => db.query(
    "select public.save_order_with_business_links(null,null,$1,$2,null,$3,$4) as converted",
    [JSON.stringify(draftOrder), JSON.stringify(items), doc.id, revision],
  );
  await assert.rejects(convert(doc.revision + 1), /PI 已更新/);
  const [first, second] = await Promise.all([convert(doc.revision), convert(doc.revision)]);
  assert.equal(first.rows[0].converted.id, second.rows[0].converted.id);
  assert.equal(second.rows[0].converted.alreadyConverted, true);
  const linked = (await db.query("select id from public.find_customer_orders($1)", [customer.id])).rows;
  assert.equal(linked.length, 2);
  assert.ok(linked.some(order => order.id === first.rows[0].converted.id));

  const updated = { ...draftOrder, order_no: orderNo, sales_amount_rmb: 12000, shipping_status: "已发货" };
  await assert.rejects(db.query("select public.import_business_orders($1)", [JSON.stringify([
    { id, order: updated }, { id: null, order: { ...draftOrder, order_date: "invalid" } },
  ])]));
  assert.equal((await db.query("select sales_amount_rmb from public.orders where id=$1", [id])).rows[0].sales_amount_rmb, "10000.00");
  await assert.rejects(db.query("select public.import_business_orders($1)", [JSON.stringify([{ id, order: updated }])]), /CSV 不可覆盖/);
  assert.equal((await getPayment()).received_amount_rmb, "3001.00");

  const { rows: [{ summary }] } = await db.query(
    "select public.business_dashboard_summary('2026-12-01','2026-12-31','month','2026-12-12') as summary",
  );
  assert.equal(summary.totalOrders, 2);
  assert.equal(summary.totalSalesRmb, 10090);
  assert.equal(summary.balances.shipped, 1);
  assert.equal(summary.balances.balance, 7089);
  const soldProduct = randomUUID();
  await db.query("update public.order_items set catalog_snapshot=$1 where order_id=$2", [
    JSON.stringify({ productId: soldProduct, suffix: 0, orderCode: "SKU-01", catalogSku: "SKU-01", referenceCny: 35 }),
    first.rows[0].converted.id,
  ]);
  await db.query("insert into public.factory_products (id,sku,category,material,listed,created_at) values ($1,'SKU-01','travel','pu',true,'2026-09-01'), ($2,'SKU-02','travel','pu',true,'2026-09-01')", [soldProduct, randomUUID()]);
  const sku = (await db.query("select public.factory_sales_insights_summary('2026-12-12',60) as summary")).rows[0].summary;
  assert.equal(sku.eligibleItems, 2);
  assert.equal(sku.linkedOrderItemCount, 1);
  assert.equal(sku.topSkus[0].totalSalesRmb, 90);
  assert.equal(sku.avgRealizationPct, 85.7);
  assert.deepEqual(sku.slowMovingSkus.map(row => row.sku), ["SKU-02"]);
  assert.equal((await db.query("select has_function_privilege('authenticated','public.import_business_orders(jsonb)','EXECUTE') allowed")).rows[0].allowed, false);

  // Verify incremental customer refresh & single-RTT performance RPCs
  const secondOrderId = randomUUID();
  await db.query(
    "insert into public.orders (id,order_date,customer_name,contact,country,product_line,quantity,sales_amount_rmb,payment_status) " +
    "values ($1,'2026-12-13','Demo Coast','+233 200000001','加纳','男包',50,2500,'已付全款')",
    [secondOrderId],
  );
  await db.query(
    "select public.refresh_customer_stats_for_keys(array[public.customer_match_key('+233 200000001','Demo Coast','加纳')], array[$1::uuid])",
    [customer.id],
  );
  assert.deepEqual((await db.query("select total_orders, total_sales_rmb::numeric::float8 as sales from public.customers where id=$1", [customer.id])).rows, [
    { total_orders: 3, sales: 12590 },
  ]);
  const filterOpts = (await db.query("select public.get_order_filter_options() as opts")).rows[0].opts;
  assert.deepEqual(filterOpts, { countries: ["加纳"], productLines: ["男包"], months: ["2026-12"] });
  const repeatIds = (await db.query("select public.get_repeat_order_ids(array[$1::uuid, $2::uuid]) as ids", [first.rows[0].converted.id, secondOrderId])).rows[0].ids;
  assert.deepEqual(new Set(repeatIds), new Set([first.rows[0].converted.id,secondOrderId]));
  const overview = (await db.query("select public.get_customer_overview_stats('2026-12-20') as stats")).rows[0].stats;
  assert.equal(overview.counts.all, 1);
  assert.equal(overview.counts.ordered, 1);
  assert.deepEqual(overview.filterOptions.countries, ["加纳"]);
  await db.query("update public.orders set is_refund_or_cancelled=true where id=$1", [secondOrderId]);
  await db.query(
    "select public.refresh_customer_stats_for_keys(array[public.customer_match_key('+233 200000001','Demo Coast','加纳')], array[$1::uuid])",
    [customer.id],
  );
  assert.deepEqual((await db.query("select total_orders, total_sales_rmb::numeric::float8 as sales from public.customers where id=$1", [customer.id])).rows, [
    { total_orders: 2, sales: 10090 },
  ]);
  for (const fn of [
    "public.get_order_filter_options()",
    "public.get_repeat_order_ids(uuid[])",
    "public.get_customer_overview_stats(date)",
    "public.refresh_customer_stats_for_keys(text[],uuid[])",
  ]) {
    assert.equal((await db.query(`select has_function_privilege('authenticated','${fn}','EXECUTE') allowed`)).rows[0].allowed, false);
    assert.equal((await db.query(`select has_function_privilege('service_role','${fn}','EXECUTE') allowed`)).rows[0].allowed, true);
  }
  console.log("PASS normalized customer promotion, history and reminders, receipt retries and waivers, shipment gate, PI conversion, CSV rollback and dashboard totals");
} finally {
  await db.close();
}
