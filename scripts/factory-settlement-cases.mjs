import assert from "node:assert/strict";
import { computeOrderBalance } from "../src/lib/payment.ts";

export async function checkFactorySettlement({ one }) {
  const {id: customer} = await one("insert into customers(name,contact,country,customer_key) values('Factory','+56911110000','智利',customer_match_key('+56911110000','Factory','智利')) returning id");
  const { today } = await one("select (now() at time zone 'Asia/Shanghai')::date::text today");
  const { id: share } = await one(
    "insert into catalog_share_links(token,short_code,title,customer_label) values(gen_random_uuid()::text,'OEMUSD','Factory','test') returning id",
  );
  const { id: inquiry } = await one(
    "insert into catalog_inquiries(short_code,share_id,customer_id) values('OEMUSD',$1,$2) returning id",
    [share, customer],
  );
  const { d: pi } = await one(
    "select save_inquiry_pi(null,0,'pi',null,current_date,null,null,$1,$2,$3) d",
    [{ currency: "USD", items: [] }, customer, inquiry],
  );
  const create = async (n, source = null, direct = null) => (await one(
    "select save_order_workspace(null,null,$1,$2,true,$3,$4,$5,$6,gen_random_uuid()) d",
    [{
      order_date: today, order_no: "RO202612" + n, customer_name: "Factory", country: "智利",
      product_line: "女包", quantity: 3000, sales_amount_rmb: 126000, payment_status: "定金",
      deposit_amount_rmb: 0, order_status: "已成交", shipping_status: "未发货", is_refund_or_cancelled: false,
      contract_currency: "USD", contract_amount: 18000, opening_foreign: 5400, opening_rmb: 37800,
    }, JSON.stringify([{ product_line: "女包", quantity: 3000, sales_amount_rmb: 126000, sort_order: 0 }]),
    customer, source?.id, source?.revision, direct],
  )).d.id;
  const first = await create(981, pi);
  assert.equal(await create(981, pi), first);
  assert.deepEqual(await one("select status,linked_order_id from catalog_inquiries where id=$1",[inquiry]),
    { status: "ordered", linked_order_id: first });
  await assert.rejects(create(982, null, inquiry), /已有订单/);
  const get = id => one("select * from orders where id=$1",[id]);
  const pay = (id, foreign, rmb) => one(
    "select record_order_payment($1,gen_random_uuid(),current_date,'尾款','USD',$2,$3,null,null,0,null,null)",
    [id, foreign, rmb],
  );
  const send = async id => {
    const item = await one("select id from order_items where order_id=$1",[id]);
    return one("select confirm_order_shipment($1,gen_random_uuid(),'assistant',$2,$3) batch",
      [id,{shipped_date:today},{[item.id]:1800}]);
  };
  assert.equal(computeOrderBalance(await get(first)).contract.due,12600);
  await assert.rejects(pay(first,null,86940),/外币实收/);
  await pay(first,12600,86940);
  assert.equal(computeOrderBalance(await get(first)).balanceRmb,0);
  assert.equal(+(await get(first)).received_amount_rmb,124740);
  await send(first);
  for (const kind of ["ci","packing"]) {
    const doc = data => one("select save_trade_document(null,0,$1,null,current_date,$2,null,$3) d",[kind,first,data]);
    await assert.rejects(doc({items:[]}),/批次/);
    await assert.rejects(doc({items:[],combined_order_id:customer}),/批次/);
    await doc({items:[],combined_order_id:first});
  }
  const second = await create(983);
  await pay(second,12250,88200);
  assert.equal(computeOrderBalance(await get(second)).contract.due,350);
  assert.equal((await get(second)).payment_status,"定金");
  await assert.rejects(send(second),/尾款/);
  const { id: payment } = await one("select gen_random_uuid() id");
  await one("select record_cross_currency_payment($1,$2,current_date,'补款','RMB',null,2400,null,null,0,null,null,350)",[second,payment]);
  assert.equal((await get(second)).payment_status,"已付全款");
  await one("select remove_payment_confirmed($1,$2,true)",[second,payment]);
  assert.equal(computeOrderBalance(await get(second)).contract.due,350);
}
