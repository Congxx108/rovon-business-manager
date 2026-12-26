import { deliveryLabel } from "@/lib/fulfillment";
import { FilterForm, LinkProgress } from "@/components/list-feedback";
import { ListPosition } from "@/components/list-position";
import Link from "next/link";
import { redirect } from "next/navigation";
import { OrderActionNotice } from "@/components/order-action-notice";
import { OrderNextAction } from "@/components/order-next-action";
import { orderEditHref, orderListHref, orderResultHref, orderView, type OrderView } from "@/lib/order-navigation";
import { OrderQuickTrigger } from "@/components/order-quick-drawer";
import { CopyInlineButton, OrderDocsCell, OrderRowOverflowMenu } from "@/components/order-row-controls";
import { PageHeader } from "@/components/page-header";
import { StatusNote } from "@/components/status-note";
import { Badge, Button, FilterBar, inputClassName, labelClassName, tableHeadClassName, tableShellClassName } from "@/components/ui";
import { ShippingStatusBadge } from "@/components/shipping-status-badge";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { getOrderFilterOptions, getOrderStatusTabCounts, getOrders, getRepeatOrderIds } from "@/lib/data";
import { hongKongToday } from "@/lib/followups";
import { shippingCaption } from "@/lib/shipping";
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
    completed?: string;
  }>;
}) {
  const { page, savedOrderNo, completed, ...filters } = await searchParams;
  const today = hongKongToday();
  const pageSize = 50;
  const requestedPage = Number(page);
  const currentPage = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1;
  const offset = (currentPage - 1) * pageSize;
  const search = filters.search?.trim();
  const activeView = orderView(filters);
  const hasDetails = Boolean(filters.country || filters.productLine || filters.month || filters.shippingStatus);
  const hasOtherFilters = hasDetails || activeView !== "all";
  const hasFilters = Boolean(search || hasOtherFilters);
  const searchOnlyHref = orderListHref("all", { search });
  const paginationHref = (target: number) => orderListHref(activeView, filters, target);
  const returnTo = paginationHref(currentPage);

  const [result, filterOptions, tabCounts] = await Promise.all([
    getOrders(filters, pageSize, offset),
    getOrderFilterOptions(),
    getOrderStatusTabCounts(),
  ]);

  const lastPage = Math.max(1, Math.ceil(result.count / pageSize));
  if (result.configured && !result.error && currentPage > lastPage) {
    redirect(orderResultHref(paginationHref(lastPage), completed));
  }

  const [repeatOrderIds, docsByOrder] = await Promise.all([
    result.repeatIds ? Promise.resolve(result.repeatIds) : getRepeatOrderIds(result.data),
    readTradeDocsForOrders(result.data),
  ]);

  const quickTabs: Array<{
    key: OrderView;
    label: string;
    count?: number;
    tone?: "neutral" | "warning" | "danger" | "success";
  }> = [
    { key: "all", label: "全部订单", count: tabCounts?.all },
    { key: "pendingShipping", label: "待发货", count: tabCounts?.pendingShipping, tone: "warning" },
    { key: "ready", label: "已结清待发", count: tabCounts?.ready, tone: "success" },
    { key: "pendingBalance", label: "待收尾款", count: tabCounts?.pendingBalance, tone: "warning" },
  ];
  if (tabCounts?.shippedUnpaid || activeView === "shippedUnpaid") {
    quickTabs.push({ key: "shippedUnpaid", label: "已发未结清", count: tabCounts?.shippedUnpaid, tone: "danger" });
  }

  return (
    <>
      <PageHeader
        title="订单管理"
        actionHref="/orders/new"
        actionLabel="新增订单"
        secondaryActionHref="/orders/import"
        secondaryActionLabel="导入订单"
        actions={<>
          <Button href="/orders/costs" variant="secondary">盈利复盘</Button>
          <Button href="/api/orders/export" variant="secondary">导出订单 CSV</Button>
        </>}
      />
      <StatusNote configured={result.configured} error={result.error ?? filterOptions.error} />
      <OrderActionNotice />
      <ListPosition list="/orders" />
      {savedOrderNo ? (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          订单 {savedOrderNo} 保存成功，已刷新客户统计。
        </div>
      ) : null}

      <div className="order-status-links mb-3 flex flex-wrap items-center gap-2" role="navigation" aria-label="订单状态视图">
        {quickTabs.map((tab) => {
          const isActive = activeView === tab.key;
          const activeLook =
            tab.tone === "danger"
              ? "border-rose-700 bg-rose-700 text-white shadow-sm"
              : tab.tone === "warning"
                ? "border-amber-700 bg-amber-700 text-white shadow-sm"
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
              href={orderListHref(tab.key, filters)}
              aria-current={isActive ? "page" : undefined}
              className={`inline-flex h-9 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition ${
                isActive
                  ? activeLook
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <LinkProgress />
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
        <FilterForm key={returnTo} className="list-filter-form order-filter-form" action="/orders">
          {activeView !== "all" && <input type="hidden" name={activeView} value="1" />}
          <label className={`${labelClassName} list-filter-search`}>
            <span className="sr-only xl:not-sr-only">搜索</span>
            <input
              name="search"
              defaultValue={filters.search ?? ""}
              placeholder="客户、联系方式、订单号或物流单号"
              className={inputClassName}
            />
          </label>
          <input type="checkbox" id="order-advanced" className="order-advanced-toggle sr-only" defaultChecked={hasDetails} />
          <label className="order-advanced-label" htmlFor="order-advanced">更多筛选</label>
          <FilterSelect label="国家/渠道" name="country" value={filters.country} options={filterOptions.data.countries} />
          <FilterSelect label="产品线" name="productLine" value={filters.productLine} options={filterOptions.data.productLines} />
          <FilterSelect label="月份" name="month" value={filters.month} options={filterOptions.data.months} />
          <FilterSelect label="发货状态" name="shippingStatus" value={filters.shippingStatus} options={filterOptions.data.shippingStatuses} />
          <div className="list-filter-actions">
            <Button type="submit">筛选</Button>
            {search || hasDetails ? (
              <Button href={orderListHref(activeView)} variant="secondary">清除筛选</Button>
            ) : activeView !== "all" ? <Button href="/orders" variant="secondary">全部</Button> : null}
          </div>
        </FilterForm>
      </FilterBar>

      {hasFilters && result.configured && !result.error && (
        <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-slate-600" role="status">
          <span>{quickTabs.find(tab => tab.key === activeView)?.label} · 当前匹配 <strong>{result.count}</strong> 笔</span>
          {search && hasOtherFilters && <Link href={searchOnlyHref} className="text-blue-700 hover:underline">在全部订单中搜索</Link>}
        </div>
      )}
      <div className={`${tableShellClassName} order-list-shell`}>
        <table className="business-table order-list-table w-full table-fixed text-left text-sm">
          <colgroup>
            <col className="w-[13%]" />
            <col className="w-[14%]" />
            <col className="w-[9.5%]" />
            <col className="w-[9.5%]" />
            <col className="w-[10%]" />
            <col className="w-[9.5%]" />
            <col className="w-[9%]" />
            <col className="w-[8.5%]" />
            <col className="w-[17%]" />
          </colgroup>
          <thead className={tableHeadClassName}>
            <tr>
              <th className={stickyLeftHeaderClassName}>订单编号 / 日期</th>
              <th className="px-4 py-3 font-medium">客户 / 联系方式</th>
              <th className="px-4 py-3 font-medium">国家 / 品类</th>
              <th className="px-4 py-3 font-medium">金额 / 数量</th>
              <th className="px-4 py-3 font-medium">付款状态</th>
              <th className="px-4 py-3 font-medium">履约状态</th>
              <th className="px-4 py-3 font-medium">物流信息</th>
              <th className="px-4 py-3 font-medium">外贸单据</th>
              <th className={stickyRightHeaderClassName}>操作</th>
            </tr>
          </thead>
          <tbody>
            {result.data.length ? (
              result.data.map((order) => {
                const cancelled = order.is_refund_or_cancelled;
                const caption = shippingCaption(order, today);
                const isRepeatOrder = repeatOrderIds.has(order.id);
                const linkedDocs = docsByOrder.get(order.id) ?? [];
                const balance = computeOrderBalance(order);
                const logisticsHeadline = [order.shipping_method, order.shipping_company].filter(Boolean).join(" · ");

                return (
                  <tr data-order-id={order.id} data-version={order.updated_at} key={order.id + order.updated_at} className={orderRowClassName(order)}>
                    <td className={stickyLeftCellClassName}>
                      <div className="min-w-0 leading-snug">
                        <OrderQuickTrigger
                          returnTo={returnTo}
                          orderId={order.id}
                          orderNo={order.order_no}
                          isCancelled={cancelled}
                          legacyOrderNo={order.legacy_order_no}
                        />
                        <div className="mt-0.5 text-xs text-slate-500 tabular-nums">{formatDate(order.order_date)}</div>
                      </div>
                    </td>

                    <td className="px-4 py-2.5" title={[order.customer_name, order.contact].filter(Boolean).join(" · ")}>
                      <div className="min-w-0 leading-snug">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-medium text-slate-900" title={order.customer_name || undefined}>{order.customer_name}</span>
                          {isRepeatOrder ? <Badge tone="info">返单</Badge> : null}
                        </div>
                        <div className="group/copy mt-0.5 flex min-w-0 items-center gap-1 text-xs text-slate-500">
                          <span className="truncate">{order.contact ?? "-"}</span>
                          {order.contact ? <CopyInlineButton value={order.contact} label="复制联系方式" /> : null}
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-2.5" title={[order.country, order.product_line].filter(Boolean).join(" / ")}>
                      <div className="min-w-0 leading-snug">
                        <div className="truncate text-slate-800">{order.country ?? "-"}</div>
                        <div className="mt-0.5 truncate text-xs text-slate-500">{order.product_line ?? "-"}</div>
                      </div>
                    </td>

                    <td className="px-4 py-2.5 tabular-nums">
                      <div className="leading-snug">
                        <div className={`font-semibold ${order.is_refund_or_cancelled ? "text-slate-400 line-through" : "text-slate-950"}`}>
                          {formatRmb(Number(order.sales_amount_rmb))}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">{formatNumber(order.quantity)} 件</div>
                      </div>
                    </td>

                    <td className="px-4 py-2.5">
                      {balance.creditRmb > 0 && <small>样费已抵 {formatRmb(balance.creditRmb)}</small>}
                      <PaymentSummary
                        cancelled={cancelled}
                        status={order.payment_status}
                        depositAmount={Number(order.deposit_amount_rmb ?? 0)}
                        balanceRmb={balance.balanceRmb} dueLabel={balance.dueLabel}
                        isPendingBalance={!order.is_refund_or_cancelled && balance.isPendingBalance}
                        currency={order.payment_currency}
                      />
                    </td>

                    <td className="px-4 py-2.5">
                      <div className="flex flex-col items-start gap-1">
                        <span className={deliveryLabel(order).includes("逾期") ? "text-xs text-red-700" : "text-xs text-slate-600"}>{deliveryLabel(order)}</span>
                        {order.legacy_partial_needs_reconcile && <strong className="text-xs text-red-700">历史已发数量待核对</strong>}
                        <ShippingStatusBadge value={order.shipping_status} cancelled={cancelled} />
                        {caption && (
                          <span className={`text-xs tabular-nums ${caption === "未填发货日期" ? "text-amber-700" : "text-slate-500"}`}>
                            {caption}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-2.5" title={[logisticsHeadline, order.tracking_no].filter(Boolean).join(" / ")}>
                      {logisticsHeadline || order.tracking_no ? (
                        <div className="min-w-0 leading-snug">
                          <div className="truncate text-slate-800">{logisticsHeadline || "-"}</div>
                          <div className="group/copy mt-0.5 flex min-w-0 items-center gap-1 text-xs text-slate-500">
                            <span className="truncate font-mono">{order.tracking_no || (cancelled ? "—" : "未填单号")}</span>
                            {order.tracking_no ? <CopyInlineButton value={order.tracking_no} label="复制单号" /> : null}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>

                    <td className="px-4 py-2.5">
                      <OrderDocsCell cancelled={cancelled} orderId={order.id} docs={linkedDocs} />
                    </td>

                    <td className={stickyRightCellClassName}>
                      <div className="order-list-actions">
                        <OrderNextAction order={order} returnTo={returnTo} />
                        <Button href={orderEditHref(order.id, returnTo)} variant="ghost" className="h-8 px-2.5 text-xs">
                          编辑
                        </Button>
                        <OrderRowOverflowMenu
                          cancelled={cancelled}
                          returnTo={returnTo}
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
                    hasFilters ? "当前筛选范围内暂无订单" : "暂无订单数据，请先新增订单或导入历史订单"
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
        <span>
          共 {formatNumber(result.count)} 笔订单 · 第 {currentPage} / {lastPage} 页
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
  cancelled,
  status,
  depositAmount,
  dueLabel,
  balanceRmb,
  isPendingBalance,
  currency,
}: {
  cancelled: boolean;
  status: string;
  depositAmount: number;
  dueLabel: string | null;
  balanceRmb: number;
  isPendingBalance: boolean;
  currency?: string | null;
}) {
  const label = (cancelled ? "原单" : "") + paymentLabel(status, depositAmount);
  const currencyLabel = formatPaymentCurrency(currency);
  return (
    <div className="leading-snug" title={currencyLabel ? `${label} / ${currencyLabel}` : label}>
      <div className={isPendingBalance ? "font-semibold text-amber-800" : "text-slate-800"}>{label}</div>
      <div className="mt-0.5 text-xs text-slate-500">
        {isPendingBalance && balanceRmb > 0 ? (
          <span className="text-amber-700 tabular-nums">待收 {dueLabel ?? formatRmb(balanceRmb)}</span>
        ) : (
          currencyLabel || "\u00a0"
        )}
      </div>
    </div>
  );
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
