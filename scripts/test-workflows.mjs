import assert from "node:assert/strict";
import { needsShippingInfoReminder, shippingCaption } from "../src/lib/shipping.ts";
import { register } from "node:module";
import { dashboardPeriodHref, dashboardQueue, orderEditHref, orderListHref, orderListReturn, orderResultHref, orderView } from "../src/lib/order-navigation.ts";
import { inquiryPiLabel } from "../src/lib/catalog/inquiry-status.ts";

const order = { is_refund_or_cancelled: false, order_date: "2026-09-24", shipping_date: null };
const caption = (status, extra = {}) => shippingCaption({ ...order, shipping_status: status, ...extra }, "2026-12-18");
for (const status of ["未发货", "备货中", "部分发货", "已发货", "无需发货"]) {
  assert.equal(caption(status, { is_refund_or_cancelled: true }), null);
}
assert.equal(caption("已发货", { is_refund_or_cancelled: true, shipping_date: "2026-10-01" }), null);
assert.equal(caption("未发货"), "下单 85 天");
assert.equal(caption("备货中", { order_date: "2026-12-18" }), "今日下单");
assert.equal(caption("备货中", { order_date: "2026-12-19" }), null);
assert.equal(caption("备货中", { order_date: null }), null);
assert.equal(caption("部分发货"), null);
assert.equal(caption("部分发货", { shipping_date: "2026-10-01" }), "2026-10-01");
assert.equal(caption("已发货"), "未填发货日期");
assert.equal(caption("已发货", { shipping_date: "2026-10-01" }), "2026-10-01");
assert.equal(caption("无需发货"), null);
const shipped = { ...order, shipping_status: "已发货", tracking_no: null };
assert.equal(needsShippingInfoReminder(shipped), true);
assert.equal(needsShippingInfoReminder({ ...shipped, is_refund_or_cancelled: true }), false);
assert.equal(needsShippingInfoReminder({ ...shipped, tracking_no: "TRACK-1" }), false);
assert.equal(needsShippingInfoReminder({ ...shipped, shipping_date: "2026-12-17" }), false);

assert.equal(orderResultHref("/dashboard", "payment"), "/dashboard?completed=payment");
assert.equal(orderResultHref("/orders?ready=1", "shipping"), "/orders?ready=1&completed=shipping");
assert.equal(orderListReturn("/orders?ready=1&completed=shipping"), "/orders?ready=1");
assert.equal(orderResultHref("/orders", "unexpected"), "/orders");
assert.equal(dashboardQueue(null), "shipping");
assert.equal(dashboardQueue("unknown"), "shipping");
assert.equal(dashboardQueue("balance"), "balance");
assert.equal(dashboardQueue("follow"), "follow");
assert.equal(dashboardPeriodHref("/dashboard?period=this_month", "balance"), "/dashboard?period=this_month&queue=balance");
assert.equal(dashboardPeriodHref("/dashboard", "follow"), "/dashboard?queue=follow");
assert.equal(dashboardPeriodHref("/dashboard", "shipping"), "/dashboard");
assert.equal(orderListReturn("/dashboard?queue=balance&period=custom&startDate=2026-12-01&endDate=2026-12-18"),
  "/dashboard?period=custom&startDate=2026-12-01&endDate=2026-12-18&queue=balance");
assert.equal(orderListReturn("/dashboard?queue=shipping"), "/dashboard");
assert.equal(orderListReturn("/orders?ready=1&pendingShipping=1"), "/orders?ready=1");
assert.equal(orderListReturn("/orders?pendingBalance=1&shippedUnpaid=1"), "/orders?shippedUnpaid=1");
assert.equal(orderListHref("ready", { search: " Aster " }), "/orders?ready=1&search=Aster");
assert.equal(orderListHref("all", { search: "Aster", ready: "1" }), "/orders?search=Aster");
assert.equal(orderListReturn("/orders?page=-2&savedOrderNo=abc"), "/orders");

for (const view of ["all", "pendingShipping", "ready", "pendingBalance", "shippedUnpaid"]) {
  const fields = { search: "A+B & C #1", country: "加纳", month: "2026-12", productLine: "旅行包", shippingStatus: "备货中" };
  const url = orderListHref(view, fields, 3);
  const parsed = Object.fromEntries(new URLSearchParams(url.split("?")[1]));
  assert.equal(orderView(parsed), view);
  assert.equal(parsed.page, "3");
  for (const key in fields) assert.equal(parsed[key], fields[key]);
  const edit = orderEditHref("42", url);
  assert.equal(orderListReturn(new URLSearchParams(edit.split("?")[1]).get("back")), url);
}
for (const target of ["https://other.invalid", "//other.invalid", "/orders/../settings", "/dashboard#x", "/orders/new", "/orders\\other", null]) {
  assert.equal(orderListReturn(target), null);
  assert.equal(orderEditHref("42", target), "/orders/42/edit");
}

assert.equal(inquiryPiLabel("draft"), "PI 草稿");
assert.equal(inquiryPiLabel("draft", 2), "PI 修订草稿 · 上次出具 v2");
assert.equal(inquiryPiLabel("issued", 2), "PI 已出具 v2");
assert.equal(inquiryPiLabel("void", 1), "PI 已作废");
assert.equal(inquiryPiLabel(null), "PI 状态待核对");
// Exercise both inquiry list paths without a network connection.
register(new URL("./catalog/alias-loader.mjs", import.meta.url));
process.env.CATALOG_DATA_SOURCE = "unified";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://catalog.test.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture";
const { listCatalogInquiries } = await import("@/lib/catalog/catalogInquiryRepository");
const originalFetch = globalThis.fetch;
const requests = [];
try {
  globalThis.fetch = async url => {
    const request = new URL(url);
    assert.equal(request.hostname, "catalog.test.invalid");
    const select = request.searchParams.get("select");
    requests.push(select);
    const row = { short_code: "INQ-ABCD", status: "quoted", linked_pi_id: "demo" };
    if (select === "*") return Response.json([row]);
    assert.equal(select, "*,pi:trade_documents!linked_pi_id(status,current_version)");
    if (request.searchParams.has("short_code")) return new Response("PGRST200", { status: 400 });
    return Response.json([{ ...row, pi: { status: "draft", current_version: 1 } }]);
  };
  const [draft] = await listCatalogInquiries();
  assert.equal(draft.piStatus, "draft");
  assert.equal(draft.piVersion, 1);
  assert.equal(requests.length, 1);
  const [fallback] = await listCatalogInquiries({ search: "INQ-ABCD" });
  assert.equal(fallback.piStatus, null);
  assert.equal(fallback.linkedPiId, "demo");
  assert.equal(requests.length, 3);
} finally {
  globalThis.fetch = originalFetch;
}

console.log("PASS dashboard priority, order list navigation, return paths and PI states");
