import Link from "next/link";
import { productionBlocked } from "@/lib/fulfillment";
import { MarkShippedForm } from "@/components/mark-shipped-form";
import { RecordPaymentForm } from "@/components/record-payment-form";
import { computeOrderBalance } from "@/lib/payment";
import { isPendingShippingStatus } from "@/lib/shipping";
import type { Order } from "@/lib/types";

type ActionOrder = Pick<Order, "id" | "order_no" | "customer_name" | "country" | "quantity"
  | "sales_amount_rmb" | "sales_amount_effective_rmb" | "payment_status" | "deposit_amount_rmb"
  | "contract_currency" | "contract_amount" | "contract_due" | "received_amount_rmb" | "waived_amount_rmb" | "sample_credit_applied_rmb" | "payment_currency" | "rmb_payment_method"
  | "shipping_status" | "updated_at"> & Partial<Pick<Order, "is_refund_or_cancelled" | "legacy_partial_needs_reconcile" | "partial_ready" | "fulfillment_mode" | "production_stage"
  | "shipping_company" | "shipping_method" | "tracking_no" | "shipping_date" | "shipping_remark">>;

export function OrderNextAction({ order, returnTo, paymentLabel = "收尾款" }: {
  order: ActionOrder;
  returnTo: string;
  paymentLabel?: string;
}) {
  if (order.is_refund_or_cancelled) return null;
  const balance = computeOrderBalance(order);
  const common = {
    orderId: order.id, orderNo: order.order_no, customerName: order.customer_name,
    country: order.country, salesAmountRmb: balance.effectiveSales, returnTo,
    triggerClassName: "px-2.5",
  };
  const batches = "/orders/" + order.id + "/edit?tab=shipments";
  if (order.legacy_partial_needs_reconcile) return <Link prefetch={false} className="text-xs font-semibold text-rose-700 hover:underline" href={batches}>核对历史已发数</Link>;
  // During active production (not yet shipped unpaid), factory follow-up takes priority over balance collection
  if (!balance.isShippedUnpaid && isPendingShippingStatus(order.shipping_status) && productionBlocked(order) && !order.partial_ready) {
    return (
      <Link
        prefetch={false}
        className="inline-flex h-8 items-center rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-100"
        href={"/production?order=" + order.id}
      >
        跟进生产
      </Link>
    );
  }
  if (balance.isPendingBalance) {
    return (
      <RecordPaymentForm contract={balance.contract}
        key={order.updated_at}
        {...common}
        paidAmountRmb={balance.paidRmb}
        waivedAmountRmb={balance.waivedRmb} creditRmb={balance.creditRmb}
        defaultCurrency={order.payment_currency}
        defaultRmbMethod={order.rmb_payment_method}
        shippingStatus={order.shipping_status}
        triggerLabel={paymentLabel}
      />
    );
  }
  if (!isPendingShippingStatus(order.shipping_status)) return null;
  if (order.shipping_status === "部分发货" || (productionBlocked(order) && order.partial_ready)) {
    return (
      <Link
        prefetch={false}
        className="inline-flex h-8 items-center rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 transition hover:bg-blue-100"
        href={batches}
      >
        分批出货
      </Link>
    );
  }
  if (productionBlocked(order)) {
    return (
      <Link
        prefetch={false}
        className="inline-flex h-8 items-center rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-100"
        href={"/production?order=" + order.id}
      >
        跟进生产
      </Link>
    );
  }
  return (
    <MarkShippedForm
      key={order.updated_at}
      {...common}
      expected={order.updated_at}
      initialShipping={{
        shipping_method: order.shipping_method ?? null,
        shipping_company: order.shipping_company ?? null,
        tracking_no: order.tracking_no ?? null,
        shipping_date: order.shipping_date ?? null,
        shipping_remark: order.shipping_remark ?? null,
      }}
      quantity={order.quantity}
      balanceRmb={balance.balanceRmb}
    />
  );
}
