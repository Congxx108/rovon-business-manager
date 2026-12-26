import Link from "next/link";
import { CostPanel } from "../../costs/panel";
import { ShipmentPanel } from "@/components/shipment-panel";
import { DeliveryFields } from "@/components/delivery-fields";
import { DeliveryConfirmation } from "@/components/delivery-confirmation";
import { OrderDetailTabs, type OrderCenterTabKey } from "@/components/order-detail-tabs";
import { catalogEnabled } from "@/lib/catalog/dataSource";
import { orderEditHref, orderListReturn } from "@/lib/order-navigation";
import { notFound } from "next/navigation";
import { FormField } from "@/components/form-field";
import { CustomerAutocompleteFields, OrderItemsInput, PaymentFields } from "@/components/order-form-controls";
import { OrderAttachmentsPanel } from "@/components/order-attachments-panel";
import { OrderDocChainCard } from "@/components/order-row-controls";
import { RecordPaymentForm } from "@/components/record-payment-form";
import { PageHeader } from "@/components/page-header";
import { ShippingStatusBadge } from "@/components/shipping-status-badge";
import {
  Badge,
  Button,
  FormSection,
  inputClassName,
  labelClassName,
  tableHeadClassName,
  tableRowClassName,
  tableShellClassName,
  textareaClassName,
} from "@/components/ui";
import { OrderFormShell } from "@/components/order-form-shell";
import { deleteOrderPayment, markOrderCancelled, updateOrderAction } from "@/app/(admin)/orders/actions";
import { getOrderById, getOrderItemsByOrderId, getOrderPaymentsByOrderId } from "@/lib/data";
import { readTradeDocsForOrder } from "@/lib/trade-documents/server";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { deliveryLabel } from "@/lib/fulfillment";
import { computeOrderBalance, formatPaymentCurrency } from "@/lib/payment";
import { SHIPPING_METHOD_OPTIONS, SHIPPING_STATUSES } from "@/lib/shipping";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const VALID_TABS = new Set<OrderCenterTabKey>(["shipments", "payments", "costs", "docs", "edit"]);

export default async function EditOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    tab?: string;
    error?: string;
    saved?: string;
    cancelled?: string;
    back?: string;
    shippingWarning?: string;
  }>;
}) {
  const { id } = await params;
  const { tab, error, saved, cancelled, shippingWarning, back } = await searchParams;
  const returnTo = orderListReturn(back) ?? "/orders";
  const returnLabel = returnTo.startsWith("/dashboard") ? "返回工作台" : "返回订单列表";
  const result = await getOrderById(id);
  const order = result.data;
  if (!order) notFound();

  const db = getSupabaseAdminClient();
  const [orderItemsResult, orderPaymentsResult, productLineOptions, linkedDocs, attachmentCountRes, batchCountRes] =
    await Promise.all([
      getOrderItemsByOrderId(order),
      getOrderPaymentsByOrderId(order.id),
      (await import("@/lib/catalog/sales-selection-server")).orderProductLineOptions(),
      readTradeDocsForOrder(order),
      db.from("order_attachments").select("id", { count: "exact", head: true }).eq("order_id", order.id),
      db
        .from("order_shipments")
        .select("id", { count: "exact", head: true })
        .eq("order_id", order.id)
        .eq("status", "confirmed"),
    ]);

  const balance = computeOrderBalance(order);
  const shipped = ["部分发货", "已发货"].includes(order.shipping_status);
  const managed =
    shipped &&
    order.legacy_partial_needs_reconcile !== undefined &&
    (order.legacy_partial_needs_reconcile || orderItemsResult.data.some((item) => item.shipped_qty));
  const deliveryHint = deliveryLabel(order);
  const batchCount = batchCountRes.error ? 0 : (batchCountRes.count ?? 0);
  const attachmentCount = attachmentCountRes.error ? 0 : (attachmentCountRes.count ?? 0);
  const methodOptions: string[] =
    order.shipping_method && !(SHIPPING_METHOD_OPTIONS as readonly string[]).includes(order.shipping_method)
      ? [order.shipping_method, ...SHIPPING_METHOD_OPTIONS]
      : [...SHIPPING_METHOD_OPTIONS];

  const defaultTab: OrderCenterTabKey =
    tab && VALID_TABS.has(tab as OrderCenterTabKey)
      ? (tab as OrderCenterTabKey)
      : error
        ? "edit"
        : order.legacy_partial_needs_reconcile || order.shipping_status === "部分发货"
          ? "shipments"
          : "shipments";

  const saveAction = updateOrderAction.bind(null, id);
  const cancelAction = markOrderCancelled.bind(null, id, returnTo);

  const shipmentsTabPanel = (
    <div className="space-y-4">
      {order.fulfillment_mode === "production" ? (
        <div className="ui-panel flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={order.production_stage === "已完工" ? "success" : "info"}>
              生产跟单 · {order.production_stage || "待排产"}
            </Badge>
            <span className="font-medium text-slate-800 tabular-nums">
              生产合格{" "}
              {orderItemsResult.data.reduce((n, i) => n + (i.supply_mode !== "spot" ? (i.ready_qty ?? 0) : 0), 0)} /{" "}
              {orderItemsResult.data.reduce((n, i) => n + (i.supply_mode !== "spot" ? i.quantity : 0), 0)} 件
            </span>
          </div>
          <Button href={`/production?order=${id}`} variant="secondary" className="h-8 px-3 text-xs">
            安排生产 / 验货 / 生产单 →
          </Button>
        </div>
      ) : null}

      {!orderItemsResult.error ? <ShipmentPanel order={order} items={orderItemsResult.data} /> : null}
      <DeliveryConfirmation order={order} />

      <div className="ui-panel p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">订单款式与发运进度（{orderItemsResult.data.length}）</h3>
          <Link href={`${orderEditHref(order.id, returnTo)}&tab=edit`} className="text-xs font-semibold text-blue-700 hover:underline">
            修改明细 →
          </Link>
        </div>
        <div className="mt-2.5 divide-y divide-slate-100 text-xs">
          {orderItemsResult.data.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">
                  {item.catalog_snapshot?.orderCode || item.manual_code || item.product_line}
                </span>
                <span className="text-slate-500">{item.product_line}</span>
                {item.color_breakdown ? (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{item.color_breakdown}</span>
                ) : null}
                {item.supply_mode && item.supply_mode !== "spot" ? (
                  <Badge tone="info">{item.supply_mode === "in_house" ? "自有生产" : "外协加工"}</Badge>
                ) : null}
              </div>
              <div className="flex items-center gap-3 tabular-nums text-slate-600">
                <span>订购 {item.quantity}</span>
                {item.supply_mode && item.supply_mode !== "spot" ? <span>合格 {item.ready_qty ?? 0}</span> : null}
                <span className="font-semibold text-slate-900">已发 {item.shipped_qty ?? 0}</span>
                <span>{formatRmb(Number(item.sales_amount_rmb ?? 0))}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  const paymentsTabPanel = (
    <section className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm shadow-slate-200/70">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-slate-950">分笔 / 跨币种收款台账</h2>
            {order.is_refund_or_cancelled ? (
              <Badge tone="danger">订单已取消/退款（历史流水只读保留）</Badge>
            ) : balance.isPendingBalance ? (
              <Badge tone={balance.isShippedUnpaid ? "danger" : "warning"}>
                待收尾款 {balance.dueLabel ?? formatRmb(balance.balanceRmb)}
              </Badge>
            ) : (
              <Badge tone="success">已付全款</Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            支持人民币、跨币种实收与外币合同原币银行手续费/减免核销，保存后自动更新订单付款状态与放货条件。
          </p>
        </div>
        {!order.is_refund_or_cancelled && order.payments_tracked !== undefined ? (
          <RecordPaymentForm
            contract={balance.contract}
            key={order.updated_at}
            orderId={order.id}
            orderNo={order.order_no}
            customerName={order.customer_name}
            country={order.country}
            salesAmountRmb={balance.effectiveSales}
            paidAmountRmb={balance.paidRmb}
            waivedAmountRmb={balance.waivedRmb}
            creditRmb={balance.creditRmb}
            defaultCurrency={order.payment_currency}
            defaultRmbMethod={order.rmb_payment_method}
            shippingStatus={order.shipping_status}
            returnTo={`${orderEditHref(order.id, returnTo)}&tab=payments&saved=1`}
            triggerLabel={balance.isPendingBalance ? "登记收款 / 核销尾款" : "补录收款记录"}
          />
        ) : null}
      </div>

      {orderPaymentsResult.tableMissing || order.payments_tracked === undefined ? (
        <p className="mt-3 text-xs text-amber-700">数据库执行收款和发货校验迁移后，即可登记和更正分笔收款。</p>
      ) : orderPaymentsResult.data.length > 0 ? (
        <div className={`mt-4 ${tableShellClassName}`}>
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className={tableHeadClassName}>
              <tr>
                <th className="px-4 py-2.5 font-medium">收款日期</th>
                <th className="px-4 py-2.5 font-medium">类型</th>
                <th className="px-4 py-2.5 font-medium">实收币种 / 外币金额</th>
                <th className="px-4 py-2.5 text-right font-medium">折合 RMB</th>
                <th className="px-4 py-2.5 font-medium">备注 / 核销原因</th>
                <th className="px-4 py-2.5 font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {orderPaymentsResult.data.map((row) => (
                <tr key={row.id} className={tableRowClassName}>
                  <td className="px-4 py-2.5 tabular-nums">{formatDate(row.payment_date)}</td>
                  <td className="px-4 py-2.5 font-medium">{row.payment_type}</td>
                  <td className="px-4 py-2.5 tabular-nums">
                    {Number(row.amount_rmb ?? 0) === 0 && Number(row.contract_waived ?? 0) > 0 ? (
                      <span className="font-medium text-amber-800">
                        原币核销 {order.contract_currency} {Number(row.contract_waived).toFixed(2)}
                      </span>
                    ) : (
                      <>
                        {formatPaymentCurrency(row.payment_currency)}
                        {row.foreign_amount !== null ? ` ${row.foreign_amount}` : ""}
                        {row.contract_applied != null &&
                          order.contract_currency &&
                          formatPaymentCurrency(row.payment_currency) !== order.contract_currency && (
                            <p className="text-xs text-slate-500">
                              折抵 {order.contract_currency} {row.contract_applied}
                            </p>
                          )}
                        {Number(row.contract_waived ?? 0) > 0 ? (
                          <p className="text-xs text-amber-800">
                            + 原币核销 {order.contract_currency} {Number(row.contract_waived).toFixed(2)}
                          </p>
                        ) : null}
                        {row.rmb_payment_method ? ` · ${row.rmb_payment_method}` : ""}
                      </>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right font-medium tabular-nums">
                    {formatRmb(Number(row.amount_rmb ?? 0))}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {row.remark ?? "-"}
                    {Number(row.waived_rmb ?? 0) > 0 ? (
                      <p className="mt-1 text-xs text-amber-800">
                        减免 {formatRmb(Number(row.waived_rmb))} · {row.waiver_reason}
                      </p>
                    ) : Number(row.contract_waived ?? 0) > 0 && row.waiver_reason ? (
                      <p className="mt-1 text-xs text-amber-800">原币核销原因：{row.waiver_reason}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-2.5">
                    {order.is_refund_or_cancelled ? (
                      <span className="text-xs text-slate-400">已归档</span>
                    ) : (
                      <form action={deleteOrderPayment.bind(null, order.id, row.id, returnTo)}>
                        {shipped && order.legacy_partial_needs_reconcile !== undefined ? (
                          <details>
                            <summary className="cursor-pointer text-xs text-rose-700">删除已发单收款</summary>
                            <label className="block text-xs text-rose-700">
                              可能产生未结尾款，请输入“确认删除”
                              <input name="confirm_shipped" required pattern="确认删除" className={inputClassName} />
                            </label>
                            <button className="mt-1 text-xs font-semibold text-rose-700" type="submit">
                              确认删除收款
                            </button>
                          </details>
                        ) : (
                          <button type="submit" className="cursor-pointer text-xs font-semibold text-rose-700 hover:underline">
                            删除
                          </button>
                        )}
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-3 text-sm text-slate-500">
          暂未登记分笔收款明细（当前订单汇总：{order.payment_status}
          {order.payment_status === "定金"
            ? `，已收定金 ${formatRmb(balance.paidRmb)}，应收尾款 ${balance.dueLabel ?? formatRmb(balance.balanceRmb)}`
            : ""}
          ）。
        </p>
      )}
    </section>
  );

  const costsTabPanel = !orderItemsResult.error ? (
    <CostPanel order={order} items={orderItemsResult.data} defaultOpen />
  ) : (
    <p className="text-sm text-rose-700">订单明细读取失败，暂无法核算成本。</p>
  );

  const docsTabPanel = (
    <div className="space-y-4">
      <OrderDocChainCard cancelled={order.is_refund_or_cancelled} orderId={order.id} docs={linkedDocs} />
      <OrderAttachmentsPanel orderId={order.id} />
    </div>
  );

  const editTabPanel = (
    <div className="space-y-5">
      <OrderFormShell
        confirmCreditCancellation={
          !order.is_refund_or_cancelled && Boolean(order.sample_credit_applied_rmb || order.source_sample_id)
        }
        action={saveAction}
        initialError={error ?? null}
        initialCountry={order.country ?? ""}
      >
        <input type="hidden" name="back" value={returnTo} />
        <FormSection title="基础信息">
          <div className="business-field-grid order-basic-grid">
            <FormField label="订单日期" name="order_date" type="date" required defaultValue={order.order_date} />
            <FormField label="订单编号" name="order_no" required defaultValue={order.order_no} />
            <CustomerAutocompleteFields
              defaultCustomerId={order.customer_id}
              defaultCustomerName={order.customer_name}
              defaultContact={order.contact}
              defaultCountry={order.country}
            />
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

        {order.delivery_milestone ? <DeliveryFields order={order} /> : null}

        <FormSection
          title="付款与外币合同设置"
          description="分笔收款与减免请在「收款台账」Tab 操作；如外币合同中途加减款，可在此直接调整原币合同总额。"
        >
          <div className="business-field-grid order-payment-grid">
            {order.payments_tracked || (order.legacy_partial_needs_reconcile !== undefined && order.payment_status === "定金") ? (
              <div className="col-span-full space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700">
                  {balance.contract ? (
                    <span className="font-semibold text-slate-900">
                      外币合同 {balance.contract.currency} {balance.contract.amount.toFixed(2)}（待收{" "}
                      {balance.contract.currency} {balance.contract.due.toFixed(2)}）
                    </span>
                  ) : null}
                  <span>已实收 {formatRmb(balance.paidRmb)}</span>
                  <span>样费抵扣 {formatRmb(balance.creditRmb)}</span>
                  <span>已减免 {formatRmb(balance.waivedRmb)}</span>
                  {!balance.contract ? <span>应收 {formatRmb(balance.balanceRmb)}</span> : null}
                </div>
                {balance.contract ? (
                  <div className="grid max-w-md gap-2 sm:grid-cols-2">
                    <label className={labelClassName}>
                      调整合同总额（{balance.contract.currency}）
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        name="contract_amount"
                        defaultValue={balance.contract.amount}
                        className={inputClassName}
                      />
                    </label>
                    <input type="hidden" name="contract_currency" value={balance.contract.currency} />
                  </div>
                ) : null}
                <input type="hidden" name="payment_status" value={order.payment_status} />
                <input type="hidden" name="deposit_amount_rmb" value={order.deposit_amount_rmb ?? 0} />
                <input type="hidden" name="payment_currency" value={order.payment_currency ?? ""} />
                <input type="hidden" name="rmb_payment_method" value={order.rmb_payment_method ?? ""} />
                <input type="hidden" name="payment_remark" value={order.payment_remark ?? ""} />
              </div>
            ) : (
              <PaymentFields
                defaultPaymentStatus={order.payment_status}
                defaultDepositAmount={order.deposit_amount_rmb}
                defaultPaymentCurrency={order.payment_currency}
                defaultRmbPaymentMethod={order.rmb_payment_method}
                defaultPaymentRemark={order.payment_remark}
              />
            )}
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
            <textarea name="remark" defaultValue={order.remark ?? ""} className={`${textareaClassName} min-h-[110px]`} />
          </label>
        </FormSection>

        {managed ? (
          <div className="ui-panel p-4 text-sm">
            {(["shipping_status", "shipping_method", "shipping_company", "tracking_no", "shipping_date", "shipping_remark"] as const).map((name) => (
              <input key={name} type="hidden" name={name} value={order[name] ?? ""} />
            ))}
            <span className="text-slate-600">本单已由「履约与出货」批次引擎管理物流状态，请在「履约与出货」Tab 操作发货或冲销。</span>
          </div>
        ) : (
          <FormSection
            title="发货基础信息（未进入批次前可预填）"
            description="常规发货建议直接在「履约与出货」Tab 登记出货批次（支持分批、上传底单 AI OCR 与生成批次单据）。"
          >
            <div className="business-field-grid">
              <SelectField
                label="发货状态"
                name="shipping_status"
                defaultValue={order.shipping_status ?? "未发货"}
                options={SHIPPING_STATUSES.filter((s) => (shipped ? s === order.shipping_status : s !== "部分发货"))}
              />
              <SelectField
                label="物流方式"
                name="shipping_method"
                defaultValue={order.shipping_method ?? ""}
                options={methodOptions}
                emptyLabel="未填写"
              />
              <FormField label="物流/快运公司" name="shipping_company" defaultValue={order.shipping_company ?? ""} />
              <FormField label="物流单号/货运单号" name="tracking_no" defaultValue={order.tracking_no ?? ""} />
              <FormField label="发货日期" name="shipping_date" type="date" defaultValue={order.shipping_date ?? ""} />
            </div>
            <div className="mt-3">
              <FormField label="发货备注" name="shipping_remark" textarea rows={2} defaultValue={order.shipping_remark ?? ""} />
            </div>
          </FormSection>
        )}

        <div className="sticky bottom-0 z-10 -mx-2 mt-6 flex flex-wrap justify-end gap-3 rounded-t-2xl border border-slate-200 bg-white/92 px-3 py-3 shadow-lg shadow-slate-900/5 backdrop-blur">
          <Button href={returnTo} variant="secondary">
            {returnLabel}
          </Button>
          <Button type="submit">保存订单修改</Button>
        </div>
      </OrderFormShell>

      {!order.is_refund_or_cancelled ? (
        <form action={cancelAction} className="max-w-none rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-amber-900">
              标记取消/退款后将刷新客户统计，历史收款台账保留为只读；如有样费抵扣或报价折价，可在样品页释放额度。
            </p>
            <Button type="submit" variant="warning">
              标记为取消/退款
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );

  return (
    <>
      <PageHeader
        title={`订单运营中心 · ${order.order_no}`}
        description={`${order.customer_name}${order.country ? ` · ${order.country}` : ""} · 下单 ${formatDate(order.order_date)}`}
        actions={
          <>
            {order.customer_id ? (
              <Button href={`/customers/${order.customer_id}`} variant="ghost">
                客户档案
              </Button>
            ) : null}
            <Button href={returnTo} variant="secondary">
              {returnLabel}
            </Button>
          </>
        }
      />

      {/* Compact Dual-Currency & Status Summary Strip */}
      <section className="mb-4 rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-sm shadow-slate-200/50">
        <div className="flex flex-wrap items-center gap-2">
          <ShippingStatusBadge value={order.shipping_status} cancelled={order.is_refund_or_cancelled} />
          {!order.is_refund_or_cancelled ? (
            balance.isPendingBalance ? (
              <Badge tone={balance.isShippedUnpaid ? "danger" : "warning"}>
                待收尾款 {balance.dueLabel ?? formatRmb(balance.balanceRmb)}
              </Badge>
            ) : (
              <Badge tone="success">款项已结清</Badge>
            )
          ) : null}
          {order.fulfillment_mode === "production" ? (
            <Badge tone={order.production_stage === "已完工" ? "success" : "info"}>
              生产：{order.production_stage || "待排产"}
            </Badge>
          ) : (
            <Badge tone="neutral">现货快单</Badge>
          )}
          {deliveryHint ? (
            <Badge tone={deliveryHint.includes("逾期") ? "danger" : "info"}>{deliveryHint}</Badge>
          ) : null}
          {balance.contract ? (
            <Badge tone="info">外币合同 {balance.contract.currency}</Badge>
          ) : null}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <SummaryMetric
            label={balance.contract ? `合同总额 (${balance.contract.currency})` : "订单总额 (RMB)"}
            value={
              balance.contract
                ? `${balance.contract.currency} ${balance.contract.amount.toFixed(2)}`
                : formatRmb(Number(order.sales_amount_rmb ?? 0))
            }
            sub={
              balance.contract
                ? `折算口径 ${formatRmb(Number(order.sales_amount_rmb ?? 0))} · ${formatNumber(order.quantity)} 件`
                : `${formatNumber(order.quantity)} 件`
            }
          />
          <SummaryMetric
            label="累计人民币实收"
            value={formatRmb(balance.paidRmb)}
            tone="emerald"
            sub={
              balance.creditRmb > 0 || balance.waivedRmb > 0
                ? [
                    balance.creditRmb > 0 ? `样费抵 ${formatRmb(balance.creditRmb)}` : "",
                    balance.waivedRmb > 0 ? `减免 ${formatRmb(balance.waivedRmb)}` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : `${orderPaymentsResult.data.length} 笔收款记录`
            }
          />
          <SummaryMetric
            label={balance.contract ? `待收合同余款 (${balance.contract.currency})` : "待收尾款 (RMB)"}
            value={
              order.is_refund_or_cancelled
                ? "已取消"
                : balance.dueLabel ?? formatRmb(balance.balanceRmb)
            }
            tone={balance.isPendingBalance ? "amber" : "slate"}
            sub={
              balance.contract && balance.balanceRmb > 0
                ? `折算约 ${formatRmb(balance.balanceRmb)}`
                : balance.isPendingBalance
                  ? "结清后即可正常放货"
                  : "已无应收余额"
            }
          />
          <SummaryMetric
            label="成本核算状态"
            value={order.cost_status ?? "未填"}
            tone={order.cost_status === "已核实" ? "emerald" : order.cost_status === "估算" ? "amber" : "slate"}
            sub={`单据 ${linkedDocs.length} 份 · 凭证 ${attachmentCount} 个`}
          />
        </div>
      </section>

      {orderItemsResult.error ? <Message tone="error" text={`订单明细读取失败：${orderItemsResult.error}`} /> : null}
      {saved ? (
        <Message
          tone="success"
          text={cancelled ? "订单已标记为取消/退款，客户统计已刷新。" : "订单已更新，客户统计已刷新。"}
          detail={
            shippingWarning && !order.is_refund_or_cancelled
              ? "已标记发货，建议补充物流方式、单号或发货日期，避免后续混淆。"
              : undefined
          }
        />
      ) : null}

      <OrderDetailTabs
        initialTab={defaultTab}
        tabs={[
          {
            key: "shipments",
            label: "履约与出货",
            badge: order.legacy_partial_needs_reconcile ? "待核对" : batchCount > 0 ? batchCount : null,
            tone: order.legacy_partial_needs_reconcile ? "danger" : batchCount > 0 ? "info" : "neutral",
          },
          {
            key: "payments",
            label: "收款台账",
            badge: balance.isPendingBalance ? "待收款" : orderPaymentsResult.data.length || null,
            tone: balance.isShippedUnpaid ? "danger" : balance.isPendingBalance ? "warning" : "success",
          },
          {
            key: "costs",
            label: "成本与利润",
            badge: order.cost_status && order.cost_status !== "未填" ? order.cost_status : null,
            tone: order.cost_status === "已核实" ? "success" : "neutral",
          },
          {
            key: "docs",
            label: "单据与附件",
            badge: linkedDocs.length + attachmentCount || null,
          },
          {
            key: "edit",
            label: "修改订单与明细",
            badge: error ? "有错误" : null,
            tone: error ? "danger" : "neutral",
          },
        ]}
        panels={{
          shipments: shipmentsTabPanel,
          payments: paymentsTabPanel,
          costs: costsTabPanel,
          docs: docsTabPanel,
          edit: editTabPanel,
        }}
      />
    </>
  );
}

function SummaryMetric({
  label,
  value,
  sub,
  tone = "slate",
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "slate" | "emerald" | "amber";
}) {
  const valueClass =
    tone === "emerald"
      ? "text-emerald-700"
      : tone === "amber"
        ? "text-amber-700"
        : "text-slate-950";
  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
      <div className="text-[11px] font-medium text-slate-500">{label}</div>
      <div className={`mt-0.5 truncate text-base font-bold tabular-nums ${valueClass}`} title={value}>
        {value}
      </div>
      {sub ? (
        <div className="mt-0.5 truncate text-[11px] text-slate-500 tabular-nums" title={sub}>
          {sub}
        </div>
      ) : null}
    </div>
  );
}

function Message({ tone, text, detail }: { tone: "success" | "error"; text: string; detail?: string }) {
  const className =
    tone === "success"
      ? "mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
      : "mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800";
  return (
    <div className={className}>
      <div>{text}</div>
      {detail ? <div className="mt-1.5 text-amber-800">{detail}</div> : null}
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
      <select name={name} defaultValue={defaultValue ?? ""} className={inputClassName}>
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
