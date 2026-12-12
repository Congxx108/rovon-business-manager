import assert from "node:assert/strict";
import { computeOrderBalance, formatPaymentCurrency } from "../src/lib/payment.ts";
import { suggestTradeUnitPrice } from "../src/lib/catalog/sales-selection.ts";

// 1. Order balance & shipped-unpaid high-risk detection
{
  const depositOrder = computeOrderBalance({
    sales_amount_rmb: 12000,
    sales_amount_effective_rmb: 12000,
    payment_status: "定金",
    deposit_amount_rmb: 3600,
    shipping_status: "备货中",
    is_refund_or_cancelled: false,
  });
  assert.equal(depositOrder.effectiveSales, 12000);
  assert.equal(depositOrder.paidRmb, 3600);
  assert.equal(depositOrder.balanceRmb, 8400);
  assert.equal(depositOrder.isPendingBalance, true);
  assert.equal(depositOrder.isShippedUnpaid, false);

  const highRisk = computeOrderBalance({
    sales_amount_rmb: 8000,
    sales_amount_effective_rmb: 8000,
    payment_status: "定金",
    deposit_amount_rmb: 2000,
    shipping_status: "已发货",
    is_refund_or_cancelled: false,
  });
  assert.equal(highRisk.isPendingBalance, true);
  assert.equal(highRisk.isShippedUnpaid, true);
  assert.equal(highRisk.balanceRmb, 6000);

  const paidInFull = computeOrderBalance({
    sales_amount_rmb: 8000,
    sales_amount_effective_rmb: 8000,
    payment_status: "已付全款",
    deposit_amount_rmb: 0,
    shipping_status: "已发货",
    is_refund_or_cancelled: false,
  });
  assert.equal(paidInFull.isPendingBalance, false);
  assert.equal(paidInFull.isShippedUnpaid, false);
  assert.equal(paidInFull.balanceRmb, 0);

  const cancelled = computeOrderBalance({
    sales_amount_rmb: 8000,
    sales_amount_effective_rmb: 0,
    payment_status: "定金",
    deposit_amount_rmb: 2000,
    shipping_status: "已发货",
    is_refund_or_cancelled: true,
  });
  assert.equal(cancelled.isPendingBalance, false);
  assert.equal(cancelled.isShippedUnpaid, false);
  assert.equal(cancelled.balanceRmb, 0);
}

// 2. Currency display & trade document suggested unit price conversion
assert.equal(formatPaymentCurrency("Cedis"), "GHS");
assert.equal(formatPaymentCurrency("Naira"), "NGN");

const rates = [
  { code: "CNY", rate: 1, enabled: true },
  { code: "USD", rate: 7.0, enabled: true },
  { code: "GHS", rate: 0.45, enabled: true },
  { code: "SAR", rate: 1.88, enabled: false },
];

assert.equal(suggestTradeUnitPrice(35, "USD", rates), "5.00");
assert.equal(suggestTradeUnitPrice(35, "CNY", rates), "35.00");
assert.equal(suggestTradeUnitPrice(35, "RMB", rates), "35.00");
assert.equal(suggestTradeUnitPrice(45, "Cedis", rates), "100.00");
assert.equal(suggestTradeUnitPrice(35, "SAR", rates), "", "disabled currency should not auto-fill");
assert.equal(suggestTradeUnitPrice(null, "USD", rates), "");
assert.equal(suggestTradeUnitPrice(35, "EUR", rates), "");

console.log("PASS Batch 2 payment balance, shipped-unpaid risk detection, and trade-doc currency conversion");
