export const PAYMENT_CURRENCIES = ["RMB", "USD", "Naira", "Cedis", "TZS", "KES", "XOF", "XAF", "AED", "SAR", "其他"] as const;

export const RMB_PAYMENT_METHODS = ["支付宝", "微信", "银行转账", "现金", "其他"] as const;

export const PAYMENT_TYPES = ["定金", "尾款", "全款", "补款"] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];

export function formatPaymentCurrency(currency: string | null | undefined) {
  if (currency === "Cedis") return "GHS";
  if (currency === "Naira") return "NGN";
  return currency ?? "";
}

export function roundRmb(value: number) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function remainingRmb(sales: number, cash: number, waived: number, credit: number) {
  return Math.max(0, roundRmb(sales - cash - waived - credit));
}

export type Contract = { currency: string; amount: number; due: number };

export function computeOrderBalance(order: {
  contract_currency?: string | null;
  contract_amount?: number | null;
  contract_due?: number | null;
  sales_amount_rmb?: number | null;
  sales_amount_effective_rmb?: number | null;
  payment_status?: string | null;
  deposit_amount_rmb?: number | null;
  received_amount_rmb?: number | null;
  sample_credit_applied_rmb?: number | null;
  waived_amount_rmb?: number | null;
  shipping_status?: string | null;
  is_refund_or_cancelled?: boolean | null;
}) {
  const effectiveSales = roundRmb(Number(order.sales_amount_effective_rmb ?? order.sales_amount_rmb ?? 0));
  if (order.is_refund_or_cancelled) {
    return { contract: null, dueLabel: null, effectiveSales: 0, paidRmb: 0, creditRmb: 0, waivedRmb: 0, balanceRmb: 0, isPendingBalance: false, isShippedUnpaid: false };
  }
  const isDeposit = order.payment_status === "定金";
  const paidRmb = Math.max(0, roundRmb(Number(order.received_amount_rmb ?? (isDeposit ? order.deposit_amount_rmb ?? 0 : effectiveSales))));
  const waivedRmb = Math.max(0, roundRmb(Number(order.waived_amount_rmb ?? 0)));
  const creditRmb = Math.max(0, roundRmb(Number(order.sample_credit_applied_rmb ?? 0)));
  const contract = order.contract_currency && order.contract_amount && order.contract_due != null
    ? { currency: order.contract_currency, amount: Number(order.contract_amount), due: Number(order.contract_due) } : null;
  // Only aggregate in RMB. Permission and the customer-facing amount follow contract currency.
  const balanceRmb = contract
    ? contract.due > 0 ? Math.max(0.01, roundRmb(contract.due * effectiveSales / contract.amount)) : 0
    : remainingRmb(effectiveSales, paidRmb, waivedRmb, creditRmb);
  const isPendingBalance = balanceRmb > 0;
  const isShippedUnpaid = isPendingBalance && (order.shipping_status === "已发货" || order.shipping_status === "部分发货");
  return {
    contract,
    dueLabel: contract ? contract.currency + " " + contract.due.toFixed(2) : null,
    effectiveSales,
    paidRmb,
    creditRmb,
    waivedRmb,
    balanceRmb,
    isPendingBalance,
    isShippedUnpaid,
  };
}

export function suggestPaymentCurrency(countryOrChannel: string | null | undefined) {
  const value = countryOrChannel?.trim() ?? "";
  if (!value) return "";
  if (value.includes("尼日利亚")) return "Naira";
  if (value.includes("加纳")) return "Cedis";
  if (value.includes("坦桑尼亚")) return "TZS";
  if (value.includes("肯尼亚")) return "KES";
  if (value.includes("喀麦隆")) return "XAF";
  if (value.includes("塞内加尔") || value.includes("科特迪瓦")) return "XOF";
  if (value.includes("塞拉利昂")) return "其他";
  if (value.includes("利比里亚")) return "USD";
  if (value.includes("中国") || value.includes("微信订单") || value.includes("台湾微信") || value.includes("台湾")) return "RMB";
  if (value.includes("美国") || value.includes("加拿大")) return "USD";
  if (value.includes("阿联酋")) return "AED";
  if (value.includes("沙特")) return "SAR";
  return "USD";
}
