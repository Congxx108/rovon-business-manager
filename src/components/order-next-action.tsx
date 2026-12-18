import { MarkShippedForm } from "@/components/mark-shipped-form";
import { RecordPaymentForm } from "@/components/record-payment-form";
import { computeOrderBalance } from "@/lib/payment";
import { isPendingShippingStatus } from "@/lib/shipping";
import type { Order } from "@/lib/types";

type ActionOrder = Pick<Order, "id" | "order_no" | "customer_name" | "country" | "quantity"
  | "sales_amount_rmb" | "sales_amount_effective_rmb" | "payment_status" | "deposit_amount_rmb"
  | "received_amount_rmb" | "waived_amount_rmb" | "payment_currency" | "rmb_payment_method"
  | "shipping_status" | "updated_at"> & Partial<Pick<Order, "is_refund_or_cancelled"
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
  if (balance.isPendingBalance) {
    return (
      <RecordPaymentForm
        key={order.updated_at}
        {...common}
        paidAmountRmb={balance.paidRmb}
        waivedAmountRmb={balance.waivedRmb}
        defaultCurrency={order.payment_currency}
        defaultRmbMethod={order.rmb_payment_method}
        shippingStatus={order.shipping_status}
        triggerLabel={paymentLabel}
      />
    );
  }
  if (!isPendingShippingStatus(order.shipping_status)) return null;
  return (
    <MarkShippedForm
      key={order.updated_at}
      {...common}
      initialShipping={{
        shipping_method: order.shipping_method ?? null,
        shipping_company: order.shipping_company ?? null,
        tracking_no: order.tracking_no ?? null,
        shipping_date: order.shipping_date ?? null,
        shipping_remark: order.shipping_remark ?? null,
      }}
      quantity={order.quantity}
      paymentStatus={order.payment_status}
      depositAmountRmb={order.deposit_amount_rmb}
      balanceRmb={balance.balanceRmb}
    />
  );
}
