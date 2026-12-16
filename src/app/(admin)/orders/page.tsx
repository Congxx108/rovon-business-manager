import { MarkShippedForm } from "@/components/mark-shipped-form";
import { OrderQuickTrigger } from "@/components/order-quick-drawer";
import { RecordPaymentForm } from "@/components/record-payment-form";
import { PageHeader } from "@/components/page-header";
import { StatusNote } from "@/components/status-note";
import { Badge, Button, FilterBar, inputClassName, labelClassName, tableHeadClassName, tableShellClassName } from "@/components/ui";
import { ShippingStatusBadge } from "@/components/shipping-status-badge";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { getOrderFilterOptions, getOrders, getRepeatOrderIds } from "@/lib/data";
import { isPendingShippingStatus } from "@/lib/shipping";
import { computeOrderBalance, formatPaymentCurrency } from "@/lib/payment";
import type { CSSProperties } from "react";

export const dynamic = "force-dynamic";

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{
    country?: string;
    productLine?: string;
    month?: string;
    shippingStatus?: string;
    pendingShipping?: string;
    pendingBalance?: string;
    ready?: string;
    shippedUnpaid?: string;
    search?: string;
    page?: string;
    savedOrderNo?: string;
  }>;
}) {
  const { page, savedOrderNo, ...filters } = await searchParams;
  const pageSize = 50;
  const currentPage = Math.max(1, Number(page ?? "1") || 1);
  const offset = (currentPage - 1) * pageSize;
  const search = filters.search?.trim();
  const hasOtherFilters = [filters.country, filters.productLine, filters.month, filters.shippingStatus, filters.pendingShipping, filters.pendingBalance, filters.ready, filters.shippedUnpaid].some((value) => value?.trim());
  const hasFilters = Boolean(search || hasOtherFilters);
  const searchOnlyHref = `/orders?${new URLSearchParams({ search: search ?? "" })}`;
  const [result, filterOptions] = await Promise.all([
    getOrders(filters, pageSize, offset),
    getOrderFilterOptions(),
  ]);
  const repeatOrderIds = result.repeatIds ?? await getRepeatOrderIds(result.data);
  const paymentTextUnits = Math.max(8, ...result.data.map((order) => [...paymentLabel(order.payment_status, Number(order.deposit_amount_rmb ?? 0))].reduce((units, character) => units + (character.charCodeAt(0) > 127 ? 2 : 1), 0)));
  const paymentWidth = `max(128px, calc(${paymentTextUnits}ch + 32px))`;
  const paginationHref = (targetPage: number) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value) params.set(key, value);
    });
    if (targetPage > 1) params.set("page", String(targetPage));
    const query = params.toString();
    return `/orders${query ? `?${query}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="订单管理"
        description="记录已验证的核心订单字段，销售统计会自动排除取消/退款订单。"
        actionHref="/orders/new"
        actionLabel="新增订单"
        secondaryActionHref="/orders/import"
        secondaryActionLabel="导入订单"
        actions={<Button href="/api/orders/export" variant="secondary">导出订单 CSV</Button>}
      />
      <StatusNote configured={result.configured} error={result.error ?? filterOptions.error} />
      {savedOrderNo ? <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">订单 {savedOrderNo} 保存成功，已刷新客户统计。</div> : null}
      <FilterBar className="list-filter-panel">
      <form className="list-filter-form order-filter-form" action="/orders">
        <label className={`${labelClassName} list-filter-search`}>
          搜索
          <input
            name="search"
            defaultValue={filters.search ?? ""}
            placeholder="客户名 / 联系方式 / 订单编号 / 物流或货运单号"
            className={inputClassName}
          />
        </label>
        <FilterSelect label="国家/渠道" name="country" value={filters.country} options={filterOptions.data.countries} />
        <FilterSelect label="产品线" name="productLine" value={filters.productLine} options={filterOptions.data.productLines} />
        <FilterSelect label="月份" name="month" value={filters.month} options={filterOptions.data.months} />
        <FilterSelect label="发货状态" name="shippingStatus" value={filters.shippingStatus} options={filterOptions.data.shippingStatuses} />
        <div className="list-filter-actions">
          <Button type="submit">筛选</Button>
          <Button href="/orders?pendingShipping=1" variant="warning">待发货订单</Button>
          <Button href="/orders?pendingBalance=1" variant={filters.pendingBalance === "1" ? "danger" : "secondary"}>待收尾款</Button>
          <Button href="/orders" variant="secondary">清空</Button>
        </div>
      </form>
      </FilterBar>

      <div className={`${tableShellClassName} order-list-shell`}>
        <table style={{ "--order-payment-width": paymentWidth } as CSSProperties} className="business-table order-list-table w-full table-fixed text-left text-sm [&_td]:whitespace-nowrap">
          <colgroup>
            <col className="order-list-action-col" />
            <col className="w-[106px]" />
            <col className="w-[152px]" />
            <col className="w-[188px]" />
            <col className="w-[172px]" />
            <col className="w-[92px]" />
            <col className="w-[76px]" />
            <col className="w-[68px]" />
            <col className="w-[116px]" />
            <col style={{ width: "var(--order-payment-width)" }} />
            <col className="w-[96px]" />
            <col className="w-[132px]" />
            <col className="w-[230px]" />
          </colgroup>
          <thead className={tableHeadClassName}>
            <tr>
              <th className={stickyActionHeaderClassName}>操作</th>
              <th className="px-4 py-3 font-medium">订单日期</th>
              <th className="px-4 py-3 font-medium">订单编号</th>
              <th className="px-4 py-3 font-medium">客户名</th>
              <th className="px-4 py-3 font-medium">联系方式</th>
              <th className="px-4 py-3 font-medium">国家/渠道</th>
              <th className="px-4 py-3 font-medium">产品线</th>
              <th className="px-4 py-3 text-right font-medium">数量</th>
              <th className="px-4 py-3 text-right font-medium">销售额RMB</th>
              <th className="px-4 py-3 font-medium">付款状态</th>
              <th className="px-4 py-3 font-medium">发货状态</th>
              <th className="px-4 py-3 font-medium">发货日期 / <br />待发货</th>
              <th className="px-4 py-3 font-medium">物流信息</th>
            </tr>
          </thead>
          <tbody>
            {result.data.length ? (
              result.data.map((order) => {
                const isRepeatOrder = repeatOrderIds.has(order.id);
                const balance = computeOrderBalance(order);
                // 尾款结清才发货：未结清优先展示「收尾款」，已结清且待发货再展示「标记已发货」。
                const showPaymentButton = !order.is_refund_or_cancelled && balance.isPendingBalance;
                const showShipButton = !order.is_refund_or_cancelled && !balance.isPendingBalance && isPendingShippingStatus(order.shipping_status);
                const logisticsHeadline = [order.shipping_method, order.shipping_company].filter(Boolean).join(" · ");
                return (
                <tr key={order.id} className={orderRowClassName(order)}>
                  <td className={stickyActionCellClassName}>
                    <div className="order-list-actions">
                      <Button href={`/orders/${order.id}/edit`} variant="secondary" className="h-8 px-3">编辑</Button>
                      <Button href={`/trade-documents?order=${order.id}`} variant="ghost" className="h-8 px-2.5">单据</Button>
                      {showPaymentButton ? (
                        <RecordPaymentForm
                          orderId={order.id}
                          orderNo={order.order_no}
                          customerName={order.customer_name}
                          country={order.country}
                          salesAmountRmb={balance.effectiveSales}
                          paidAmountRmb={balance.paidRmb}
                          waivedAmountRmb={balance.waivedRmb}
                          defaultCurrency={order.payment_currency}
                          defaultRmbMethod={order.rmb_payment_method}
                          shippingStatus={order.shipping_status}
                          returnTo={filters.pendingBalance === "1" ? "/orders?pendingBalance=1" : "/orders"}
                          triggerLabel="收尾款"
                          triggerClassName="order-list-shipping-trigger"
                        />
                      ) : showShipButton ? (
                        <MarkShippedForm
                          orderId={order.id}
                          triggerClassName="order-list-shipping-trigger"
                          initialShipping={{
                            shipping_method: order.shipping_method,
                            shipping_company: order.shipping_company,
                            tracking_no: order.tracking_no,
                            shipping_date: order.shipping_date,
                            shipping_remark: order.shipping_remark,
                          }}
                          orderNo={order.order_no}
                          customerName={order.customer_name}
                          country={order.country}
                          quantity={order.quantity}
                          salesAmountRmb={Number(order.sales_amount_rmb ?? 0)}
                          paymentStatus={order.payment_status}
                          depositAmountRmb={Number(order.deposit_amount_rmb ?? 0)}
                          balanceRmb={balance.balanceRmb}
                        />
                      ) : null}
                    </div>
                  </td>
                  <td className="px-4 py-3 tabular-nums">{formatDate(order.order_date)}</td>
                  <td className="px-4 py-3 font-medium">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <OrderQuickTrigger
                        orderId={order.id}
                        orderNo={order.order_no}
                        isCancelled={order.is_refund_or_cancelled}
                        legacyOrderNo={order.legacy_order_no}
                      />
                      {order.is_refund_or_cancelled ? <Badge tone="danger">取消/退款</Badge> : null}
                    </div>
                  </td>
                  <td className="px-4 py-3" title={order.customer_name ?? ""}>
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate">{order.customer_name}</span>
                      {isRepeatOrder ? <Badge tone="info">返单</Badge> : null}
                    </div>
                  </td>
                  <td className="truncate px-4 py-3" title={order.contact ?? ""}>{order.contact ?? "-"}</td>
                  <td className="truncate px-4 py-3" title={order.country ?? ""}>{order.country ?? "-"}</td>
                  <td className="truncate px-4 py-3" title={order.product_line ?? ""}>{order.product_line ?? "-"}</td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{formatNumber(order.quantity)}</td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{formatRmb(Number(order.sales_amount_rmb))}</td>
                  <td className="px-4 py-3">
                    <PaymentSummary status={order.payment_status} depositAmount={Number(order.deposit_amount_rmb ?? 0)} currency={order.payment_currency} />
                  </td>
                  <td className="px-4 py-3"><ShippingStatusBadge value={order.shipping_status} /></td>
                  <td className="px-4 py-3"><ShippingTimingBadge order={order} /></td>
                  <td className="px-4 py-3" title={[logisticsHeadline, order.tracking_no].filter(Boolean).join(" / ")}>
                    {logisticsHeadline || order.tracking_no ? (
                      <div className="min-w-0 leading-snug">
                        <div className="truncate text-slate-800">{logisticsHeadline || "-"}</div>
                        <div className="truncate text-xs text-slate-500">{order.tracking_no || "未填单号"}</div>
                      </div>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </td>
                </tr>
              );
              })
            ) : (
              <tr>
                <td className="px-4 py-8 text-slate-500" colSpan={13}>
                  {!result.configured || result.error ? "订单数据暂时无法加载，请查看上方提示" : (
                    <div className="flex flex-col items-start gap-3">
                      <span>{hasFilters ? "未找到符合条件的订单" : "暂无订单数据，请先新增订单或导入历史订单"}</span>
                      {search && hasOtherFilters ? (
                        <Button href={searchOnlyHref} variant="secondary">清除其他筛选，按当前关键词重查</Button>
                      ) : null}
                    </div>
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
        <span>
          共 {formatNumber(result.count)} 笔订单 · 第 {currentPage} / {Math.max(1, Math.ceil(result.count / pageSize))} 页
        </span>
        <div className="flex gap-2">
          {currentPage > 1 ? (
            <Button href={paginationHref(currentPage - 1)} variant="secondary">
              上一页
            </Button>
          ) : null}
          {currentPage * pageSize < result.count ? (
            <Button href={paginationHref(currentPage + 1)} variant="secondary">
              下一页
            </Button>
          ) : null}
        </div>
      </div>
    </>
  );
}

function FilterSelect({
  label,
  name,
  value,
  options,
}: {
  label: string;
  name: string;
  value?: string;
  options: string[];
}) {
  return (
    <label className={labelClassName}>
      {label}
      <select
        name={name}
        defaultValue={value ?? ""}
        className={inputClassName}
      >
        <option value="">全部</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

function paymentLabel(status: string, depositAmount: number) {
  return status === "定金" ? `定金 ${depositAmount > 0 ? formatRmb(depositAmount) : ""}`.trim() : "已付全款";
}

function PaymentSummary({ status, depositAmount, currency }: { status: string; depositAmount: number; currency?: string | null }) {
  const label = paymentLabel(status, depositAmount);
  const currencyLabel = formatPaymentCurrency(currency);
  return (
    <div className="order-list-payment" title={currencyLabel ? `${label} / ${currencyLabel}` : label}>
      <div>{label}</div>
      <div className="text-slate-500">{currencyLabel || "\u00a0"}</div>
    </div>
  );
}

function ShippingTimingBadge({ order }: { order: { shipping_status: string; shipping_date: string | null; order_date: string | null } }) {
  if (order.shipping_status === "已发货") {
    if (order.shipping_date) return <Badge tone="success">{formatDate(order.shipping_date)}</Badge>;
    return <Badge tone="warning">已发货｜未填日期</Badge>;
  }

  if (isPendingShippingStatus(order.shipping_status)) {
    if (!order.order_date) return <>-</>;
    const days = daysSince(order.order_date);
    const label = days <= 0 ? "下单 0 天" : `已等 ${days} 天`;
    if (days >= 8) return <Badge tone="danger">{label}</Badge>;
    if (days >= 4) return <Badge tone="warning">{label}</Badge>;
    return <Badge>{label}</Badge>;
  }

  if (order.shipping_status === "无需发货") return <Badge>{order.shipping_status}</Badge>;
  return <>-</>;
}

function daysSince(date: string) {
  const current = dateFromYmd(todayInHongKong());
  const orderDate = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(orderDate.getTime())) return 0;
  return Math.max(0, Math.floor((current.getTime() - orderDate.getTime()) / 86_400_000));
}

function todayInHongKong() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  return `${year}-${month}-${day}`;
}

function dateFromYmd(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

const stickyActionHeaderClassName =
  "sticky left-0 z-10 border-r border-slate-200 bg-slate-50/95 px-4 py-3 font-medium shadow-[8px_0_16px_-18px_rgba(15,23,42,0.45)]";

const stickyActionCellClassName =
  "sticky left-0 z-[1] border-r border-slate-100 px-4 py-3 shadow-[8px_0_16px_-18px_rgba(15,23,42,0.45)]";

function orderRowClassName(order: { is_refund_or_cancelled: boolean }) {
  return `order-list-row border-b border-slate-100 align-middle${order.is_refund_or_cancelled ? " order-list-cancelled" : ""}`;
}
