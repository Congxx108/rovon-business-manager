import assert from "node:assert/strict";

export async function checkProduction({ one, order, summary, ship }) {
  const line = await one(
    "update order_items set supply_mode='in_house',manual_code='A001',color_breakdown='黑60 灰40' where order_id=$1 returning id",
    [order],
  );
  const task = (factory, quantity, color, passed, repair = 0) => ({
    factory_name: factory,
    factory_type: factory === "自有厂" ? "in_house" : "outsourced",
    stage: passed === quantity ? "已完工" : "验货/返工",
    items: [
      {
        order_item_id: line.id,
        allocated_qty: quantity,
        task_color_breakdown: color,
        passed_qty: passed,
        rework_qty: repair,
        qc_status: repair ? "需返工" : "合格",
      },
    ],
  });
  const save = async (data, id = null, expected = null) =>
    (await one("select save_production_task($1,$2,$3,$4) id", [order, id, expected, data])).id;
  await assert.rejects(ship(), /未完工/);
  await assert.rejects(
    save({ ...task("自有厂", 60, "黑60", 60), material_checks: { 主面料: "2026-12-29" } }),
    /缺料/,
  );
  await save(task("自有厂", 60, "黑60", 60));
  await assert.rejects(save(task("外协厂", 41, "灰41", 41)), /可分配/);
  const id = await save(task("外协厂", 40, "灰40", 35, 5));
  const read = async () => (await one("select sheet from production_sheets where id=$1", [id])).sheet;
  const issue = (sheet) => one("select issue_production_sheet($1,$2,'test') v", [id, sheet]);
  assert.equal(
    (await one("select has_table_privilege('service_role','production_task_versions','UPDATE') as mutable"))
      .mutable,
    false,
  );
  const v1 = await read();
  assert.equal(v1.items[0].colors, "灰40");
  assert.doesNotMatch(JSON.stringify(v1), /黑60|自有厂|Dubai|971 501|阿联酋|price|sales|payment|10000/);
  assert.equal((await issue(v1)).v, 1);
  await assert.rejects(issue(v1), /变化/);
  await one("update order_items set item_customization='Dubai VIP 单价 ¥35' where id=$1", [line.id]);
  assert.equal(await read(), null);
  await assert.rejects(issue(v1), /疑似/);
  await one("update order_items set item_customization='防水拉链 + 金属 Logo' where id=$1", [line.id]);
  assert.equal((await issue(await read())).v, 2);
  assert.deepEqual(
    (await one("select snapshot from production_task_versions where task_id=$1 and version=1", [id]))
      .snapshot,
    v1,
  );
  assert.equal((await summary()).shipping.ready, 0);
  await assert.rejects(ship(), /未完工/);
  await assert.rejects(one("update orders set fulfillment_mode='spot' where id=$1", [order]), /切回/);
  await assert.rejects(one("delete from order_items where id=$1", [line.id]), /删除/);
  await assert.rejects(one("update order_items set quantity=99 where id=$1", [line.id]), /低于/);
  await assert.rejects(one("update order_items set manual_code='B' where id=$1", [line.id]), /更换/);
  await assert.rejects(
    one("select import_business_orders($1)", [
      JSON.stringify([{ id: order, order: { order_no: "RO202612001" } }]),
    ]),
    /CSV 不可/,
  );
  const { stamp } = await one("select updated_at::text stamp from production_tasks where id=$1", [id]);
  await assert.rejects(save(task("外协厂", 40, "灰40", 40, 5), id, stamp), /超过/);
  await save(task("外协厂", 40, "灰40", 40), id, stamp);
  await assert.rejects(save(task("外协厂", 40, "灰40", 40), id, stamp), /刷新/);
  // Simulate the previous order editor updating the header before its lines.
  await assert.rejects(
    one(
      `select save_order_with_catalog_items(o.id,o.updated_at,
    to_jsonb(o)||'{"shipping_status":"已发货","quantity":101}'::jsonb,
    jsonb_build_array(to_jsonb(i)||'{"quantity":101}'::jsonb))
    from orders o join order_items i on o.id=i.order_id where o.id=$1`,
      [order],
    ),
    /未完工/,
  );
  assert.equal(
    (await one("select shipping_status from orders where id=$1", [order])).shipping_status,
    "未发货",
  );
  assert.equal((await summary()).shipping.ready, 1);
  assert.equal((await one("select ready_qty from order_items where id=$1", [line.id])).ready_qty, 100);
}
