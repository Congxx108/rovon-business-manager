import assert from "node:assert/strict";
import { calculateCosts, sampleBalance } from "../src/lib/order-costs.ts";

export async function checkCosts({ db, one }) {
  const { id } = await one(
    "insert into orders(order_date,customer_name,country,product_line,quantity,sales_amount_rmb,payment_status,deposit_amount_rmb,shipping_status) values('2024-02-01','TEST','测试','旅行包',30,1200,'已付全款',0,'未发货') returning id",
  );
  const rows = (
    await db.query(
      "insert into order_items(order_id,product_line,quantity,sales_amount_rmb,manual_code) select $1,'旅行包',10,400,'TEST-'||n from generate_series(1,3) n returning id,manual_code",
      [id],
    )
  ).rows;
  const read = () => one("select updated_at::text as stamp,cost_status from orders where id=$1", [id]);
  const contribution = async () =>
    (await one("select contribution from order_contributions where id=$1", [id]))?.contribution;
  const draft = {
    lines: rows.map((r, i) => ({ id: r.id, units: 10, sales: 400, cost: [25.32, 30, null][i] })),
    shipping: 50.1,
    processing: null,
    other: 1.2,
  };
  const costs = () => Object.fromEntries(draft.lines.map((l) => [l.id, l.cost]));
  const save = async (verified = false, lines = costs(), stamp = null) =>
    one("select save_order_costs($1,$2,$3,$4,$5)", [
      id,
      stamp ?? (await read()).stamp,
      lines,
      { shipping: draft.shipping, processing: draft.processing, other: draft.other },
      verified,
    ]);
  const original = await read();
  assert.equal(original.cost_status, "未填");
  assert.equal(await contribution(), null);
  await save();
  assert.equal(calculateCosts(draft, 1200, 30).contribution, null);
  assert.equal(await contribution(), null);
  await assert.rejects(save(true), /补齐/);
  await assert.rejects(save(false, {}), /不匹配/);
  await assert.rejects(save(false, { ...costs(), [rows[0].id]: -1 }), /非负/);
  await assert.rejects(save(false, costs(), original.stamp), /已更新/);
  draft.lines[2].cost = 45;
  draft.shipping = null;
  await save();
  assert.equal(await contribution(), null);
  draft.shipping = 50.1;
  await save(true);
  const preview = calculateCosts(draft, 1200, 30);
  assert.equal(preview.contribution, 145.5);
  assert.equal(+(await contribution()), preview.contribution);
  assert.equal(sampleBalance({ net: 300, used: 120, express: 20 }), 160);
  assert.equal((await read()).cost_status, "已核实");
  assert.equal(
    +(await one("select margin from monthly_style_margins where style='TEST-3' and month='2024-02'")).margin,
    -50,
  );
  assert.equal(
    +(await one("select contribution from monthly_contributions where month='2024-02'")).contribution,
    145.5,
  );
  await one("update order_items set manual_code='TEST-4' where id=$1", [rows[0].id]);
  assert.equal((await read()).cost_status, "估算");
  assert.equal(await contribution(), null);
  await one("update orders set is_refund_or_cancelled=true where id=$1", [id]);
  assert.equal(await contribution(), undefined);
  await assert.rejects(save(), /退款/);
  assert.equal(
    (await one("select has_table_privilege('authenticated','monthly_contributions','select') p")).p,
    false,
  );
}
