import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function checkSystemUnification({ one, db }) {
  const { today } = await one("select (now() at time zone 'Asia/Shanghai')::date::text today");

  // 1. FX contract bank-fee waiver & contract_amount adjustment + flat 2-person ship override
  const { id: customer } = await one(
    "insert into customers(name,contact,country,customer_key) values('KOVA Studio','+1 5550009999','USA',customer_match_key('+1 5550009999','KOVA Studio','USA')) returning id",
  );
  const fxOrderId = (
    await one(
      "select save_order_workspace(null,null,$1,$2,true,$3,null,null,null,gen_random_uuid()) d",
      [
        {
          order_date: today,
          order_no: "RO202612991",
          customer_name: "KOVA Studio",
          contact: "+1 5550009999",
          country: "USA",
          product_line: "女包",
          quantity: 500,
          sales_amount_rmb: 35000,
          payment_status: "定金",
          deposit_amount_rmb: 0,
          order_status: "已成交",
          shipping_status: "未发货",
          is_refund_or_cancelled: false,
          contract_currency: "USD",
          contract_amount: 5000,
          opening_foreign: 4975,
          opening_rmb: 34800,
          fulfillment_mode: "production",
          delivery_milestone: "交国内货代仓",
        },
        JSON.stringify([
          { product_line: "女包", quantity: 300, sales_amount_rmb: 21000, sort_order: 0, supply_mode: "in_house", manual_code: "KV-01" },
          { product_line: "女包", quantity: 200, sales_amount_rmb: 14000, sort_order: 1, supply_mode: "outsourced", manual_code: "KV-02" },
        ]),
        customer,
      ],
    )
  ).d.id;

  // Remaining USD 25 wire fee blocked shipping before waiver
  assert.equal(+(await one("select contract_due from orders where id=$1", [fxOrderId])).contract_due, 25);

  // Assistant (not in staff_roles as owner) can still approve unpaid ship ONLY with approve=true + reason,
  // and cannot ship without approve+reason
  const items = (await db.query("select id,manual_code from order_items where order_id=$1 order by sort_order", [fxOrderId])).rows;

  // Pure foreign-currency bank fee write-off clears contract_due to 0
  await one(
    "select record_fx_contract_adjustment($1,gen_random_uuid(),$2,'尾款','USD',null,0,null,'Bank wire fee',0,25,'中转行扣手续费 $25',gen_random_uuid())",
    [fxOrderId, today],
  );
  const afterWaiver = await one("select contract_due,payment_status from orders where id=$1", [fxOrderId]);
  assert.equal(+afterWaiver.contract_due, 0);
  assert.equal(afterWaiver.payment_status, "已付全款");

  // 2. Production: partial allocation still visible on production_board + OEM brand logo allowed
  const taskId = (
    await one("select save_production_task($1,null,null,$2) id", [
      fxOrderId,
      {
        factory_name: "自有厂",
        factory_type: "in_house",
        stage: "生产中",
        oem_brand_logo: "KOVA Studio 烫金Logo",
        craft: "拉链定制 KOVA Studio 压印",
        items: [{ order_item_id: items[0].id, allocated_qty: 300, passed_qty: 0, rework_qty: 0, qc_status: "待验" }],
      },
    ])
  ).id;

  // Partial allocation: KV-02 (200 pcs) is unallocated -> production_board must show BOTH the task AND a 待排产 row!
  const boardRows = (await db.query("select task_id,stage,factory_name from production_board where order_id=$1", [fxOrderId])).rows;
  assert.equal(boardRows.length, 2, "Partially allocated order must appear in both scheduled task and 待排产");
  assert.ok(boardRows.some((r) => r.task_id === null && r.stage === "待排产"));

  // Because oem_brand_logo explicitly declares KOVA Studio, production_sheet_inspection has 0 hard_blocks and 0 soft_matches!
  const insp = await one("select raw_sheet,hard_blocks,soft_matches from production_sheet_inspection where id=$1", [taskId]);
  assert.deepEqual(insp.hard_blocks, []);
  assert.deepEqual(insp.soft_matches, []);
  assert.equal(insp.raw_sheet.oem_brand_logo, "KOVA Studio 烫金Logo");

  // If someone accidentally leaks a phone or price in craft, hard_blocks catches it even with override=true
  const { updated_at: stamp1 } = await one("select updated_at::text from production_tasks where id=$1", [taskId]);
  await one("select save_production_task($1,$2,$3,$4)", [
    fxOrderId,
    taskId,
    stamp1,
    {
      factory_name: "自有厂",
      factory_type: "in_house",
      stage: "生产中",
      craft: "单价 ¥45 请联系 +1 5550009999",
      items: [{ order_item_id: items[0].id, allocated_qty: 300, passed_qty: 0, rework_qty: 0, qc_status: "待验" }],
    },
  ]);
  const blocked = await one("select raw_sheet,hard_blocks from production_sheet_inspection where id=$1", [taskId]);
  assert.ok(blocked.hard_blocks.length > 0);
  await assert.rejects(
    one("select issue_production_sheet_v2($1,$2,'assistant',true)", [taskId, blocked.raw_sheet]),
    /价格或联系方式/,
  );

  // Soft match (customer name without oem_brand_logo field) blocks by default, succeeds with p_allow_oem_override=true
  const { updated_at: stamp2 } = await one("select updated_at::text from production_tasks where id=$1", [taskId]);
  await one("select save_production_task($1,$2,$3,$4)", [
    fxOrderId,
    taskId,
    stamp2,
    {
      factory_name: "自有厂",
      factory_type: "in_house",
      stage: "生产中",
      craft: "印制 KOVA Studio 标牌",
      items: [{ order_item_id: items[0].id, allocated_qty: 300, passed_qty: 0, rework_qty: 0, qc_status: "待验" }],
    },
  ]);
  const softInsp = await one("select raw_sheet,hard_blocks,soft_matches from production_sheet_inspection where id=$1", [taskId]);
  assert.deepEqual(softInsp.hard_blocks, []);
  assert.ok(softInsp.soft_matches.includes("KOVA Studio"));
  await assert.rejects(
    one("select issue_production_sheet_v2($1,$2,'assistant',false)", [taskId, softInsp.raw_sheet]),
    /OEM/,
  );
  const ver = (await one("select issue_production_sheet_v2($1,$2,'assistant',true) v", [taskId, softInsp.raw_sheet])).v;
  assert.equal(ver, 1);

  // Cannot delete an issued task, CAN delete an unissued 0-QC task
  await assert.rejects(one("select delete_production_task($1,$2)", [fxOrderId, taskId]), /已下发/);
  const tempTask = (
    await one("select save_production_task($1,null,null,$2) id", [
      fxOrderId,
      {
        factory_name: "外协厂B",
        factory_type: "outsourced",
        stage: "待排产",
        items: [{ order_item_id: items[1].id, allocated_qty: 200, passed_qty: 0, rework_qty: 0, qc_status: "待验" }],
      },
    ])
  ).id;
  await one("select delete_production_task($1,$2)", [fxOrderId, tempTask]);
  assert.equal(+(await one("select count(*) c from production_tasks where id=$1", [tempTask])).c, 0);

  // 3. Flat 2-person ship override: assistant can ship unpaid order WITH explicit approve+reason
  const unpaidSpot = (
    await one(
      "insert into orders(order_date,customer_name,country,product_line,quantity,sales_amount_rmb,payment_status,deposit_amount_rmb,shipping_status) values($1,'FlatTeam','测试','女包',10,1000,'定金',300,'未发货') returning id",
      [today],
    )
  ).id;
  await assert.rejects(
    one("select confirm_order_shipment($1,$2,'assistant@rovon.com',$3,null)", [
      unpaidSpot,
      randomUUID(),
      { shipped_date: today },
    ]),
    /尾款结清/,
  );
  await one("select confirm_order_shipment($1,$2,'assistant@rovon.com',$3,null)", [
    unpaidSpot,
    randomUUID(),
    { shipped_date: today, approve: true, override_reason: "老客信用月结" },
  ]);
  assert.equal((await one("select shipping_status from orders where id=$1", [unpaidSpot])).shipping_status, "已发货");

  // Shipped spot order without promised_delivery_date must NOT clutter fulfillment_queue
  const fq = (await one("select fulfillment_queue($1) q", [today])).q;
  assert.ok(!fq.orders.some((o) => o.id === unpaidSpot), "Undated shipped spot order should not be stuck in fulfillment_queue");

  // 4. Refunded / cancelled sample does not get stuck in 待收样费
  const spId = (
    await one("select save_sample_revision($1) id", [
      {
        customer_id: customer,
        sample_type: "OEM打样",
        sku_summary: "KV-SAMPLE",
        quantity: 1,
        sample_fee_rmb: 200,
        express_fee_rmb: 0,
        deductible_policy: "可抵扣",
        deductible_limit_rmb: 200,
        status: "准备中",
        fee_currency: "RMB",
      },
    ])
  ).id;
  await one(
    "insert into sample_credits(sample_id,customer_id,entry_type,amount_rmb,recorded_by) values($1,$2,'receipt',200,'test')",
    [spId, customer],
  );
  await one(
    "insert into sample_credits(sample_id,customer_id,entry_type,amount_rmb,recorded_by) values($1,$2,'refund',200,'test')",
    [spId, customer],
  );
  const spAfterRefund = await one("select fee_status,customer_contact from sample_workspace where id=$1", [spId]);
  assert.equal(spAfterRefund.fee_status, "已退样费");
  assert.equal(spAfterRefund.customer_contact, "+1 5550009999");

  // 5. append_trade_document_send_log preserves issued status + delete_draft_trade_document deletes unissued draft
  const issuedDoc = (
    await one("select save_trade_document(null,0,'pi',null,$1,null,null,$2) d", [today, { items: [] }])
  ).d;
  await one("select issue_trade_document($1,$2,$3,$4)", [
    issuedDoc.id,
    issuedDoc.revision,
    "versions/" + issuedDoc.id + "/" + randomUUID() + ".pdf",
    "b".repeat(64),
  ]);
  const logged = (
    await one("select append_trade_document_send_log($1,$2) r", [
      issuedDoc.id,
      { id: "log-1", sent_at: new Date().toISOString(), channel: "whatsapp", version: 1, recipient: "+1 5550009999", note: "Sent v1" },
    ])
  ).r;
  assert.equal(logged.status, "issued", "Logging WA send must NEVER demote an issued doc to draft");
  assert.equal(logged.send_logs.length, 1);

  const blankDraft = (
    await one("select save_trade_document(null,0,'pi',null,$1,null,null,$2) d", [today, { items: [] }])
  ).d;
  await one("select delete_draft_trade_document($1)", [blankDraft.id]);
  assert.equal(+(await one("select count(*) c from trade_documents where id=$1", [blankDraft.id])).c, 0);

  console.log("System unification PGlite checks passed");
}
