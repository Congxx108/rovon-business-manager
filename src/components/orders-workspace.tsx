"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { ListProgress } from "@/components/list-feedback";
import { ListPosition } from "@/components/list-position";
import { OrderNextAction } from "@/components/order-next-action";
import { OrderQuickDrawer, OrderQuickTrigger } from "@/components/order-quick-drawer";
import { CopyInlineButton, OrderDocsCell, OrderRowOverflowMenu } from "@/components/order-row-controls";
import { ShippingStatusBadge } from "@/components/shipping-status-badge";
import { StatusTabs } from "@/components/status-tabs";
import { invalidateSwrPrefixes, preloadSwrKey } from "@/components/swr-provider";
import {
  Badge,
  Button,
  FilterBar,
  inputClassName,
  labelClassName,
  tableHeadClassName,
  tableShellClassName,
} from "@/components/ui";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { deliveryLabel } from "@/lib/fulfillment";
import { orderEditHref, orderListHref, orderView, type OrderView } from "@/lib/order-navigation";
import { computeOrderBalance, formatPaymentCurrency } from "@/lib/payment";
import { shippingCaption } from "@/lib/shipping";
import type { LinkedTradeDocSummary } from "@/lib/trade-documents/order-linkage";
import type { Order } from "@/lib/types";

export type OrderTabCounts = {
  all: number;
  pendingShipping: number;
  ready: number;
  pendingBalance: number;
  shippedUnpaid: number;
};

export type OrderFilterOptionsData = {
  countries: string[];
  productLines: string[];
  months: string[];
  shippingStatuses: string[];
};

export type OrdersListPayload = {
  orders: Order[];
  count: number;
  page: number;
  pageSize: number;
  configured: boolean;
  error: string | null;
  repeatOrderIds: string[];
  docsByOrder: Record<string, LinkedTradeDocSummary[]>;
  tabCounts: OrderTabCounts | null;
  today: string;
};

export type OrderQueryState = {
  view: OrderView;
  country: string;
  productLine: string;
  month: string;
  shippingStatus: string;
  search: string;
  page: number;
};

function parseOrderQueryFromSearch(searchString: string): OrderQueryState {
  const params = new URLSearchParams(searchString);
  const raw = Object.fromEntries(params.entries());
  const requestedPage = Number(params.get("page"));
  return {
    view: orderView(raw),
    country: params.get("country") ?? "",
    productLine: params.get("productLine") ?? "",
    month: params.get("month") ?? "",
    shippingStatus: params.get("shippingStatus") ?? "",
    search: params.get("search") ?? "",
    page: Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1,
  };
}

function queryToHref(q: OrderQueryState): string {
  return orderListHref(
    q.view,
    {
      search: q.search,
      country: q.country,
      productLine: q.productLine,
      month: q.month,
      shippingStatus: q.shippingStatus,
    },
    q.page,
  );
}

function ordersApiKeyFromHref(href: string) {
  return "/api" + href;
}

export function OrdersWorkspace({
  initialData,
  initialQuery,
  filterOptions,
  refreshToken,
}: {
  initialData: OrdersListPayload;
  initialQuery: OrderQueryState;
  filterOptions: OrderFilterOptionsData;
  refreshToken: string;
}) {
  const { mutate } = useSWRConfig();
  const initialHref = useMemo(() => queryToHref(initialQuery), [initialQuery]);
  const initialApiKey = ordersApiKeyFromHref(initialHref);

  const [query, setQuery] = useState<OrderQueryState>(initialQuery);
  const [searchInput, setSearchInput] = useState<string>(initialQuery.search);
  const [countryInput, setCountryInput] = useState<string>(initialQuery.country);
  const [productLineInput, setProductLineInput] = useState<string>(initialQuery.productLine);
  const [monthInput, setMonthInput] = useState<string>(initialQuery.month);
  const [shippingStatusInput, setShippingStatusInput] = useState<string>(initialQuery.shippingStatus);
  const [quickDrawer, setQuickDrawer] = useState<{ id: string; orderNo: string } | null>(null);

  // Sync SSR fresh payload (e.g., after payment/shipment server action redirect or router.refresh)
  const lastRefreshRef = useRef(refreshToken);
  useEffect(() => {
    void mutate(initialApiKey, initialData, { revalidate: false });
    if (lastRefreshRef.current !== refreshToken) {
      lastRefreshRef.current = refreshToken;
      setQuery(initialQuery);
      setSearchInput(initialQuery.search);
      setCountryInput(initialQuery.country);
      setProductLineInput(initialQuery.productLine);
      setMonthInput(initialQuery.month);
      setShippingStatusInput(initialQuery.shippingStatus);
      // Invalidate any sibling cached filter views so they refresh quietly when visited
      void invalidateSwrPrefixes("/api/orders");
    }
  }, [initialApiKey, initialData, initialQuery, mutate, refreshToken]);

  useEffect(() => {
    const onPopState = () => {
      const next = parseOrderQueryFromSearch(window.location.search);
      setQuery(next);
      setSearchInput(next.search);
      setCountryInput(next.country);
      setProductLineInput(next.productLine);
      setMonthInput(next.month);
      setShippingStatusInput(next.shippingStatus);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const returnTo = useMemo(() => queryToHref(query), [query]);
  const apiKey = ordersApiKeyFromHref(returnTo);
  const isInitialKey = apiKey === initialApiKey;

  const { data, isValidating } = useSWR<OrdersListPayload>(apiKey, {
    fallbackData: isInitialKey ? initialData : undefined,
    revalidateOnMount: !isInitialKey,
    keepPreviousData: true,
  });

  const payload = data ?? initialData;
  const repeatOrderIds = useMemo(() => new Set(payload.repeatOrderIds), [payload.repeatOrderIds]);
  const tabCounts = payload.tabCounts;
  const today = payload.today;
  const pageSize = payload.pageSize || 50;
  const lastPage = Math.max(1, Math.ceil(payload.count / pageSize));
  const currentPage = Math.min(query.page, lastPage);

  function navigateQuery(next: OrderQueryState) {
    setQuery(next);
    setSearchInput(next.search);
    setCountryInput(next.country);
    setProductLineInput(next.productLine);
    setMonthInput(next.month);
    setShippingStatusInput(next.shippingStatus);
    if (typeof window !== "undefined") {
      const href = queryToHref(next);
      if (window.location.pathname + window.location.search !== href) {
        window.history.pushState(null, "", href);
      }
    }
  }

  const activeView = query.view;
  const search = query.search.trim();
  const hasDetails = Boolean(query.country || query.productLine || query.month || query.shippingStatus);
  const hasOtherFilters = hasDetails || activeView !== "all";
  const hasFilters = Boolean(search || hasOtherFilters);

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
    quickTabs.push({
      key: "shippedUnpaid",
      label: "已发未结清",
      count: tabCounts?.shippedUnpaid,
      tone: "danger",
    });
  }

  const paginationHref = (target: number) =>
    queryToHref({ ...query, page: target });

  return (
    <>
      <ListPosition list="/orders" />
      <ListProgress pending={isValidating} />

      <StatusTabs
        label="订单状态视图"
        activeKey={activeView}
        className="mb-3"
        pending={isValidating}
        onSelect={(key) =>
          navigateQuery({
            ...query,
            view: key as OrderView,
            page: 1,
          })
        }
        onHover={(href) => preloadSwrKey(ordersApiKeyFromHref(href))}
        items={quickTabs.map((tab) => ({
          key: tab.key,
          label: tab.label,
          href: queryToHref({ ...query, view: tab.key, page: 1 }),
          count: tab.count,
          tone: tab.tone,
        }))}
      />

      <FilterBar className="list-filter-panel">
        <form
          className="list-filter-form order-filter-form"
          onSubmit={(event) => {
            event.preventDefault();
            navigateQuery({
              view: activeView,
              search: searchInput.trim(),
              country: countryInput,
              productLine: productLineInput,
              month: monthInput,
              shippingStatus: shippingStatusInput,
              page: 1,
            });
          }}
        >
          <label className={`${labelClassName} list-filter-search`}>
            <span className="sr-only xl:not-sr-only">搜索</span>
            <input
              name="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="客户、联系方式、订单号或物流单号"
              className={inputClassName}
            />
          </label>
          <input
            type="checkbox"
            id="order-advanced"
            className="order-advanced-toggle sr-only"
            defaultChecked={hasDetails}
          />
          <label className="order-advanced-label" htmlFor="order-advanced">
            更多筛选
          </label>
          <FilterSelect
            label="国家/渠道"
            name="country"
            value={countryInput}
            onChange={(value) => {
              setCountryInput(value);
              navigateQuery({
                ...query,
                search: searchInput.trim(),
                country: value,
                productLine: productLineInput,
                month: monthInput,
                shippingStatus: shippingStatusInput,
                page: 1,
              });
            }}
            options={filterOptions.countries}
          />
          <FilterSelect
            label="产品线"
            name="productLine"
            value={productLineInput}
            onChange={(value) => {
              setProductLineInput(value);
              navigateQuery({
                ...query,
                search: searchInput.trim(),
                country: countryInput,
                productLine: value,
                month: monthInput,
                shippingStatus: shippingStatusInput,
                page: 1,
              });
            }}
            options={filterOptions.productLines}
          />
          <FilterSelect
            label="月份"
            name="month"
            value={monthInput}
            onChange={(value) => {
              setMonthInput(value);
              navigateQuery({
                ...query,
                search: searchInput.trim(),
                country: countryInput,
                productLine: productLineInput,
                month: value,
                shippingStatus: shippingStatusInput,
                page: 1,
              });
            }}
            options={filterOptions.months}
          />
          <FilterSelect
            label="发货状态"
            name="shippingStatus"
            value={shippingStatusInput}
            onChange={(value) => {
              setShippingStatusInput(value);
              navigateQuery({
                ...query,
                search: searchInput.trim(),
                country: countryInput,
                productLine: productLineInput,
                month: monthInput,
                shippingStatus: value,
                page: 1,
              });
            }}
            options={filterOptions.shippingStatuses}
          />
          <div className="list-filter-actions">
            <Button type="submit">筛选</Button>
            {search || hasDetails ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  navigateQuery({
                    view: activeView,
                    search: "",
                    country: "",
                    productLine: "",
                    month: "",
                    shippingStatus: "",
                    page: 1,
                  })
                }
              >
                清除筛选
              </Button>
            ) : activeView !== "all" ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  navigateQuery({
                    view: "all",
                    search: "",
                    country: "",
                    productLine: "",
                    month: "",
                    shippingStatus: "",
                    page: 1,
                  })
                }
              >
                全部
              </Button>
            ) : null}
          </div>
        </form>
      </FilterBar>

      {hasFilters && payload.configured && !payload.error && (
        <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-slate-600" role="status">
          <span>
            {quickTabs.find((tab) => tab.key === activeView)?.label} · 当前匹配{" "}
            <strong>{payload.count}</strong> 笔
          </span>
          {search && hasOtherFilters && (
            <button
              type="button"
              onClick={() =>
                navigateQuery({
                  view: "all",
                  search,
                  country: "",
                  productLine: "",
                  month: "",
                  shippingStatus: "",
                  page: 1,
                })
              }
              className="cursor-pointer text-blue-700 hover:underline"
            >
              在全部订单中搜索
            </button>
          )}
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
            {payload.orders.length ? (
              payload.orders.map((order) => {
                const cancelled = order.is_refund_or_cancelled;
                const caption = shippingCaption(order, today);
                const isRepeatOrder = repeatOrderIds.has(order.id);
                const linkedDocs = payload.docsByOrder[order.id] ?? [];
                const balance = computeOrderBalance(order);
                const logisticsHeadline = [order.shipping_method, order.shipping_company]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <tr
                    data-order-id={order.id}
                    data-version={order.updated_at}
                    key={order.id + order.updated_at}
                    className={orderRowClassName(order)}
                  >
                    <td className={stickyLeftCellClassName}>
                      <div className="min-w-0 leading-snug">
                        <OrderQuickTrigger
                          returnTo={returnTo}
                          orderId={order.id}
                          orderNo={order.order_no}
                          isCancelled={cancelled}
                          legacyOrderNo={order.legacy_order_no}
                          onOpen={(id, no) => setQuickDrawer({ id, orderNo: no })}
                        />
                        <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                          {formatDate(order.order_date)}
                        </div>
                      </div>
                    </td>

                    <td
                      className="px-4 py-2.5"
                      title={[order.customer_name, order.contact].filter(Boolean).join(" · ")}
                    >
                      <div className="min-w-0 leading-snug">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className="truncate font-medium text-slate-900"
                            title={order.customer_name || undefined}
                          >
                            {order.customer_name}
                          </span>
                          {isRepeatOrder ? <Badge tone="info">返单</Badge> : null}
                        </div>
                        <div className="group/copy mt-0.5 flex min-w-0 items-center gap-1 text-xs text-slate-500">
                          <span className="truncate">{order.contact ?? "-"}</span>
                          {order.contact ? (
                            <CopyInlineButton value={order.contact} label="复制联系方式" />
                          ) : null}
                        </div>
                      </div>
                    </td>

                    <td
                      className="px-4 py-2.5"
                      title={[order.country, order.product_line].filter(Boolean).join(" / ")}
                    >
                      <div className="min-w-0 leading-snug">
                        <div className="truncate text-slate-800">{order.country ?? "-"}</div>
                        <div className="mt-0.5 truncate text-xs text-slate-500">
                          {order.product_line ?? "-"}
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-2.5 tabular-nums">
                      <div className="leading-snug">
                        <div
                          className={`font-semibold ${
                            order.is_refund_or_cancelled
                              ? "text-slate-400 line-through"
                              : "text-slate-950"
                          }`}
                        >
                          {formatRmb(Number(order.sales_amount_rmb))}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {formatNumber(order.quantity)} 件
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-2.5">
                      {balance.creditRmb > 0 && (
                        <small>样费已抵 {formatRmb(balance.creditRmb)}</small>
                      )}
                      <PaymentSummary
                        cancelled={cancelled}
                        status={order.payment_status}
                        depositAmount={Number(order.deposit_amount_rmb ?? 0)}
                        balanceRmb={balance.balanceRmb}
                        dueLabel={balance.dueLabel}
                        isPendingBalance={!order.is_refund_or_cancelled && balance.isPendingBalance}
                        currency={order.payment_currency}
                      />
                    </td>

                    <td className="px-4 py-2.5">
                      <div className="flex flex-col items-start gap-1">
                        <span
                          className={
                            deliveryLabel(order).includes("逾期")
                              ? "text-xs text-red-700"
                              : "text-xs text-slate-600"
                          }
                        >
                          {deliveryLabel(order)}
                        </span>
                        {order.legacy_partial_needs_reconcile && (
                          <strong className="text-xs text-red-700">历史已发数量待核对</strong>
                        )}
                        <ShippingStatusBadge value={order.shipping_status} cancelled={cancelled} />
                        {!cancelled && order.fulfillment_mode === "production" && order.production_stage ? (
                          <Link
                            prefetch={false}
                            href={`/production?order=${order.id}`}
                            className="inline-flex items-center rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100"
                          >
                            生产：{order.production_stage}
                          </Link>
                        ) : null}
                        {caption && (
                          <span
                            className={`text-xs tabular-nums ${
                              caption === "未填发货日期" ? "text-amber-700" : "text-slate-500"
                            }`}
                          >
                            {caption}
                          </span>
                        )}
                      </div>
                    </td>

                    <td
                      className="px-4 py-2.5"
                      title={[logisticsHeadline, order.tracking_no].filter(Boolean).join(" / ")}
                    >
                      {logisticsHeadline || order.tracking_no ? (
                        <div className="min-w-0 leading-snug">
                          <div className="truncate text-slate-800">{logisticsHeadline || "-"}</div>
                          <div className="group/copy mt-0.5 flex min-w-0 items-center gap-1 text-xs text-slate-500">
                            <span className="truncate font-mono">
                              {order.tracking_no || (cancelled ? "—" : "未填单号")}
                            </span>
                            {order.tracking_no ? (
                              <CopyInlineButton value={order.tracking_no} label="复制单号" />
                            ) : null}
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
                        <Link
                          prefetch={false}
                          href={orderEditHref(order.id, returnTo)}
                          className="inline-flex h-8 items-center justify-center rounded-lg px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-950"
                        >
                          编辑
                        </Link>
                        <OrderRowOverflowMenu
                          cancelled={cancelled}
                          returnTo={returnTo}
                          orderId={order.id}
                          orderNo={order.order_no}
                          customerId={order.customer_id}
                          docs={linkedDocs}
                          onOpenQuickDrawer={(id, no) => setQuickDrawer({ id, orderNo: no })}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td className="px-4 py-10 text-slate-500" colSpan={9}>
                  {!payload.configured || payload.error
                    ? "订单数据暂时无法加载，请查看上方提示"
                    : hasFilters
                      ? "当前筛选范围内暂无订单"
                      : "暂无订单数据，请先新增订单或导入历史订单"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
        <span>
          共 {formatNumber(payload.count)} 笔订单 · 第 {currentPage} / {lastPage} 页
        </span>
        <div className="flex gap-2">
          {currentPage > 1 ? (
            <button
              type="button"
              onMouseEnter={() => preloadSwrKey(ordersApiKeyFromHref(paginationHref(currentPage - 1)))}
              onClick={() => navigateQuery({ ...query, page: currentPage - 1 })}
              className="inline-flex h-10 cursor-pointer items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
            >
              上一页
            </button>
          ) : null}
          {currentPage * pageSize < payload.count ? (
            <button
              type="button"
              onMouseEnter={() => preloadSwrKey(ordersApiKeyFromHref(paginationHref(currentPage + 1)))}
              onClick={() => navigateQuery({ ...query, page: currentPage + 1 })}
              className="inline-flex h-10 cursor-pointer items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
            >
              下一页
            </button>
          ) : null}
        </div>
      </div>

      {quickDrawer ? (
        <OrderQuickDrawer
          orderId={quickDrawer.id}
          initialOrderNo={quickDrawer.orderNo}
          returnTo={returnTo}
          onClose={() => setQuickDrawer(null)}
        />
      ) : null}
    </>
  );
}

function FilterSelect({
  label,
  name,
  value,
  onChange,
  options,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
}) {
  return (
    <label className={labelClassName}>
      {label}
      <select
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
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
  return status === "定金"
    ? `定金 ${depositAmount > 0 ? formatRmb(depositAmount) : ""}`.trim()
    : "已付全款";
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
      <div className={isPendingBalance ? "font-semibold text-amber-800" : "text-slate-800"}>
        {label}
      </div>
      <div className="mt-0.5 text-xs text-slate-500">
        {isPendingBalance && balanceRmb > 0 ? (
          <span className="text-amber-700 tabular-nums">
            待收 {dueLabel ?? formatRmb(balanceRmb)}
          </span>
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
