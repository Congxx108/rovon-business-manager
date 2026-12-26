import { batchDocumentItems, shipmentLines, shippable } from "../src/lib/shipments.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function checkShipments({ db, one, migration, summary, order }) {
  const create = async (status = "未发货", payment = "已付全款", quantity = 1000) =>
    (
      await one(
        "insert into orders(order_date,customer_name,country,product_line,quantity,sales_amount_rmb,payment_status,deposit_amount_rmb,shipping_status) values(current_date,'TEST','测试','旅行包',$1,10000,$2,0,$3) returning id",
        [quantity, payment, status],
      )
    ).id;
  const partLine = {
    id: "A",
    quantity: 1000,
    sales_amount_rmb: 15000,
    supply_mode: "in_house",
    ready_qty: 750,
    shipped_qty: 600,
  };
  assert.equal(shippable(partLine), 150);
  const batchItems = batchDocumentItems([partLine, { id: "B" }], [{ order_item_id: "A", shipped_qty: 150 }]);
  assert.equal(batchItems.length, 1);
  assert.equal(batchItems[0].sales_amount_rmb, 2250);
  const data = new FormData();
  data.set("qty:A", "150");
  assert.deepEqual(shipmentLines(data), { A: 150 });
  data.set("qty:A", "1.5");
  assert.throws(() => shipmentLines(data), /整数/);
  const old = await create("已发货");
  const legacy = await create("部分发货");
  const before = await summary();
  const get = (id) => one("select *,updated_at::text stamp from orders where id=$1", [id]);
  const stamp = (await get(legacy)).stamp;
  await db.exec(migration);
  assert.equal((await get(legacy)).stamp, stamp);
  assert.equal((await get(legacy)).legacy_partial_needs_reconcile, true);
  assert.equal((await summary()).totalSalesRmb, before.totalSalesRmb);
  assert.equal(+(await one("select count(*) n from order_shipments")).n, 0);
  const { today } = await one("select (now() at time zone 'Asia/Shanghai')::date::text today");
  const send = async (id, lines = null, data = {}, actor = "assistant", request = randomUUID()) =>
    (
      await one("select confirm_order_shipment($1,$2,$3,$4,$5) id", [
        id,
        request,
        actor,
        { shipped_date: today, ...data },
        lines,
      ])
    ).id;
  const cancel = (id, batch, reason = "录入错误") =>
    one("select void_order_shipment($1,$2,'assistant',$3)", [id, batch, reason]);
  const line = (id) => one("select * from order_items where order_id=$1", [id]);
  await assert.rejects(send(old), /不可发货/);
  await assert.rejects(send(order), /不可发货/);
  await assert.rejects(send(legacy), /待核对/);
  await assert.rejects(send(legacy, {}, { opening: true }), /逐款/);
  const opening = await send(legacy, { legacy: 600 }, { opening: true });
  const item = await line(legacy);
  assert.equal(item.shipped_qty, 600);
  await assert.rejects(send(legacy, { [item.id]: 401 }), /欠发/);
  const last = await send(legacy);
  assert.equal((await get(legacy)).shipping_status, "已发货");
  await assert.rejects(cancel(legacy, opening), /后续/);
  await cancel(legacy, last);
  assert.equal((await line(legacy)).shipped_qty, 600);
  await cancel(legacy, opening);
  assert.equal((await get(legacy)).legacy_partial_needs_reconcile, true);
  const header = {
    order_date: today,
    customer_name: "测试",
    country: "测试",
    product_line: "旅行包",
    quantity: 100,
    sales_amount_rmb: 5000,
    payment_status: "已付全款",
    deposit_amount_rmb: 0,
    shipping_status: "已发货",
    shipping_date: today,
    order_status: "已成交",
    is_refund_or_cancelled: false,
    shipment_actor: "test",
    fulfillment_mode: "spot",
    delivery_milestone: "工厂交货(EXW)",
  };
  const created = (
    await one("select save_order_workspace(null,null,$1,$2,false,null,null,null,null,gen_random_uuid()) s", [
      header,
      JSON.stringify([{ product_line: "旅行包", quantity: 100, sales_amount_rmb: 5000, sort_order: 0 }]),
    ])
  ).s.id;
  assert.equal((await line(created)).shipped_qty, 100);
  assert.equal(
    (await one("select actual_delivered_date::text d from orders where id=$1", [created])).d,
    today,
  );
  await assert.rejects(
    one("select import_business_orders($1)", [
      JSON.stringify([{ id: created, order: { ...header, order_no: (await get(created)).order_no } }]),
    ]),
    /CSV 不可覆盖/,
  );
  const quick = await create();
  await assert.rejects(
    one("select confirm_order_shipment($1,gen_random_uuid(),'assistant',$2,null,'2000-01-01')", [
      quick,
      { shipped_date: today },
    ]),
    /已变化/,
  );
  const key = randomUUID();
  const once = await Promise.all([
    send(quick, null, {}, "assistant", key),
    send(quick, null, {}, "assistant", key),
  ]);
  assert.equal(once[0], once[1]);
  assert.equal((await line(quick)).shipped_qty, 1000);
  await assert.rejects(one("update orders set shipping_status='未发货' where id=$1", [quick]), /批次/);
  await assert.rejects(one("delete from order_items where order_id=$1", [quick]), /删除/);
  const unpaid = await create("未发货", "定金");
  await one("insert into staff_roles(email,role) values('boss','owner')");
  await assert.rejects(one("update orders set payment_status='已付全款' where id=$1", [unpaid]), /收款台账/);
  const release = { approve: true, override_reason: "见提单付款" };
  const risk = (await summary()).balances.shipped;
  await assert.rejects(send(unpaid, { legacy: 200 }, release), /老板/);
  await assert.rejects(send(unpaid, { legacy: 200 }, { approve: true }, "boss"), /老板/);
  await send(unpaid, { legacy: 200 }, release, "boss");
  const uid = (await line(unpaid)).id;
  assert.equal((await summary()).balances.shipped, risk + 1);
  await assert.rejects(send(unpaid, { [uid]: 200 }), /老板/);
  await assert.rejects(send(unpaid, { [uid]: 200 }, {}, "boss"), /老板/);
  const part = await send(unpaid, { [uid]: 200 }, release, "boss");
  assert.equal(
    (await one("select override_by from order_shipments where id=$1", [part])).override_by,
    "boss",
  );
  const id = await create("未发货", "已付全款", 1800);
  const style = async (code, n, mode) =>
    (
      await one(
        "insert into order_items(order_id,product_line,manual_code,quantity,sales_amount_rmb,sort_order,supply_mode) values($1,'旅行包',$2,$3,5000,0,$4) returning id",
        [id, code, n, mode],
      )
    ).id;
  const a = await style("A", 1000, "spot"),
    b = await style("B", 800, "in_house");
  await one("update orders set fulfillment_mode='production' where id=$1", [id]);
  const progress = async (task, passed) =>
    one("select save_production_task($1,$2,(select updated_at from production_tasks where id=$2),$3) id", [
      id,
      task,
      {
        factory_name: "厂",
        factory_type: "in_house",
        stage: passed === 800 ? "已完工" : "验货/返工",
        items: [
          {
            order_item_id: b,
            allocated_qty: 800,
            passed_qty: passed,
            rework_qty: 800 - passed,
            qc_status: passed === 800 ? "合格" : "需返工",
          },
        ],
      },
    ]);
  const task = (await progress(null, 750)).id;
  const proof = async (orderId) =>
    (
      await one(
        "insert into order_attachments(order_id,category,file_name,storage_path,mime_type) values($1,'物流底单','waybill.jpg','test-private','image/jpeg') returning id",
        [orderId],
      )
    ).id;
  const proof1 = await proof(id),
    proof2 = await proof(id);
  await assert.rejects(send(id, { [a]: 1000 }, { attachment_id: await proof(quick) }), /物流底单/);
  const first = await send(
    id,
    { [a]: 1000 },
    { tracking_no: "TRACK-1", shipping_method: "国内货代仓", attachment_id: proof1 },
  );
  await assert.rejects(send(id, { [b]: 800 }), /合格/);
  assert.equal((await get(id)).partial_ready, true);
  const interim = await send(id, { [b]: 750 });
  assert.equal((await get(id)).partial_ready, false);
  await assert.rejects(progress(task, 700), /已发/);
  await assert.rejects(cancel(id, interim, ""), /冲销原因/);
  await cancel(id, interim);
  assert.equal((await get(id)).tracking_no, "TRACK-1");
  await progress(task, 800);
  const second = await send(
    id,
    { [b]: 800 },
    { tracking_no: "TRACK-2", shipping_method: "空运", attachment_id: proof2 },
  );
  assert.equal((await get(id)).shipping_status, "已发货");
  assert.equal((await get(id)).actual_delivered_date, null);
  assert.equal(
    (await one("select tracking_no from order_shipments where id=$1", [first])).tracking_no,
    "TRACK-1",
  );
  assert.deepEqual(
    (
      await db.query(
        "select attachment_id from order_shipments where order_id=$1 and status='confirmed' order by batch_no",
        [id],
      )
    ).rows.map((r) => r.attachment_id),
    [proof1, proof2],
  );
  await assert.rejects(one("delete from order_attachments where id=$1", [proof1]), /foreign key/);
  await one("update orders set actual_delivered_date=$2 where id=$1", [id, today]);
  assert.ok((await get(id)).delivery_confirmed_at);
  const doc = async (batch, type, item, qty) =>
    (
      await one("select save_trade_document(null,0,$1,null,current_date,$2,null,$3) d", [
        type,
        id,
        { shipment_id: batch, items: [{ id: item, quantity: String(qty) }] },
      ])
    ).d;
  await assert.rejects(doc(first, "ci", a, 1800), /实发/);
  await assert.rejects(doc(second, "packing", a, 800), /实发/);
  for (const [batch, itemId, n] of [
    [first, a, 1000],
    [second, b, 800],
  ])
    for (const kind of ["ci", "packing"]) {
      const saved = await doc(batch, kind, itemId, n);
      assert.equal(saved.shipment_id, batch);
      await one("select issue_trade_document($1,$2,$3,$4)", [
        saved.id,
        saved.revision,
        "versions/" + saved.id + "/" + randomUUID() + ".pdf",
        "a".repeat(64),
      ]);
      assert.equal(
        (await one("select data from trade_document_versions where document_id=$1", [saved.id])).data.items[0]
          .quantity,
        String(n),
      );
    }
  await assert.rejects(cancel(id, second), /作废/);
  const original = (await get(order)).customer_id;
  const merged = (
    await one(
      "insert into customers(name,contact,country,customer_key) values('Merged','+001234567','测试',customer_match_key('+001234567','Merged','测试')) returning id",
    )
  ).id;
  await one("update orders set customer_id=$1 where id=$2", [original, id]);
  await one("select merge_customers($1,$2)", [original, merged]);
  assert.equal((await get(id)).customer_id, merged);
  assert.equal(+(await one("select count(*) n from sample_credits where customer_id=$1", [merged])).n, 4);
  assert.equal(+(await one("select sum(shipped_qty) n from order_items where order_id=$1", [id])).n, 1800);
  assert.equal((await one("select order_id from production_tasks where id=$1", [task])).order_id, id);
  assert.equal(
    (
      await one(
        "select has_function_privilege('authenticated','confirm_order_shipment(uuid,uuid,text,jsonb,jsonb,timestamptz)','EXECUTE') ok",
      )
    ).ok,
    false,
  );
}
