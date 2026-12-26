import Link from "next/link";
import { CostPanel } from "../../costs/panel";
import { ShipmentPanel } from "@/components/shipment-panel";
import { DeliveryFields } from "@/components/delivery-fields";
import { DeliveryConfirmation } from "@/components/delivery-confirmation";
import { catalogEnabled } from "@/lib/catalog/dataSource";
import { orderEditHref, orderListReturn } from "@/lib/order-navigation";
import { notFound } from "next/navigation";
import { FormField } from "@/components/form-field";
import { CustomerAutocompleteFields, OrderItemsInput, PaymentFields } from "@/components/order-form-controls";
import { OrderAttachmentsPanel } from "@/components/order-attachments-panel";
import { OrderDocChainCard } from "@/components/order-row-controls";
import { RecordPaymentForm } from "@/components/record-payment-form";
import { PageHeader } from "@/components/page-header";
import { Badge, Button, FormSection, inputClassName, labelClassName, tableHeadClassName, tableRowClassName, tableShellClassName, textareaClassName } from "@/components/ui";
import { OrderFormShell } from "@/components/order-form-shell";
import { deleteOrderPayment, markOrderCancelled, updateOrderAction } from "@/app/(admin)/orders/actions";
import { getOrderById, getOrderItemsByOrderId, getOrderPaymentsByOrderId } from "@/lib/data";
import { readTradeDocsForOrder } from "@/lib/trade-documents/server";
import { formatDate, formatRmb } from "@/lib/format";
import { computeOrderBalance, formatPaymentCurrency } from "@/lib/payment";
import { SHIPPING_METHODS, SHIPPING_STATUSES } from "@/lib/shipping";

export const dynamic = "force-dynamic";

export default async function EditOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string; cancelled?: string; back?: string; shippingWarning?: string }>;
}) {
  const { id } = await params;
  const { error, saved, cancelled, shippingWarning, back } = await searchParams;
  const returnTo = orderListReturn(back) ?? "/orders";
  const returnLabel = returnTo.startsWith("/dashboard") ? "返回工作台" : "返回订单列表";
  const result = await getOrderById(id);
  const order = result.data;
  if (!order) notFound();
  const [orderItemsResult, orderPaymentsResult, productLineOptions, linkedDocs] = await Promise.all([
    getOrderItemsByOrderId(order),
    getOrderPaymentsByOrderId(order.id),
    (await import("@/lib/catalog/sales-selection-server")).orderProductLineOptions(),
    readTradeDocsForOrder(order),
  ]);
  const balance = computeOrderBalance(order);
  const shipped = ["部分发货", "已发货"].includes(order.shipping_status);
  const managed = shipped && order.legacy_partial_needs_reconcile !== undefined &&
    (order.legacy_partial_needs_reconcile || orderItemsResult.data.some(item => item.shipped_qty));


  const saveAction = updateOrderAction.bind(null, id);
  const cancelAction = markOrderCancelled.bind(null, id, returnTo);

  return (
    <>
      <PageHeader
        title={`编辑订单 · ${order.order_no}`}
        description="修改订单后会自动刷新客户统计。删除订单暂不做物理删除，请使用取消/退款标记。"
        actions={<>
          {order.customer_id ? <Button href={`/customers/${order.customer_id}`} variant="ghost">客户档案</Button> : null}
          <Button href={returnTo} variant="secondary">{returnLabel}</Button>
        </>}
      />

      <OrderDocChainCard cancelled={order.is_refund_or_cancelled} orderId={order.id} docs={linkedDocs} />

      {orderItemsResult.error ? <Message tone="error" text={`订单明细读取失败：${orderItemsResult.error}`} /> : null}
      {saved ? (
        <Message
          tone="success"
          text={cancelled ? "订单已标记为取消/退款，客户统计已刷新。" : "订单已更新，客户统计已刷新。"}
          detail={shippingWarning && !order.is_refund_or_cancelled ? "已标记发货，建议补充物流方式、单号或发货日期，避免后续混淆。" : undefined}
        />
      ) : null}

      {order.fulfillment_mode==="production" && <div className="ui-panel flex flex-wrap justify-between gap-2 p-4 text-sm">
        <strong>{order.production_stage||"待排产"} · 生产合格 {orderItemsResult.data.reduce((n,i)=>n+(i.supply_mode!=="spot"?i.ready_qty??0:0),0)}
        / {orderItemsResult.data.reduce((n,i)=>n+(i.supply_mode!=="spot"?i.quantity:0),0)} 件</strong>
        <Link prefetch={false} className="text-blue-700" href={"/production?order="+id}>安排生产 / 验货 / 生产单 →</Link>
      </div>}
      <OrderFormShell confirmCreditCancellation={!order.is_refund_or_cancelled && !!(order.sample_credit_applied_rmb || order.source_sample_id)} action={saveAction} initialError={error ?? null} initialCountry={order.country ?? ""}>
        <input type="hidden" name="back" value={returnTo} />
        <FormSection title="基础信息">
          <div className="business-field-grid order-basic-grid">
            <FormField label="订单日期" name="order_date" type="date" required defaultValue={order.order_date} />
            <FormField label="订单编号" name="order_no" required defaultValue={order.order_no} />
            <CustomerAutocompleteFields defaultCustomerId={order.customer_id} defaultCustomerName={order.customer_name} defaultContact={order.contact} defaultCountry={order.country} />
          </div>
        </FormSection>

        <FormSection title="商品明细">
          <input type="hidden" name="order_updated_at" value={order.updated_at} />
          <OrderItemsInput
            defaultItems={orderItemsResult.data}
            catalogAvailable={catalogEnabled()}
            productLineOptions={productLineOptions}
          />
        </FormSection>

        {order.delivery_milestone && <DeliveryFields order={order}/>}
        <FormSection title="付款状态" description="付款和取消/退款信息会保留记录；取消/退款订单不计入销售、数量和客户统计。">
          <div className="business-field-grid order-payment-grid">
            {order.payments_tracked || (order.legacy_partial_needs_reconcile!==undefined && order.payment_status==="定金") ? (
              <div className="col-span-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                {balance.contract && <>合同 {balance.contract.currency} {balance.contract.amount} · </>}已实收 {formatRmb(balance.paidRmb)} · 样费抵扣 {formatRmb(balance.creditRmb)} · 已减免 {formatRmb(balance.waivedRmb)} · 应收 {balance.dueLabel ?? formatRmb(balance.balanceRmb)}
                <p className="mt-1 text-xs text-slate-600">请在下方台账登记收款。</p>
                <input type="hidden" name="payment_status" value={order.payment_status} />
                <input type="hidden" name="deposit_amount_rmb" value={order.deposit_amount_rmb ?? 0} />
                <input type="hidden" name="payment_currency" value={order.payment_currency ?? ""} />
                <input type="hidden" name="rmb_payment_method" value={order.rmb_payment_method ?? ""} />
                <input type="hidden" name="payment_remark" value={order.payment_remark ?? ""} />
              </div>
            ) : <PaymentFields
              defaultPaymentStatus={order.payment_status}
              defaultDepositAmount={order.deposit_amount_rmb}
              defaultPaymentCurrency={order.payment_currency}
              defaultRmbPaymentMethod={order.rmb_payment_method}
              defaultPaymentRemark={order.payment_remark}
            />}
              <label className="flex h-10 items-center gap-2 self-end rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700">
                <input
                  name="is_refund_or_cancelled"
                  type="checkbox"
                  defaultChecked={order.is_refund_or_cancelled}
                  className="h-4 w-4 rounded border-slate-300"
                />
                是否取消/退款
              </label>
          </div>
        </FormSection>

        <FormSection title="备注">
          <label className={labelClassName}>
            备注
            <textarea name="remark" defaultValue={order.remark ?? ""} className={`${textareaClassName} min-h-[120px]`} />
          </label>
        </FormSection>

        {managed ? <div className="ui-panel p-4 text-sm">
          {(["shipping_status","shipping_method","shipping_company","tracking_no","shipping_date","shipping_remark"] as const).map(name=>
            <input key={name} type="hidden" name={name} value={order[name]??""}/>)}
          <a className={order.legacy_partial_needs_reconcile?"font-semibold text-rose-700":"text-blue-700"} href="#shipments">
            {order.legacy_partial_needs_reconcile?"历史已发数量待核对":order.shipping_status} · 查看批次与物流 →
          </a>
        </div> : <FormSection title="发货信息" description="这里是避免重复发货和漏发货的关键字段。已发货但信息不完整时仍可保存，系统会给出提醒。">
          <div className="business-field-grid">
            <SelectField label="发货状态" name="shipping_status" defaultValue={order.shipping_status ?? "未发货"} options={SHIPPING_STATUSES.filter(s => shipped ? s===order.shipping_status : s!=="部分发货")} />
            <SelectField label="物流方式" name="shipping_method" defaultValue={order.shipping_method ?? ""} options={SHIPPING_METHODS} emptyLabel="未填写" />
            <FormField label="物流/快运公司" name="shipping_company" defaultValue={order.shipping_company ?? ""} />
            <FormField label="物流单号/货运单号" name="tracking_no" defaultValue={order.tracking_no ?? ""} />
            <FormField label="发货日期" name="shipping_date" type="date" defaultValue={order.shipping_date ?? ""} />
          </div>
          <div className="mt-3">
            <FormField label="发货备注" name="shipping_remark" textarea rows={3} defaultValue={order.shipping_remark ?? ""} />
          </div>
        </FormSection>}

        <div className="sticky bottom-0 z-10 -mx-2 mt-6 flex flex-wrap justify-end gap-3 rounded-t-2xl border border-slate-200 bg-white/92 px-3 py-3 shadow-lg shadow-slate-900/5 backdrop-blur">
          <Button href={returnTo} variant="secondary">{returnLabel}</Button>
          <Button type="submit">保存订单</Button>
        </div>
      </OrderFormShell>
      {!orderItemsResult.error && <ShipmentPanel order={order} items={orderItemsResult.data}/>}
      <DeliveryConfirmation order={order}/>

      {!order.is_refund_or_cancelled ? (
        <section className="mt-5 rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm shadow-slate-200/70">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-slate-950">分笔 / 跨币种收款台账</h2>
                {balance.isPendingBalance ? (
                  <Badge tone={balance.isShippedUnpaid ? "danger" : "warning"}>
                    待收尾款 {balance.dueLabel ?? formatRmb(balance.balanceRmb)}
                  </Badge>
                ) : (
                  <Badge tone="success">已付全款</Badge>
                )}
              </div>
              <p className="mt-1 text-sm text-slate-500">
                适用于定金与尾款使用不同币种或分次收款的订单；登记收款会自动汇总更新上方付款状态。
              </p>
            </div>
            {order.payments_tracked !== undefined && <RecordPaymentForm contract={balance.contract}
              key={order.updated_at}
              orderId={order.id}
              orderNo={order.order_no}
              customerName={order.customer_name}
              country={order.country}
              salesAmountRmb={balance.effectiveSales}
              paidAmountRmb={balance.paidRmb}
              waivedAmountRmb={balance.waivedRmb} creditRmb={balance.creditRmb}
              defaultCurrency={order.payment_currency}
              defaultRmbMethod={order.rmb_payment_method}
              shippingStatus={order.shipping_status}
              returnTo={orderEditHref(order.id, returnTo) + "&saved=1"}
              triggerLabel={balance.isPendingBalance ? "登记收款 / 结清尾款" : "补录收款记录"}
            />}
          </div>
          {orderPaymentsResult.tableMissing || order.payments_tracked === undefined ? (
            <p className="mt-3 text-xs text-amber-700">
              数据库执行收款和发货校验迁移后，即可登记和更正分笔收款。
            </p>
          ) : orderPaymentsResult.data.length > 0 ? (
            <div className={`mt-4 ${tableShellClassName}`}>
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className={tableHeadClassName}>
                  <tr>
                    <th className="px-4 py-2.5 font-medium">收款日期</th>
                    <th className="px-4 py-2.5 font-medium">类型</th>
                    <th className="px-4 py-2.5 font-medium">实收币种 / 外币金额</th>
                    <th className="px-4 py-2.5 text-right font-medium">折合 RMB</th>
                    <th className="px-4 py-2.5 font-medium">备注</th>
                    <th className="px-4 py-2.5 font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {orderPaymentsResult.data.map((row) => (
                    <tr key={row.id} className={tableRowClassName}>
                      <td className="px-4 py-2.5">{formatDate(row.payment_date)}</td>
                      <td className="px-4 py-2.5 font-medium">{row.payment_type}</td>
                      <td className="px-4 py-2.5">
                        {formatPaymentCurrency(row.payment_currency)}
                        {row.foreign_amount !== null ? ` ${row.foreign_amount}` : ""}
                        {row.contract_applied != null && order.contract_currency && formatPaymentCurrency(row.payment_currency)!==order.contract_currency &&
                          <p>折抵 {order.contract_currency} {row.contract_applied}</p>}
                        {row.rmb_payment_method ? ` · ${row.rmb_payment_method}` : ""}
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium">{formatRmb(Number(row.amount_rmb ?? 0))}</td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {row.remark ?? "-"}
                        {Number(row.waived_rmb ?? 0) > 0 && (
                          <p className="mt-1 text-amber-800">减免 {formatRmb(Number(row.waived_rmb))} · {row.waiver_reason}</p>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <form action={deleteOrderPayment.bind(null, order.id, row.id, returnTo)}>
                          {shipped && order.legacy_partial_needs_reconcile !== undefined ? (
                            <details>
                              <summary className="cursor-pointer text-xs text-rose-700">删除已发单收款</summary>
                              <label className="block text-xs text-rose-700">可能产生未结尾款，请输入“确认删除”
                                <input name="confirm_shipped" required pattern="确认删除" className={inputClassName}/>
                              </label>
                              <button className="text-xs font-semibold text-rose-700" type="submit">确认删除收款</button>
                            </details>
                          ) : <button type="submit" className="text-xs font-semibold text-rose-700">删除</button>}
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-500">
              暂未登记分笔收款明细（当前订单汇总：{order.payment_status}
              {order.payment_status === "定金" ? `，已收定金 ${formatRmb(balance.paidRmb)}，应收尾款 ${balance.dueLabel ?? formatRmb(balance.balanceRmb)}` : ""}
              ）。
            </p>
          )}
        </section>
      ) : null}

      {!orderItemsResult.error && <CostPanel order={order} items={orderItemsResult.data} />}
      <OrderAttachmentsPanel orderId={order.id} />

      {!order.is_refund_or_cancelled ? (
        <form action={cancelAction} className="mt-5 max-w-none rounded-lg border border-amber-200 bg-amber-50 p-4 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-amber-900">取消后将刷新客户统计。如有样费抵扣或报价折价，请在台账中手动释放或退款。</p>
            <Button type="submit" variant="warning">标记为取消/退款</Button>
          </div>
        </form>
      ) : null}
    </>
  );
}

function Message({ tone, text, detail }: { tone: "success" | "error"; text: string; detail?: string }) {
  const className =
    tone === "success"
      ? "mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
      : "mb-4 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800";
  return (
    <div className={className}>
      <div>{text}</div>
      {detail ? <div className="mt-2 text-amber-800">{detail}</div> : null}
    </div>
  );
}

function SelectField({
  label,
  name,
  options,
  defaultValue,
  emptyLabel,
}: {
  label: string;
  name: string;
  options: readonly string[];
  defaultValue?: string;
  emptyLabel?: string;
}) {
  return (
    <label className={labelClassName}>
      {label}
      <select
        name={name}
        defaultValue={defaultValue ?? ""}
        className={inputClassName}
      >
        {emptyLabel ? <option value="">{emptyLabel}</option> : null}
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}
