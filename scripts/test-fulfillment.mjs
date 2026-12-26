import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Resolve the project’s extensionless TypeScript imports in Node's test process.
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "./followups" && context.parentURL?.endsWith("/fulfillment.ts")) {
      return next("./followups.ts", context);
    }
    return next(specifier, context);
  },
});
const { computeOrderBalance } = await import("../src/lib/payment.ts");
const { deliveryLabel } = await import("../src/lib/fulfillment.ts");
assert.equal(deliveryLabel({ promised_delivery_date: "2026-12-30", actual_delivered_date: "2027-01-02" }), "延期 3 天交付");
assert.equal(deliveryLabel({ promised_delivery_date: "2026-12-30", shipping_status: "已发货" }, "2026-12-30"), "待确认交付 · 今日到期");
assert.equal(computeOrderBalance({ sales_amount_rmb: 10000, received_amount_rmb: 9750, sample_credit_applied_rmb: 200, waived_amount_rmb: 50 }).balanceRmb, 0);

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
  for (const name of migrations.filter(name=>name < "20261226030000")) {
    await db.exec(
      (await readFile(new URL(name, dir), "utf8")).replace(
        /^create extension if not exists pgcrypto;\s*/i,
        "",
      ),
    );
  }

  const {
    rows: [vip],
  } = await db.query(
    "insert into public.customers (name, contact, country, customer_key) " +
      "values ('Dubai VIP', '+971 501234567', '阿联酋', public.customer_match_key('+971 501234567','Dubai VIP','阿联酋')) returning id",
  );
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  for (const table of ["staff_roles", "sample_revisions", "sample_credits", "sample_workspace", "sample_funds","production_tasks","production_task_items","production_task_versions","production_sheets"]) {
    const permissions = await one("select has_table_privilege('anon',$1,'SELECT') a, has_table_privilege('authenticated',$1,'SELECT') u, has_table_privilege('service_role',$1,'SELECT') s", [table]);
    assert.deepEqual(permissions, { a:false, u:false, s:true });
  }
  const sample = {
    customer_id: vip.id,
    sample_type: "OEM打样",
    sku_summary: "TR-1001",
    quantity: 1,
    sample_fee_rmb: 300,
    express_fee_rmb: 80,
    deductible_policy: "可抵扣",
    deductible_limit_rmb: 200,
    status: "需修改",
    shipped_date: "2026-12-01",
    fee_currency: "RMB",
  };
  const save = async (p) => (await one("select save_sample_revision($1) id", [p])).id;
  const id = await save(sample);
  const read = () => one("select * from sample_workspace where id=$1", [id]);
  const update = {
    ...sample,
    id,
    updated_at: (await one("select updated_at::text d from customer_samples where id=$1", [id])).d,
    next: "on",
    status: "确认满意",
    confirmed_evidence: "OK",
  };
  await save(update);
  await assert.rejects(save(update), /已更新/);
  assert.equal((await read()).revisions.length, 2);
  const credit = (kind, amount, order = null, reverse = null) =>
    one(
      "insert into sample_credits(sample_id,customer_id,entry_type,amount_rmb,target_order_id,reversal_of,recorded_by) values($1,$2,$3,$4,$5,$6,'test') returning id",
      [id, vip.id, kind, amount, order, reverse],
    );
  await credit("receipt", 300);
  assert.equal(+(await read()).available, 200);
  assert.equal((await one("select total_orders from customers where id=$1", [vip.id])).total_orders, 0);
  const payload = {
    customer_name: "Dubai VIP",
    country: "阿联酋",
    contact: "+971 501234567",
    product_line: "旅行包",
    quantity: 100,
    order_date: "2026-12-10",
    sales_amount_rmb: 10000,
    payment_status: "定金",
    deposit_amount_rmb: 0,
    shipping_status: "未发货",
    order_status: "已成交",
    is_refund_or_cancelled: false,
    promised_delivery_date: "2026-12-30",
    delivery_milestone: "交国内货代仓",
    fulfillment_mode: "production",
    source_sample_id: id,
    source_sample_revision: 2,
  };
  const create = async (no) =>
    (
      await one(
        "select save_order_workspace(null,null,$1,$2,true,$3,null,null,null,gen_random_uuid()) as result",
        [
          { ...payload, order_no: no },
          JSON.stringify([{ product_line: "旅行包", quantity: 100, sales_amount_rmb: 10000, sort_order: 0 }]),
          vip.id,
        ],
      )
    ).result.id;
  const order = await create("RO202612001");
  const summary = async () =>
    (await one("select business_dashboard_summary('2026-12-01','2026-12-31','day','2026-12-25') d")).d;
  const current = () =>
    one("select *, original_promised_date::text original from orders where id=$1", [order]);
  await assert.rejects(credit("order_offset", 250, order), /抵扣上限/);
  const offset = await credit("order_offset", 200, order);
  await assert.rejects(credit("refund", 150), /抵扣上限/);
  assert.equal((await summary()).balances.balance, 9800);
  const ship = () =>
    one("update orders set shipping_status='已发货',shipping_date='2026-12-29' where id=$1", [order]);
  await assert.rejects(ship(), /结清/);
  const pay = (waived) =>
    one(
      "select record_order_payment($1,gen_random_uuid(),current_date,'尾款','RMB',null,9800,null,null,$2,'test',gen_random_uuid())",
      [order, waived],
    );
  await assert.rejects(pay(1), /减免/);
  await pay(0);
  const balance = computeOrderBalance(await current());
  assert.equal(balance.creditRmb, 200);
  assert.equal(balance.paidRmb, 9800);
  assert.equal(balance.balanceRmb, 0);
  await assert.rejects(one("update orders set sample_credit_applied_rmb=500 where id=$1",[order]), /流水一致/);
  assert.equal(+(await current()).received_amount_rmb, 9800);
  assert.equal((await summary()).balances.balance, 0);
  assert.equal((await summary()).totalSalesRmb, 10000);
  assert.equal(
    +(await one("select unpaid_balance_rmb from customers_live where id=$1", [vip.id])).unpaid_balance_rmb,
    0,
  );
  await (await import("./production-cases.mjs")).checkProduction({one,order,summary,ship});
  await ship();
  assert.equal((await current()).actual_delivered_date, null);
  assert.equal((await one("select fulfillment_queue(current_date) q")).q.orders.length, 1);
  await one(
    "update orders set actual_delivered_date='2027-01-02',promised_delivery_date='2026-12-31' where id=$1",
    [order],
  );
  assert.equal((await current()).original, "2026-12-30");
  const second = await create("RO202612002");
  await one("update orders set fulfillment_mode='spot' where id=$1",[second]);
  await assert.rejects(credit("order_offset", 100, second), /抵扣上限/);
  await assert.rejects(credit("reversal", 200, order, offset.id), /取消/);
  await one("update orders set is_refund_or_cancelled=true where id=$1", [order]);
  await credit("reversal", 200, order, offset.id);
  assert.equal(+(await read()).available, 200);
  await credit("quote_discount", 200, second);
  assert.equal((await summary()).balances.balance, 10000);
  await one(
    "update orders set payment_status='已付全款',shipping_status='已发货',delivery_milestone='工厂交货(EXW)',shipping_date='2026-12-29' where id=$1",
    [second],
  );
  assert.equal(
    (await one("select actual_delivered_date::text d from orders where id=$1", [second])).d,
    "2026-12-29",
  );
  const pi = await one(
    "select save_trade_document_for_customer(null,0,'pi','PI202612001',current_date,null,null,$1,$2) d",
    [{ document_purpose: "sample", items: [] }, vip.id],
  );
  await assert.rejects(one("update orders set source_pi_id=$1 where id=$2", [pi.d.id, second]), /样品 PI/);
  const target=await one("insert into customers(name,contact,country,customer_key) values('Combined','+971501111111','阿联酋',customer_match_key('+971501111111','Combined','阿联酋')) returning id");
  await one("select merge_customers($1,$2)",[vip.id,target.id]);
  assert.equal((await read()).customer_id,target.id);
  assert.equal(+(await one("select count(*) n from sample_credits where customer_id=$1",[target.id])).n,4);
  assert.equal(+(await read()).available,0);
  const migration=await readFile(new URL("20261226030000_shipments.sql",dir),"utf8");
  await (await import("./shipment-cases.mjs")).checkShipments({db,one,migration,summary,order});
  for (const later of migrations.filter(name=>name>"20261226030000_shipments.sql")){
    await db.exec(await readFile(new URL(later,dir),"utf8"));
  }
  await (await import("./cost-cases.mjs")).checkCosts({db,one});
  await (await import("./factory-settlement-cases.mjs")).checkFactorySettlement({one});
  await (await import("./system-unification-cases.mjs")).checkSystemUnification({db,one});
  console.log("Phase 1 + 2 + 3 + 4 + Unification PGlite checks passed");
} finally {
  await db.close();
}
