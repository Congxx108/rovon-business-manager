import Link from "next/link";
import { MarkShippedForm } from "@/components/mark-shipped-form";
import { OrderQuickTrigger } from "@/components/order-quick-drawer";
import { CopyInlineButton, OrderDocsCell, OrderRowOverflowMenu } from "@/components/order-row-controls";
import { RecordPaymentForm } from "@/components/record-payment-form";
import { PageHeader } from "@/components/page-header";
import { StatusNote } from "@/components/status-note";
import { Badge, Button, FilterBar, inputClassName, labelClassName, tableHeadClassName, tableShellClassName } from "@/components/ui";
import { ShippingStatusBadge } from "@/components/shipping-status-badge";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { getOrderFilterOptions, getOrderStatusTabCounts, getOrders, getRepeatOrderIds } from "@/lib/data";
import { isPendingShippingStatus } from "@/lib/shipping";
import { computeOrderBalance, formatPaymentCurrency } from "@/lib/payment";
import { readTradeDocsForOrders } from "@/lib/trade-documents/server";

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
  const hasOtherFilters = [
    filters.country,
    filters.productLine,
    filters.month,
    filters.shippingStatus,
    filters.pendingShipping,
    filters.pendingBalance,
    filters.ready,
    filters.shippedUnpaid,
  ].some((value) => value?.trim());
  const hasFilters = Boolean(search || hasOtherFilters);
  const searchOnlyHref = `/orders?${new URLSearchParams({ search: search ?? "" })}`;

  const [result, filterOptions, tabCounts] = await Promise.all([
    getOrders(filters, pageSize, offset),
    getOrderFilterOptions(),
    getOrderStatusTabCounts(),
  ]);

  const [repeatOrderIds, docsByOrder] = await Promise.all([
    result.repeatIds ? Promise.resolve(result.repeatIds) : getRepeatOrderIds(result.data),
    readTradeDocsForOrders(result.data),
  ]);

  const activeView =
    filters.pendingBalance === "1"
      ? "pendingBalance"
      : filters.pendingShipping === "1"
        ? "pendingShipping"
        : filters.ready === "1"
          ? "ready"
          : filters.shippedUnpaid === "1"
            ? "shippedUnpaid"
            : "all";

  const paginationHref = (targetPage: number) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value) params.set(key, value);
    });
    if (targetPage > 1) params.set("page", String(targetPage));
    const query = params.toString();
    return `/orders${query ? `?${query}` : ""}`;
  };

  const quickTabs: Array<{
    key: string;
    label: string;
    href: string;
    count?: number;
    tone?: "neutral" | "warning" | "danger" | "success";
  }> = [
    { key: "all", label: "全部订单", href: "/orders", count: tabCounts?.all, tone: "neutral" },
    { key: "pendingBalance", label: "待收尾款", href: "/orders?pendingBalance=1", count: tabCounts?.pendingBalance, tone: "warning" },
    { key: "pendingShipping", label: "待发货", href: "/orders?pendingShipping=1", count: tabCounts?.pendingShipping, tone: "warning" },
    { key: "ready", label: "已结清待发", href: "/orders?ready=1", count: tabCounts?.ready, tone: "success" },
    ...(tabCounts && tabCounts.shippedUnpaid > 0
      ? [{ key: "shippedUnpaid", label: "已发未结清", href: "/orders?shippedUnpaid=1", count: tabCounts.shippedUnpaid, tone: "danger" as const }]
      : []),
  ];

  const returnTo =
    activeView === "pendingBalance"
      ? "/orders?pendingBalance=1"
      : activeView === "pendingShipping"
        ? "/orders?pendingShipping=1"
        : activeView === "ready"
          ? "/orders?ready=1"
          : activeView === "shippedUnpaid"
            ? "/orders?shippedUnpaid=1"
            : "/orders";

  return (
    <>
      <PageHeader
        title="订单管理"
        description="记录已验证的核心订单字段，销售统计会自动排除取消/退款订单。点击订单号可速览详情与外贸单据。"
        actionHref="/orders/new"
        actionLabel="新增订单"
        secondaryActionHref="/orders/import"
        secondaryActionLabel="导入订单"
        actions={<Button href="/api/orders/export" variant="secondary">导出订单 CSV</Button>}
      />
      <StatusNote configured={result.configured} error={result.error ?? filterOptions.error} />
      {savedOrderNo ? (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          订单 {savedOrderNo} 保存成功，已刷新客户统计。
        </div>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center gap-2" role="tablist" aria-label="订单状态视图">
        {quickTabs.map((tab) => {
          const isActive = activeView === tab.key && !filters.country && !filters.productLine && !filters.month && !filters.shippingStatus && !search;
          const activeLook =
            tab.tone === "danger"
              ? "border-rose-700 bg-rose-700 text-white shadow-sm"
              : tab.tone === "warning"
                ? "border-amber-600 bg-amber-600 text-white shadow-sm"
                : tab.tone === "success"
                  ? "border-emerald-700 bg-emerald-700 text-white shadow-sm"
                  : "border-[#0f274a] bg-[#0f274a] text-white shadow-sm";
          const countPill = isActive
            ? "bg-white/20 text-white"
            : tab.tone === "danger" && (tab.count ?? 0) > 0
              ? "bg-rose-100 text-rose-700"
              : tab.tone === "warning" && (tab.count ?? 0) > 0
                ? "bg-amber-100 text-amber-800"
                : "bg-slate-100 text-slate-600";

          return (
            <Link
              key={tab.key}
              href={tab.href}
              role="tab"
              aria-selected={isActive}
              className={`inline-flex h-9 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition ${
                isActive
                  ? activeLook
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === "number" ? (
                <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${countPill}`}>
                  {tab.count}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>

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
            {hasFilters ? <Button href="/orders" variant="secondary">清空</Button> : null}
          </div>
        </form>
      </FilterBar>

      <div className={`${tableShellClassName} order-list-shell`}>
        <table className="business-table order-list-table w-full table-fixed text-left text-sm">
          <colgroup>
            <col className="w-[144px]" />
            <col className="w-[196px]" />
            <col className="w-[106px]" />
            <col className="w-[114px]" />
            <col className="w-[126px]" />
            <col className="w-[144px]" />
            <col className="w-[186px]" />
            <col className="w-[146px]" />
            <col className="order-list-action-col" />
          </colgroup>
          <thead className={tableHeadClassName}>
            <tr>
              <th className={stickyLeftHeaderClassName}>订单编号 / 日期</th>
              <th className="px-3 py-3 font-medium">客户 / 联系方式</th>
              <th className="px-3 py-3 font-medium">国家 / 品类</th>
              <th className="px-3 py-3 text-right font-medium">金额 / 数量</th>
              <th className="px-3 py-3 font-medium">付款状态</th>
              <th className="px-3 py-3 font-medium">履约状态</th>
              <th className="px-3 py-3 font-medium">物流信息</th>
              <th className="px-3 py-3 font-medium">外贸单据</th>
              <th className={stickyRightHeaderClassName}>操作</th>
            </tr>
          </thead>
          <tbody>
            {result.data.length ? (
              result.data.map((order) => {
                const isRepeatOrder = repeatOrderIds.has(order.id);
                const linkedDocs = docsByOrder.get(order.id) ?? [];
                const balance = computeOrderBalance(order);
                // 尾款结清才发货：未结清优先展示「收尾款」，已结清且待发货再展示「标记已发货」。
                const showPaymentButton = !order.is_refund_or_cancelled && balance.isPendingBalance;
                const showShipButton = !order.is_refund_or_cancelled && !balance.isPendingBalance && isPendingShippingStatus(order.shipping_status);
                const logisticsHeadline = [order.shipping_method, order.shipping_company].filter(Boolean).join(" · ");

                return (
                  <tr key={order.id} className={orderRowClassName(order)}>
                    <td className={stickyLeftCellClassName}>
                      <div className="min-w-0 leading-snug">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <OrderQuickTrigger
                            orderId={order.id}
                            orderNo={order.order_no}
                            isCancelled={order.is_refund_or_cancelled}
                            legacyOrderNo={order.legacy_order_no}
                          />
                          {order.is_refund_or_cancelled ? <Badge tone="danger">取消</Badge> : null}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-400 tabular-nums">{formatDate(order.order_date)}</div>
                      </div>
                    </td>

                    <td className="px-3 py-2.5" title={[order.customer_name, order.contact].filter(Boolean).join(" · ")}>
                      <div className="min-w-0 leading-snug">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-medium text-slate-900">{order.customer_name}</span>
                          {isRepeatOrder ? <Badge tone="info">返单</Badge> : null}
                        </div>
                        <div className="group/copy mt-0.5 flex min-w-0 items-center gap-1 text-xs text-slate-500">
                          <span className="truncate">{order.contact ?? "-"}</span>
                          {order.contact ? <CopyInlineButton value={order.contact} label="复制联系方式" /> : null}
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-2.5" title={[order.country, order.product_line].filter(Boolean).join(" / ")}>
                      <div className="min-w-0 leading-snug">
                        <div className="truncate text-slate-800">{order.country ?? "-"}</div>
                        <div className="mt-0.5 truncate text-xs text-slate-500">{order.product_line ?? "-"}</div>
                      </div>
                    </td>

                    <td className="px-3 py-2.5 text-right tabular-nums">
                      <div className="leading-snug">
                        <div className={`font-semibold ${order.is_refund_or_cancelled ? "text-slate-400 line-through" : "text-slate-950"}`}>
                          {formatRmb(Number(order.sales_amount_rmb))}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">{formatNumber(order.quantity)} 件</div>
                      </div>
                    </td>

                    <td className="px-3 py-2.5">
                      <PaymentSummary
                        status={order.payment_status}
                        depositAmount={Number(order.deposit_amount_rmb ?? 0)}
                        balanceRmb={balance.balanceRmb}
                        isPendingBalance={!order.is_refund_or_cancelled && balance.isPendingBalance}
                        currency={order.payment_currency}
                      />
                    </td>

                    <td className="px-3 py-2.5">
                      <div className="flex flex-col items-start gap-1">
                        <ShippingStatusBadge value={order.shipping_status} />
                        <ShippingTimingCaption order={order} />
                      </div>
                    </td>

                    <td className="px-3 py-2.5" title={[logisticsHeadline, order.tracking_no].filter(Boolean).join(" / ")}>
                      {logisticsHeadline || order.tracking_no ? (
                        <div className="min-w-0 leading-snug">
                          <div className="truncate text-slate-800">{logisticsHeadline || "-"}</div>
                          <div className="group/copy mt-0.5 flex min-w-0 items-center gap-1 text-xs text-slate-500">
                            <span className="truncate font-mono">{order.tracking_no || "未填单号"}</span>
                            {order.tracking_no ? <CopyInlineButton value={order.tracking_no} label="复制单号" /> : null}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>

                    <td className="px-3 py-2.5">
                      <OrderDocsCell orderId={order.id} docs={linkedDocs} />
                    </td>

                    <td className={stickyRightCellClassName}>
                      <div className="order-list-actions">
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
                            returnTo={returnTo}
                            triggerLabel="收尾款"
                            triggerClassName="px-2.5"
                          />
                        ) : showShipButton ? (
                          <MarkShippedForm
                            orderId={order.id}
                            returnTo={returnTo}
                            triggerClassName="px-2.5"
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
                        <Button href={`/orders/${order.id}/edit`} variant="secondary" className="h-8 px-2.5 text-xs">
                          编辑
                        </Button>
                        <OrderRowOverflowMenu
                          orderId={order.id}
                          orderNo={order.order_no}
                          customerId={order.customer_id}
                          docs={linkedDocs}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td className="px-4 py-10 text-slate-500" colSpan={9}>
                  {!result.configured || result.error ? (
                    "订单数据暂时无法加载，请查看上方提示"
                  ) : (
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
      <select name={name} defaultValue={value ?? ""} className={inputClassName}>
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

function PaymentSummary({
  status,
  depositAmount,
  balanceRmb,
  isPendingBalance,
  currency,
}: {
  status: string;
  depositAmount: number;
  balanceRmb: number;
  isPendingBalance: boolean;
  currency?: string | null;
}) {
  const label = paymentLabel(status, depositAmount);
  const currencyLabel = formatPaymentCurrency(currency);
  return (
    <div className="leading-snug" title={currencyLabel ? `${label} / ${currencyLabel}` : label}>
      <div className={isPendingBalance ? "font-semibold text-amber-800" : "text-slate-800"}>{label}</div>
      <div className="mt-0.5 text-xs text-slate-500">
        {isPendingBalance && balanceRmb > 0 ? (
          <span className="text-amber-700 tabular-nums">欠 {formatRmb(balanceRmb)}{currencyLabel ? ` · ${currencyLabel}` : ""}</span>
        ) : (
          currencyLabel || "\u00a0"
        )}
      </div>
    </div>
  );
}

function ShippingTimingCaption({ order }: { order: { shipping_status: string; shipping_date: string | null; order_date: string | null } }) {
  if (order.shipping_status === "已发货") {
    if (order.shipping_date) {
      return <span className="text-xs text-slate-500 tabular-nums">{formatDate(order.shipping_date)}</span>;
    }
    return <span className="text-xs font-medium text-amber-700">未填发货日期</span>;
  }

  if (isPendingShippingStatus(order.shipping_status)) {
    if (!order.order_date) return null;
    const days = daysSince(order.order_date);
    const label = days <= 0 ? "今日下单" : `已等 ${days} 天`;
    if (days >= 8) return <span className="text-xs font-semibold text-rose-700 tabular-nums">{label}</span>;
    if (days >= 4) return <span className="text-xs font-semibold text-amber-700 tabular-nums">{label}</span>;
    return <span className="text-xs text-slate-500 tabular-nums">{label}</span>;
  }

  return null;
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

const stickyLeftHeaderClassName =
  "sticky left-0 z-10 border-r border-slate-200/80 bg-slate-50/95 px-3 py-3 font-medium shadow-[6px_0_12px_-12px_rgba(15,23,42,0.35)]";

const stickyLeftCellClassName =
  "sticky left-0 z-[1] border-r border-slate-100 px-3 py-2.5 shadow-[6px_0_12px_-12px_rgba(15,23,42,0.35)]";

const stickyRightHeaderClassName =
  "sticky right-0 z-10 border-l border-slate-200/80 bg-slate-50/95 px-3 py-3 text-right font-medium shadow-[-6px_0_12px_-12px_rgba(15,23,42,0.35)]";

const stickyRightCellClassName =
  "sticky right-0 z-[1] border-l border-slate-100 px-3 py-2.5 shadow-[-6px_0_12px_-12px_rgba(15,23,42,0.35)]";

function orderRowClassName(order: { is_refund_or_cancelled: boolean }) {
  return `order-list-row border-b border-slate-100 align-middle${order.is_refund_or_cancelled ? " order-list-cancelled" : ""}`;
}
