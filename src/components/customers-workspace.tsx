"use client";

import Link from "next/link";
import { CustomerQuickDrawer } from "@/components/customer-quick-drawer";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Badge,
  Button,
  FilterBar,
  inputClassName,
  labelClassName,
  tableHeadClassName,
  tableRowClassName,
  tableShellClassName,
} from "@/components/ui";
import { classifyFollowDue } from "@/lib/followups";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import type { Customer } from "@/lib/types";

type InitialFilters = {
  stage?: string;
  dueOnly?: string;
  search?: string;
  followPriority?: string;
  valueLevel?: string;
  country?: string;
};

type FilterOptions = {
  followPriorities: string[];
  valueLevels: string[];
  countries: string[];
};

const stickyActionHeaderClassName =
  "sticky left-0 z-10 border-r border-slate-200 bg-slate-50/95 px-4 py-3 font-medium shadow-[8px_0_16px_-18px_rgba(15,23,42,0.45)]";

const stickyActionCellClassName =
  "sticky left-0 z-[1] border-r border-slate-100 bg-white px-4 py-3 shadow-[8px_0_16px_-18px_rgba(15,23,42,0.45)] transition-colors";

export function CustomersWorkspace({
  allCustomers,
  filterOptions,
  recentFollowed,
  dueFollow,
  counts, page, total, pageSize,
  initialFilters,
}: {
  allCustomers: Customer[];
  filterOptions: FilterOptions;
  recentFollowed: Customer[];
  dueFollow: Customer[];
  counts: { all: number; ordered: number; prospect: number; due: number };
  page: number; total: number; pageSize: number;
  initialFilters: InitialFilters;
}) {
  const [stage, setStage] = useState<string>(
    initialFilters.stage === "ordered" || initialFilters.stage === "prospect" ? initialFilters.stage : "",
  );
  const [dueOnly, setDueOnly] = useState<boolean>(initialFilters.dueOnly === "1" || initialFilters.dueOnly === "today");
  const [search, setSearch] = useState<string>(initialFilters.search ?? "");
  const [followPriority, setFollowPriority] = useState<string>(initialFilters.followPriority ?? "");
  const [valueLevel, setValueLevel] = useState<string>(initialFilters.valueLevel ?? "");
  const [country, setCountry] = useState<string>(initialFilters.country ?? "");
  const [quickCustomer, setQuickCustomer] = useState<{ id: string; name: string } | null>(null);
  const router = useRouter();
  const visibleCustomers = allCustomers;

  function filterUrl(next: {
    stage: string;
    dueOnly: boolean;
    search: string;
    followPriority: string;
    valueLevel: string;
    country: string;
  }, pageNumber = 1) {
    const params = new URLSearchParams();
    if (next.stage) params.set("stage", next.stage);
    if (next.dueOnly) params.set("dueOnly", initialFilters.dueOnly === "today" ? "today" : "1");
    if (next.search.trim()) params.set("search", next.search.trim());
    if (next.followPriority) params.set("followPriority", next.followPriority);
    if (next.valueLevel) params.set("valueLevel", next.valueLevel);
    if (next.country) params.set("country", next.country);
    if (pageNumber > 1) params.set("page", String(pageNumber));
    return params.size ? "/customers?" + params.toString() : "/customers";
  }

  function selectQuickTab(nextStage: string, nextDueOnly: boolean) {
    setStage(nextStage);
    setDueOnly(nextDueOnly);

    router.push(filterUrl({ stage: nextStage, dueOnly: nextDueOnly, search, followPriority, valueLevel, country }), { scroll: false });
  }

  function resetFilters() {
    setStage("");
    setDueOnly(false);
    setSearch("");
    setFollowPriority("");
    setValueLevel("");
    setCountry("");

    router.push(filterUrl({ stage: "", dueOnly: false, search: "", followPriority: "", valueLevel: "", country: "" }), { scroll: false });
  }

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();

    router.push(filterUrl({ stage, dueOnly, search, followPriority, valueLevel, country }), { scroll: false });
  }

  const activeTabClass =
    "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-slate-950 px-3.5 text-xs font-semibold text-white shadow-xs transition";
  const inactiveTabClass =
    "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-slate-400 hover:bg-slate-50";
  const activeWarningTabClass =
    "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-100 px-3.5 text-xs font-semibold text-amber-950 shadow-xs transition";

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2" role="tablist" aria-label="客户阶段快捷筛选">
        <button
          type="button"
          role="tab"
          aria-selected={!stage && !dueOnly}
          onClick={() => selectQuickTab("", false)}
          className={!stage && !dueOnly ? activeTabClass : inactiveTabClass}
        >
          <span>全部客户</span>
          <span className={!stage && !dueOnly ? "text-slate-300" : "text-slate-400"}>({counts.all})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={stage === "ordered" && !dueOnly}
          onClick={() => selectQuickTab("ordered", false)}
          className={stage === "ordered" && !dueOnly ? activeTabClass : inactiveTabClass}
        >
          <span>已成单客户</span>
          <span className={stage === "ordered" && !dueOnly ? "text-slate-300" : "text-slate-400"}>({counts.ordered})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={stage === "prospect" && !dueOnly}
          onClick={() => selectQuickTab("prospect", false)}
          className={stage === "prospect" && !dueOnly ? activeTabClass : inactiveTabClass}
        >
          <span>意向客户（未成单）</span>
          <span className={stage === "prospect" && !dueOnly ? "text-slate-300" : "text-slate-400"}>({counts.prospect})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={dueOnly}
          onClick={() => selectQuickTab("", true)}
          className={dueOnly ? activeWarningTabClass : inactiveTabClass}
        >
          <span>到期 / 逾期跟进提醒</span>
          {counts.due > 0 ? (
            <span className={dueOnly ? "text-amber-900" : "text-amber-700"}>({counts.due})</span>
          ) : null}
        </button>
      </div>

      <FilterBar className="list-filter-panel">
        <form className="list-filter-form customer-filter-form" onSubmit={handleFilterSubmit}>
          <label className={`${labelClassName} list-filter-search`}>
            搜索
            <input
              name="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);

              }}
              placeholder="客户名 / 联系方式"
              className={inputClassName}
            />
          </label>
          <label className={labelClassName}>
            跟进优先级
            <select
              name="followPriority"
              value={followPriority}
              onChange={(e) => {
                const next = e.target.value;
                setFollowPriority(next);

                router.push(filterUrl({ stage, dueOnly, search, followPriority: next, valueLevel, country }), { scroll: false });
              }}
              className={inputClassName}
            >
              <option value="">全部</option>
              {filterOptions.followPriorities.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </label>
          <label className={labelClassName}>
            客户价值等级
            <select
              name="valueLevel"
              value={valueLevel}
              onChange={(e) => {
                const next = e.target.value;
                setValueLevel(next);

                router.push(filterUrl({ stage, dueOnly, search, followPriority, valueLevel: next, country }), { scroll: false });
              }}
              className={inputClassName}
            >
              <option value="">全部</option>
              {filterOptions.valueLevels.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </label>
          <label className={labelClassName}>
            国家/渠道
            <select
              name="country"
              value={country}
              onChange={(e) => {
                const next = e.target.value;
                setCountry(next);

                router.push(filterUrl({ stage, dueOnly, search, followPriority, valueLevel, country: next }), { scroll: false });
              }}
              className={inputClassName}
            >
              <option value="">全部</option>
              {filterOptions.countries.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </label>
          <div className="list-filter-actions">
            <Button type="submit">筛选</Button>
            <Button type="button" variant="secondary" onClick={resetFilters}>清空</Button>
          </div>
        </form>
      </FilterBar>

      {dueFollow.length > 0 ? (
        <section className="mb-4 rounded-2xl border border-amber-200/80 bg-gradient-to-br from-white to-amber-50/70 p-4 shadow-sm shadow-amber-100/70">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-amber-950">
                到期 / 逾期跟进提醒（{dueFollow.length}）
              </h2>
              <p className="mt-0.5 text-xs text-amber-900">
                已按「下次联系日期」自动筛出已逾期、今日到期及 7 日内到期的客户，点击客户名即可直接追加跟进记录。
              </p>
            </div>
          </div>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {dueFollow.slice(0, 6).map((customer) => {
              const due = classifyFollowDue(customer.next_follow_date);
              return (
                <Link
                  key={customer.id}
                  href={`/customers/${customer.id}`}
                  className="flex items-start justify-between gap-3 rounded-xl border border-amber-200/70 bg-white px-3.5 py-2.5 text-sm shadow-xs transition hover:border-blue-300 hover:shadow-sm"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <strong className="truncate text-slate-950">{customer.name}</strong>
                      {customer.total_orders === 0 ? <Badge tone="info">意向</Badge> : null}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-slate-500">
                      {customer.country ?? "未填国家"} · {customer.last_follow_result || customer.remark || "待跟进"}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Badge tone={due.status === "overdue" ? "danger" : due.status === "today" ? "warning" : "info"}>
                      {due.label}
                    </Badge>
                    <div className="mt-1 text-[11px] text-slate-400">{formatDate(customer.next_follow_date)}</div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="mb-4 rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-sm shadow-slate-200/70">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">近5日已跟进客户</h2>
          <p className="mt-1 text-sm text-slate-500">展示最近5天内有跟进记录的客户，方便回顾什么时候跟进了谁、跟进状态和内容。</p>
        </div>
        {recentFollowed.length ? (
          <div className={`mt-3 ${tableShellClassName}`}>
            <table className="business-table w-full min-w-[1196px] table-fixed text-left text-sm [&_td]:whitespace-nowrap">
              <colgroup>
                <col className="w-[104px]" />
                <col className="w-[170px]" />
                <col className="w-[150px]" />
                <col className="w-[100px]" />
                <col className="w-[130px]" />
                <col className="w-[240px]" />
                <col className="w-[110px]" />
                <col className="w-[192px]" />
              </colgroup>
              <thead className={tableHeadClassName}>
                <tr>
                  <th className="px-4 py-3 font-medium">跟进日期</th>
                  <th className="px-4 py-3 font-medium">客户名</th>
                  <th className="px-4 py-3 font-medium">联系方式</th>
                  <th className="px-4 py-3 font-medium">国家/渠道</th>
                  <th className="px-4 py-3 font-medium">跟进结果/状态</th>
                  <th className="px-4 py-3 font-medium">跟进内容/备注</th>
                  <th className="px-4 py-3 font-medium">下次联系日期</th>
                  <th className="px-4 py-3 font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {recentFollowed.map((customer) => (
                  <tr key={customer.id} className={tableRowClassName}>
                    <td className="px-4 py-3">{formatDate(customer.last_follow_date)}</td>
                    <td className="truncate px-4 py-3 font-medium" title={customer.name}>
                      <Link href={`/customers/${customer.id}`} className="block truncate underline underline-offset-4">
                        {customer.name}
                      </Link>
                    </td>
                    <td className="truncate px-4 py-3" title={customer.contact ?? ""}>{customer.contact ?? "-"}</td>
                    <td className="truncate px-4 py-3" title={customer.country ?? ""}>{customer.country ?? "-"}</td>
                    <td className="px-4 py-3">{customer.last_follow_result ? <Badge tone="info">{customer.last_follow_result}</Badge> : "未填写"}</td>
                    <td className="truncate px-4 py-3 text-slate-600" title={customer.remark ?? ""}>{customer.remark ?? "-"}</td>
                    <td className="px-4 py-3">{formatDate(customer.next_follow_date)}</td>
                    <td className="px-4 py-3">
                      <CustomerActions id={customer.id} name={customer.name} onQuickView={(id, name) => setQuickCustomer({ id, name })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 text-sm text-slate-500">近5日暂无跟进记录</p>
        )}
      </section>

      <div className={tableShellClassName}>
        <table className="business-table w-full min-w-[1756px] table-fixed text-left text-sm [&_td]:whitespace-nowrap">
          <colgroup>
            <col className="w-[228px]" />
            <col className="w-[180px]" />
            <col className="w-[160px]" />
            <col className="w-[100px]" />
            <col className="w-[104px]" />
            <col className="w-[112px]" />
            <col className="w-[88px]" />
            <col className="w-[108px]" />
            <col className="w-[124px]" />
            <col className="w-[96px]" />
            <col className="w-[100px]" />
            <col className="w-[104px]" />
            <col className="w-[104px]" />
            <col className="w-[184px]" />
          </colgroup>
          <thead className={tableHeadClassName}>
            <tr>
              <th className={stickyActionHeaderClassName}>操作</th>
              <th className="px-4 py-3 font-medium">客户名</th>
              <th className="px-4 py-3 font-medium">联系方式</th>
              <th className="px-4 py-3 font-medium">国家/渠道</th>
              <th className="px-4 py-3 font-medium">首单日期</th>
              <th className="px-4 py-3 font-medium">最近下单<br />日期</th>
              <th className="px-4 py-3 text-right font-medium">历史<br />订单数</th>
              <th className="px-4 py-3 text-right font-medium">历史购买<br />总数量</th>
              <th className="px-4 py-3 text-right font-medium">历史销售额<br />RMB</th>
              <th className="px-4 py-3 font-medium">复购状态</th>
              <th className="px-4 py-3 font-medium">客户价值<br />等级</th>
              <th className="px-4 py-3 font-medium">客户复购<br />潜力</th>
              <th className="px-4 py-3 font-medium">跟进优先级</th>
              <th className="px-4 py-3 font-medium">建议跟进动作</th>
            </tr>
          </thead>
          <tbody>
            {visibleCustomers.length ? (
              visibleCustomers.map((customer) => (
                <tr key={customer.id} className={tableRowClassName}>
                  <td className={stickyActionCellClassName}>
                    <CustomerActions id={customer.id} name={customer.name} onQuickView={(id, name) => setQuickCustomer({ id, name })} />
                  </td>
                  <td className="truncate px-4 py-3 font-medium" title={customer.name}>
                    <Link href={`/customers/${customer.id}`} className="block truncate underline underline-offset-4">
                      {customer.name}
                    </Link>
                  </td>
                  <td className="truncate px-4 py-3" title={customer.contact ?? ""}>{customer.contact ?? "-"}</td>
                  <td className="truncate px-4 py-3" title={customer.country ?? ""}>{customer.country ?? "-"}</td>
                  <td className="px-4 py-3">{formatDate(customer.first_order_date)}</td>
                  <td className="px-4 py-3">{formatDate(customer.last_order_date)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatNumber(customer.total_orders)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatNumber(customer.total_quantity)}</td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{formatRmb(Number(customer.total_sales_rmb ?? 0))}</td>
                  <td className="px-4 py-3">{customer.repurchase_status}</td>
                  <td className="px-4 py-3">{customer.customer_value_level}</td>
                  <td className="px-4 py-3">{customer.repurchase_potential}</td>
                  <td className="px-4 py-3"><PriorityBadge value={customer.follow_priority} /></td>
                  <td className="truncate px-4 py-3 text-slate-600" title={customer.follow_suggestion ?? ""}>{customer.follow_suggestion ?? "-"}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td className="px-4 py-8 text-slate-500" colSpan={14}>当前筛选条件下暂无客户数据</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {(total > pageSize || page > 1) && (
        <nav aria-label="客户列表分页" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
          <span>第 {page} 页 · 共 {total} 位客户</span>
          <div className="flex gap-2">
            {page > 1 && <Button href={filterUrl({ stage, dueOnly, search, followPriority, valueLevel, country }, page - 1)} variant="secondary">上一页</Button>}
            {page * pageSize < total && <Button href={filterUrl({ stage, dueOnly, search, followPriority, valueLevel, country }, page + 1)} variant="secondary">下一页</Button>}
          </div>
        </nav>
      )}
      <CustomerQuickDrawer
        key={quickCustomer?.id ?? "closed"}
        customerId={quickCustomer?.id ?? null}
        initialName={quickCustomer?.name}
        onClose={() => setQuickCustomer(null)}
      />
    </>
  );
}

function CustomerActions({
  id,
  name,
  onQuickView,
}: {
  id: string;
  name: string;
  onQuickView: (id: string, name: string) => void;
}) {
  return (
    <div className="flex gap-1.5">
      <button
        type="button"
        onClick={() => onQuickView(id, name)}
        className="inline-flex h-8 cursor-pointer items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 transition hover:bg-blue-100"
      >
        速览
      </button>
      <Button href={`/customers/${id}`} variant="secondary" className="h-8 px-2.5">详情</Button>
      <Button href={`/customers/${id}/edit`} variant="secondary" className="h-8 px-2.5">跟进</Button>
    </div>
  );
}

function PriorityBadge({ value }: { value: string }) {
  if (value === "优先跟进") return <Badge tone="danger">{value}</Badge>;
  if (value === "可跟进") return <Badge tone="warning">{value}</Badge>;
  return <Badge>{value}</Badge>;
}
