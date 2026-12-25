"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { ListPosition } from "@/components/list-position";
import { ListProgress, useListNavigation } from "@/components/list-feedback";
import {
  BookOpen,
  ExternalLink,
  FileText,
  Kanban,
  List,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  ShoppingCart,
} from "lucide-react";
import { BuyerIntentRadar } from "@/components/buyer-intent-radar";
import { CustomerPipelineBoard } from "@/components/customer-pipeline-board";
import { CustomerQuickDrawer } from "@/components/customer-quick-drawer";
import { CopyInlineButton } from "@/components/order-row-controls";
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
import {
  LEAD_SOURCE_OPTIONS,
  PIPELINE_STAGES,
  pipelineStageTone,
  resolveEffectivePipelineStage,
  summarizeCustomerFinancialRisk,
  WA_CHANNEL_OPTIONS,
  type BuyerIntentSignal,
} from "@/lib/crm";
import {
  classifyFollowDue,
  computeAverageRepurchaseCycleDays,
  CUSTOMER_SORT_OPTIONS,
  normalizeCustomerSort,
  whatsAppHrefFromContact,
} from "@/lib/followups";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import type { CustomerFilterOptions, CustomerOverviewCounts } from "@/lib/data";
import type { Customer } from "@/lib/types";

type InitialFilters = {
  stage?: string;
  dueOnly?: string;
  search?: string;
  followPriority?: string;
  valueLevel?: string;
  country?: string;
  sort?: string;
  pipelineStage?: string;
  leadSource?: string;
  waChannel?: string;
  tag?: string;
  riskOnly?: string;
  view?: "list" | "board";
};

const stickyLeftHeaderClassName =
  "sticky left-0 z-10 border-r border-slate-200/80 bg-slate-50/95 px-4 py-3 font-medium shadow-[6px_0_12px_-12px_rgba(15,23,42,0.35)]";

const stickyLeftCellClassName =
  "sticky left-0 z-[1] border-r border-slate-100 bg-white px-4 py-2.5 shadow-[6px_0_12px_-12px_rgba(15,23,42,0.35)] transition-colors group-hover:bg-blue-50/40";

const stickyRightHeaderClassName =
  "sticky right-0 z-10 border-l border-slate-200/80 bg-slate-50/95 px-4 py-3 text-right font-medium shadow-[-6px_0_12px_-12px_rgba(15,23,42,0.35)]";

const stickyRightCellClassName =
  "sticky right-0 z-[1] border-l border-slate-100 bg-white px-4 py-2.5 text-right shadow-[-6px_0_12px_-12px_rgba(15,23,42,0.35)] transition-colors group-hover:bg-blue-50/40";

export function CustomersWorkspace({
  allCustomers,
  filterOptions,
  recentFollowed,
  dueFollow,
  intentRadar,
  pipelineProspects,
  counts,
  page,
  total,
  pageSize,
  initialFilters,
}: {
  allCustomers: Customer[];
  filterOptions: CustomerFilterOptions;
  recentFollowed: Customer[];
  dueFollow: Customer[];
  intentRadar: BuyerIntentSignal[];
  pipelineProspects: Customer[];
  counts: CustomerOverviewCounts;
  page: number;
  total: number;
  pageSize: number;
  initialFilters: InitialFilters;
}) {
  const [stage, setStage] = useState<string>(
    initialFilters.stage === "ordered" || initialFilters.stage === "prospect" ? initialFilters.stage : "",
  );
  const [dueOnly, setDueOnly] = useState<boolean>(initialFilters.dueOnly === "1" || initialFilters.dueOnly === "today");
  const [riskOnly, setRiskOnly] = useState<string>(
    initialFilters.riskOnly === "unpaid" || initialFilters.riskOnly === "shipped_unpaid" ? initialFilters.riskOnly : "",
  );
  const viewMode = initialFilters.view === "board" ? "board" : "list";
  const showRecentTab = useSearchParams().get("recent") === "1";
  const [search, setSearch] = useState<string>(initialFilters.search ?? "");
  const [followPriority, setFollowPriority] = useState<string>(initialFilters.followPriority ?? "");
  const [valueLevel, setValueLevel] = useState<string>(initialFilters.valueLevel ?? "");
  const [country, setCountry] = useState<string>(initialFilters.country ?? "");
  const [pipelineStage, setPipelineStage] = useState<string>(initialFilters.pipelineStage ?? "");
  const [leadSource, setLeadSource] = useState<string>(initialFilters.leadSource ?? "");
  const [waChannel, setWaChannel] = useState<string>(initialFilters.waChannel ?? "");
  const [tag, setTag] = useState<string>(initialFilters.tag ?? "");
  const [sort, setSort] = useState<string>(normalizeCustomerSort(initialFilters.sort));
  const [quickCustomer, setQuickCustomer] = useState<{ id: string; name: string } | null>(null);
  const { navigate, pending } = useListNavigation();
  const visibleCustomers = allCustomers;
  const hasFilters = Boolean(
    search.trim() ||
      followPriority ||
      valueLevel ||
      country ||
      stage ||
      dueOnly ||
      riskOnly ||
      pipelineStage ||
      leadSource ||
      waChannel ||
      tag ||
      sort !== "sales_desc",
  );

  type FilterState = {
    stage: string;
    dueOnly: boolean;
    dueWindow?: "1" | "today";
    riskOnly: string;
    search: string;
    followPriority: string;
    valueLevel: string;
    country: string;
    pipelineStage: string;
    leadSource: string;
    waChannel: string;
    tag: string;
    sort?: string;
    view?: "list" | "board";
  };

  function currentFilterState(overrides: Partial<FilterState> = {}): FilterState {
    return {
      stage,
      dueOnly,
      riskOnly,
      search,
      followPriority,
      valueLevel,
      country,
      pipelineStage,
      leadSource,
      waChannel,
      tag,
      sort,
      view: viewMode,
      ...overrides,
    };
  }

  function filterUrl(next: FilterState, pageNumber = 1) {
    const params = new URLSearchParams();
    if (next.view === "board") params.set("view", "board");
    if (next.stage) params.set("stage", next.stage);
    if (next.dueOnly) params.set("dueOnly", next.dueWindow ?? (initialFilters.dueOnly === "today" ? "today" : "1"));
    if (next.riskOnly) params.set("riskOnly", next.riskOnly);
    if (next.search.trim()) params.set("search", next.search.trim());
    if (next.followPriority) params.set("followPriority", next.followPriority);
    if (next.valueLevel) params.set("valueLevel", next.valueLevel);
    if (next.country) params.set("country", next.country);
    if (next.pipelineStage) params.set("pipelineStage", next.pipelineStage);
    if (next.leadSource) params.set("leadSource", next.leadSource);
    if (next.waChannel) params.set("waChannel", next.waChannel);
    if (next.tag) params.set("tag", next.tag);
    const activeSort = normalizeCustomerSort(next.sort ?? sort);
    if (activeSort !== "sales_desc") params.set("sort", activeSort);
    if (pageNumber > 1 && next.view !== "board") params.set("page", String(pageNumber));
    return params.size ? "/customers?" + params.toString() : "/customers";
  }

  function selectQuickTab(nextStage: string, nextDueOnly: boolean, nextRiskOnly = "") {
    setStage(nextStage);
    setDueOnly(nextDueOnly);
    setRiskOnly(nextRiskOnly);
    navigate(
      filterUrl(
        currentFilterState({
          stage: nextStage,
          dueOnly: nextDueOnly,
          riskOnly: nextRiskOnly,
          view: "list",
          sort: nextRiskOnly ? "unpaid_desc" : sort,
        }),
      ),
    );
  }

  function switchView(nextView: "list" | "board") {
    navigate(
      filterUrl(
        currentFilterState({
          view: nextView,
          stage: nextView === "board" ? "" : stage,
          dueOnly: nextView === "board" ? false : dueOnly,
          riskOnly: nextView === "board" ? "" : riskOnly,
        }),
      ),
    );
  }

  function resetFilters() {
    setStage("");
    setDueOnly(false);
    setRiskOnly("");
    setSearch("");
    setFollowPriority("");
    setValueLevel("");
    setCountry("");
    setPipelineStage("");
    setLeadSource("");
    setWaChannel("");
    setTag("");
    setSort("sales_desc");
    navigate(
      filterUrl({
        stage: "",
        dueOnly: false,
        riskOnly: "",
        search: "",
        followPriority: "",
        valueLevel: "",
        country: "",
        pipelineStage: "",
        leadSource: "",
        waChannel: "",
        tag: "",
        sort: "sales_desc",
        view: viewMode,
      }),
    );
  }

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    navigate(filterUrl(currentFilterState()));
  }

  const activeTab = showRecentTab
    ? "recent"
    : viewMode === "board"
      ? "board"
      : riskOnly
        ? "unpaid"
        : dueOnly
          ? "due"
          : stage === "ordered"
            ? "ordered"
            : stage === "prospect"
              ? "prospect"
              : "all";

  const tabItems: Array<{
    key: string;
    label: string;
    count: number;
    tone?: "neutral" | "warning" | "danger";
    onClick: () => void;
  }> = [
    { key: "all", label: "全部客户", count: counts.all, onClick: () => selectQuickTab("", false) },
    { key: "ordered", label: "已成单", count: counts.ordered, onClick: () => selectQuickTab("ordered", false) },
    { key: "prospect", label: "意向未成单", count: counts.prospect, onClick: () => selectQuickTab("prospect", false) },
    {
      key: "due",
      label: initialFilters.dueOnly === "today" ? "今日及逾期" : "7 天内及逾期",
      count: initialFilters.dueOnly === "today" ? total : counts.due,
      tone: "warning",
      onClick: () => selectQuickTab("", true),
    },
    ...(counts.unpaid > 0 || riskOnly
      ? [
          {
            key: "unpaid",
            label: counts.shippedUnpaid > 0 ? `有未结尾款（已发未结 ${counts.shippedUnpaid}）` : "有未结尾款",
            count: counts.unpaid,
            tone: (counts.shippedUnpaid > 0 ? "danger" : "warning") as "danger" | "warning",
            onClick: () => selectQuickTab("", false, "unpaid"),
          },
        ]
      : []),
    {
      key: "recent",
      label: "近5日已跟进",
      count: recentFollowed.length,
      onClick: () => {
        const url = new URL(window.location.href);
        url.searchParams.delete("view");
        url.searchParams.set("recent", "1");
        window.history.replaceState(null, "", url.pathname + url.search);
      },
    },
  ];

  const leadSourceOptions = Array.from(new Set([...LEAD_SOURCE_OPTIONS, ...filterOptions.leadSources]));
  const waChannelOptions = Array.from(new Set([...WA_CHANNEL_OPTIONS, ...filterOptions.waChannels]));
  const pipelineStageOptions = filterOptions.pipelineStages.length ? filterOptions.pipelineStages : [...PIPELINE_STAGES];

  return (
    <>
      <ListPosition list="/customers" />
      <ListProgress pending={pending} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="客户阶段快捷筛选">
          {tabItems.map((tab) => {
            const isActive = activeTab === tab.key;
            const activeLook =
              tab.tone === "danger"
                ? "border-rose-600 bg-rose-600 text-white shadow-sm"
                : tab.tone === "warning"
                  ? "border-amber-600 bg-amber-600 text-white shadow-sm"
                  : "border-[#0f274a] bg-[#0f274a] text-white shadow-sm";
            const pillClass = isActive
              ? "bg-white/20 text-white"
              : tab.tone === "danger" && tab.count > 0
                ? "bg-rose-100 text-rose-800"
                : tab.tone === "warning" && tab.count > 0
                  ? "bg-amber-100 text-amber-800"
                  : "bg-slate-100 text-slate-600";
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={tab.onClick}
                className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition ${
                  isActive
                    ? activeLook
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <span>{tab.label}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${pillClass}`}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 text-xs shadow-2xs">
          <button
            type="button"
            onClick={() => switchView("list")}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 font-semibold transition ${
              viewMode === "list" && !showRecentTab
                ? "bg-[#0f274a] text-white"
                : "text-slate-600 hover:text-slate-950"
            }`}
          >
            <List className="size-3.5" aria-hidden />
            列表
          </button>
          <button
            type="button"
            onClick={() => switchView("board")}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 font-semibold transition ${
              viewMode === "board" && !showRecentTab
                ? "bg-[#0f274a] text-white"
                : "text-slate-600 hover:text-slate-950"
            }`}
          >
            <Kanban className="size-3.5" aria-hidden />
            商机看板
          </button>
        </div>
      </div>

      {!showRecentTab ? (
        <BuyerIntentRadar
          signals={intentRadar}
          onQuickView={(id, name) => setQuickCustomer({ id, name })}
        />
      ) : null}

      {dueOnly && !showRecentTab && viewMode === "list" && (
        <div className="mb-3 flex flex-wrap gap-3 text-sm text-slate-600">
          <span>当前匹配 {total} 位</span>
          <Link
            href={filterUrl(
              currentFilterState({
                dueWindow: initialFilters.dueOnly === "today" ? "1" : "today",
              }),
            )}
            className="text-blue-700 hover:underline"
          >
            {initialFilters.dueOnly === "today" ? "同时查看未来 7 天" : "只看今日及逾期"}
          </Link>
        </div>
      )}
      {dueFollow.length > 0 && !showRecentTab && !dueOnly && viewMode === "list" ? (
        <section className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200/80 bg-gradient-to-r from-amber-50/80 to-white px-4 py-2.5 text-xs shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="warning">7 天内及逾期 {counts.due} 位</Badge>
            <span className="text-slate-600">优先提醒：</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {dueFollow.slice(0, 4).map((c) => {
                const due = classifyFollowDue(c.next_follow_date);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setQuickCustomer({ id: c.id, name: c.name })}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 transition hover:border-blue-300 hover:text-blue-700"
                  >
                    <span className="max-w-[120px] truncate">{c.name}</span>
                    <span className={due.status === "overdue" ? "font-semibold text-rose-700" : "font-semibold text-amber-700"}>
                      {due.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <button
            type="button"
            onClick={() => selectQuickTab("", true)}
            className="cursor-pointer font-semibold text-amber-900 hover:underline"
          >
            查看全部提醒 →
          </button>
        </section>
      ) : null}

      {!showRecentTab ? (
        <>
          <FilterBar className="list-filter-panel">
            <form className="list-filter-form customer-filter-form" onSubmit={handleFilterSubmit}>
              <label className={`${labelClassName} list-filter-search`}>
                搜索
                <input
                  name="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="客户名 / 电话 / 标签 / 抬头 / 货代 / 备注"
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
                    navigate(filterUrl(currentFilterState({ followPriority: next })));
                  }}
                  className={inputClassName}
                >
                  <option value="">全部</option>
                  {filterOptions.followPriorities.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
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
                    navigate(filterUrl(currentFilterState({ valueLevel: next })));
                  }}
                  className={inputClassName}
                >
                  <option value="">全部</option>
                  {filterOptions.valueLevels.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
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
                    navigate(filterUrl(currentFilterState({ country: next })));
                  }}
                  className={inputClassName}
                >
                  <option value="">全部</option>
                  {filterOptions.countries.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelClassName}>
                排序方式
                <select
                  name="sort"
                  value={sort}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSort(next);
                    navigate(filterUrl(currentFilterState({ sort: next })));
                  }}
                  className={inputClassName}
                >
                  {CUSTOMER_SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="list-filter-actions">
                <Button type="submit">筛选</Button>
                {hasFilters ? (
                  <Button type="button" variant="secondary" onClick={resetFilters}>
                    清空
                  </Button>
                ) : null}
              </div>

              <div className="col-span-full grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-2.5 sm:grid-cols-4">
                <label className={labelClassName}>
                  商机阶段
                  <select
                    name="pipelineStage"
                    value={pipelineStage}
                    onChange={(e) => {
                      const next = e.target.value;
                      setPipelineStage(next);
                      navigate(filterUrl(currentFilterState({ pipelineStage: next, view: "list" })));
                    }}
                    className={`${inputClassName} h-9! text-xs`}
                  >
                    <option value="">全部阶段</option>
                    {pipelineStageOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={labelClassName}>
                  客户标签
                  <select
                    name="tag"
                    value={tag}
                    onChange={(e) => {
                      const next = e.target.value;
                      setTag(next);
                      navigate(filterUrl(currentFilterState({ tag: next })));
                    }}
                    className={`${inputClassName} h-9! text-xs`}
                  >
                    <option value="">全部标签</option>
                    {filterOptions.tags.map((opt) => (
                      <option key={opt} value={opt}>
                        #{opt}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={labelClassName}>
                  获客来源
                  <select
                    name="leadSource"
                    value={leadSource}
                    onChange={(e) => {
                      const next = e.target.value;
                      setLeadSource(next);
                      navigate(filterUrl(currentFilterState({ leadSource: next })));
                    }}
                    className={`${inputClassName} h-9! text-xs`}
                  >
                    <option value="">全部来源</option>
                    {leadSourceOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={labelClassName}>
                  主沟通号（WA）
                  <select
                    name="waChannel"
                    value={waChannel}
                    onChange={(e) => {
                      const next = e.target.value;
                      setWaChannel(next);
                      navigate(filterUrl(currentFilterState({ waChannel: next })));
                    }}
                    className={`${inputClassName} h-9! text-xs`}
                  >
                    <option value="">全部沟通号</option>
                    {waChannelOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </form>
          </FilterBar>

          {viewMode === "board" ? (
            <CustomerPipelineBoard
              prospects={pipelineProspects}
              orderedCount={counts.ordered}
              onQuickView={(id, name) => setQuickCustomer({ id, name })}
              onSelectOrderedTab={() => selectQuickTab("ordered", false)}
            />
          ) : (
            <>
          <div className={`customer-list ${tableShellClassName}`}>
            <table className="w-full table-fixed text-left text-sm">
              <colgroup>
                <col className="w-[19%]" />
                <col className="w-[10%]" />
                <col className="w-[12.5%]" />
                <col className="w-[11.5%]" />
                <col className="w-[11.5%]" />
                <col className="w-[12%]" />
                <col className="w-[13.5%]" />
                <col className="w-[10%]" />
              </colgroup>
              <thead className={tableHeadClassName}>
                <tr>
                  <th className={stickyLeftHeaderClassName}>客户 / 联系方式</th>
                  <th className="px-4 py-3 font-medium">国家 / 品类</th>
                  <th className="px-4 py-3 font-medium">交易汇总</th>
                  <th className="px-4 py-3 font-medium">下单时间</th>
                  <th className="px-4 py-3 font-medium">分层 / 复购</th>
                  <th className="px-4 py-3 font-medium">跟进状态</th>
                  <th className="px-4 py-3 font-medium">建议动作 / 备注</th>
                  <th className={stickyRightHeaderClassName}>操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleCustomers.length ? (
                  visibleCustomers.map((customer) => {
                    const isProspect = Number(customer.total_orders ?? 0) === 0;
                    const effectiveStage = resolveEffectivePipelineStage(customer);
                    const risk = summarizeCustomerFinancialRisk(customer);
                    const due = classifyFollowDue(customer.next_follow_date);
                    const avgCycle = computeAverageRepurchaseCycleDays(
                      customer.first_order_date,
                      customer.last_order_date,
                      customer.total_orders,
                    );
                    const overCycle =
                      avgCycle != null &&
                      customer.days_since_last_order != null &&
                      customer.days_since_last_order > avgCycle &&
                      customer.follow_priority !== "不再跟进";
                    const rowTags = Array.isArray(customer.tags) ? customer.tags : [];
                    return (
                      <tr data-row-id={customer.id} data-version={customer.updated_at} key={customer.id} className={`${tableRowClassName} group bg-white`}>
                        <td className={stickyLeftCellClassName}>
                          <div className="min-w-0 leading-snug">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <Link
                                href={`/customers/${customer.id}`}
                                className="truncate font-semibold text-slate-950 hover:text-blue-700 hover:underline"
                                title={customer.name}
                              >
                                {customer.name}
                              </Link>
                              {isProspect ? <Badge tone={pipelineStageTone(effectiveStage)}>{effectiveStage}</Badge> : null}
                              {customer.wa_channel ? (
                                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                  {customer.wa_channel}
                                </span>
                              ) : null}
                            </div>
                            <div className="group/copy mt-0.5 flex min-w-0 items-center gap-1 text-xs text-slate-500">
                              <span className="truncate" title={customer.contact ?? ""}>
                                {customer.contact ?? "-"}
                              </span>
                              {customer.contact ? <CopyInlineButton value={customer.contact} label="复制联系方式" /> : null}
                            </div>
                            {rowTags.length > 0 ? (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {rowTags.slice(0, 2).map((t) => (
                                  <span
                                    key={t}
                                    className="rounded bg-blue-50 px-1.5 py-0.2 text-[10px] font-medium text-blue-700"
                                  >
                                    #{t}
                                  </span>
                                ))}
                                {rowTags.length > 2 ? (
                                  <span className="text-[10px] text-slate-400">+{rowTags.length - 2}</span>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        </td>

                        <td className="px-4 py-2.5" title={[customer.country, customer.main_product_line, customer.lead_source].filter(Boolean).join(" / ")}>
                          <div className="min-w-0 leading-snug">
                            <div className="truncate text-slate-800">{customer.country ?? "-"}</div>
                            <div className="mt-0.5 truncate text-xs text-slate-500">
                              {customer.main_product_line || customer.lead_source || "-"}
                            </div>
                          </div>
                        </td>

                        <td className="px-4 py-2.5 tabular-nums">
                          {isProspect ? (
                            <span className="text-xs text-slate-400">尚未成单</span>
                          ) : (
                            <div className="leading-snug">
                              <div className="font-semibold text-slate-950">{formatRmb(Number(customer.total_sales_rmb ?? 0))}</div>
                              <div className="mt-0.5 text-xs text-slate-500">
                                {formatNumber(customer.total_orders)} 单 · {formatNumber(customer.total_quantity)} 件
                              </div>
                              {risk.isUrgentShippedUnpaid ? (
                                <div className="mt-1">
                                  <Badge tone="danger">已发未结 {formatRmb(risk.shippedUnpaidRmb)}</Badge>
                                </div>
                              ) : risk.unpaidBalanceRmb > 0 ? (
                                <div className="mt-1">
                                  <Badge tone="warning">待收尾款 {formatRmb(risk.unpaidBalanceRmb)}</Badge>
                                </div>
                              ) : risk.pendingShipCount > 0 ? (
                                <div className="mt-1">
                                  <Badge tone="info">待发 {risk.pendingShipCount} 单</Badge>
                                </div>
                              ) : null}
                            </div>
                          )}
                        </td>

                        <td data-label="最近下单" className="px-4 py-2.5 tabular-nums">
                          {isProspect ? (
                            <span className="text-xs text-slate-400">-</span>
                          ) : (
                            <div className="leading-snug">
                              <div className="text-slate-800">{formatDate(customer.last_order_date)}</div>
                              <div className={`mt-0.5 text-xs ${overCycle ? "font-medium text-amber-700" : "text-slate-400"}`}>
                                {customer.days_since_last_order != null
                                  ? `距今 ${customer.days_since_last_order} 天${avgCycle ? ` · 均 ${avgCycle} 天` : ""}`
                                  : `首单 ${formatDate(customer.first_order_date)}`}
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-2.5">
                          <div className="min-w-0 leading-snug">
                            <div className="truncate text-slate-800">
                              {customer.customer_value_level}
                              {!isProspect && customer.repurchase_status ? (
                                <span className="ml-1 text-xs text-slate-500">· {customer.repurchase_status}</span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 truncate text-xs text-slate-500">{customer.repurchase_potential}</div>
                          </div>
                        </td>

                        <td className="px-4 py-2.5">
                          <div className="flex flex-col items-start gap-1">
                            <PriorityBadge value={customer.follow_priority} />
                            {due.status === "overdue" ? (
                              <span className="text-xs font-semibold text-rose-700">{due.label}</span>
                            ) : due.status === "today" ? (
                              <span className="text-xs font-semibold text-amber-700">{due.label}</span>
                            ) : customer.next_follow_date ? (
                              <span className="text-xs text-slate-500 tabular-nums">{formatDate(customer.next_follow_date)}</span>
                            ) : null}
                          </div>
                        </td>

                        <td
                          className="px-4 py-2.5"
                          title={[customer.follow_suggestion, customer.remark].filter(Boolean).join(" / ")}
                        >
                          <div className="min-w-0 leading-snug">
                            <div className="truncate text-slate-700">{customer.follow_suggestion || customer.last_follow_result || "-"}</div>
                            {customer.remark ? (
                              <div className="mt-0.5 truncate text-xs text-slate-400">{customer.remark}</div>
                            ) : null}
                          </div>
                        </td>

                        <td className={stickyRightCellClassName}>
                          <CustomerRowActions
                            customer={customer}
                            onQuickView={(id, name) => setQuickCustomer({ id, name })}
                          />
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td className="px-4 py-10 text-center text-slate-500" colSpan={8}>
                      当前筛选条件下暂无客户数据
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {(total > pageSize || page > 1) && (
            <nav aria-label="客户列表分页" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
              <span>
                第 {page} 页 · 共 {formatNumber(total)} 位客户
              </span>
              <div className="flex gap-2">
                {page > 1 && (
                  <Button
                    href={filterUrl(currentFilterState(), page - 1)}
                    variant="secondary"
                  >
                    上一页
                  </Button>
                )}
                {page * pageSize < total && (
                  <Button
                    href={filterUrl(currentFilterState(), page + 1)}
                    variant="secondary"
                  >
                    下一页
                  </Button>
                )}
              </div>
            </nav>
          )}
            </>
          )}
        </>
      ) : (
        <section className={`customer-list ${tableShellClassName}`}>
          <table className="w-full table-fixed text-left text-sm">
            <colgroup>
              <col className="w-[11%]" />
              <col className="w-[21%]" />
              <col className="w-[11%]" />
              <col className="w-[14%]" />
              <col className="w-[22%]" />
              <col className="w-[11%]" />
              <col className="w-[10%]" />
            </colgroup>
            <thead className={tableHeadClassName}>
              <tr>
                <th className="px-4 py-3 font-medium">跟进日期</th>
                <th className="px-4 py-3 font-medium">客户 / 联系方式</th>
                <th className="px-4 py-3 font-medium">国家 / 渠道</th>
                <th className="px-4 py-3 font-medium">跟进结果</th>
                <th className="px-4 py-3 font-medium">备注</th>
                <th className="px-4 py-3 font-medium">下次联系</th>
                <th className={stickyRightHeaderClassName}>操作</th>
              </tr>
            </thead>
            <tbody>
              {recentFollowed.length ? (
                recentFollowed.map((customer) => (
                  <tr data-row-id={customer.id} data-version={customer.updated_at} key={customer.id} className={`${tableRowClassName} group bg-white`}>
                    <td data-label="跟进日期" className="px-4 py-3 text-slate-600 tabular-nums">{formatDate(customer.last_follow_date)}</td>
                    <td className="px-4 py-2.5">
                      <div className="min-w-0 leading-snug">
                        <Link
                          href={`/customers/${customer.id}`}
                          className="block truncate font-semibold text-slate-950 hover:text-blue-700 hover:underline"
                          title={customer.name}
                        >
                          {customer.name}
                        </Link>
                        <div className="group/copy mt-0.5 flex min-w-0 items-center gap-1 text-xs text-slate-500">
                          <span className="truncate">{customer.contact ?? "-"}</span>
                          {customer.contact ? <CopyInlineButton value={customer.contact} label="复制联系方式" /> : null}
                        </div>
                      </div>
                    </td>
                    <td className="truncate px-4 py-3 text-slate-700">{customer.country ?? "-"}</td>
                    <td className="px-4 py-3">
                      {customer.last_follow_result ? <Badge tone="info">{customer.last_follow_result}</Badge> : <span className="text-slate-400">未填写</span>}
                    </td>
                    <td className="truncate px-4 py-3 text-slate-600" title={customer.remark ?? ""}>
                      {customer.remark ?? "-"}
                    </td>
                    <td data-label="下次联系" className="px-4 py-3 text-slate-600 tabular-nums">{formatDate(customer.next_follow_date)}</td>
                    <td className={stickyRightCellClassName}>
                      <CustomerRowActions
                        customer={customer}
                        onQuickView={(id, name) => setQuickCustomer({ id, name })}
                      />
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="px-4 py-10 text-center text-slate-500" colSpan={7}>
                    近 5 日暂无跟进记录
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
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

function CustomerRowActions({
  customer,
  onQuickView,
}: {
  customer: Customer;
  onQuickView: (id: string, name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{ top: number; right: number; above: boolean } | null>(null);
  const waHref = whatsAppHrefFromContact(customer.contact);

  useEffect(() => {
    if (!open) return;
    function updatePos() {
      const el = anchorRef.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      const above = window.innerHeight - box.bottom < 240 && box.top > 240;
      setRect({
        top: above ? box.top - 6 : box.bottom + 6,
        right: Math.max(12, window.innerWidth - box.right),
        above,
      });
    }
    updatePos();
    const frame = window.requestAnimationFrame(updatePos);
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!anchorRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); anchorRef.current?.focus({ preventScroll: true }); }
    };
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", updatePos, true);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", updatePos, true);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
      <button
        type="button"
        onClick={() => onQuickView(customer.id, customer.name)}
        className="inline-flex h-8 cursor-pointer items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 transition hover:bg-blue-100"
      >
        速览
      </button>
      <button
        ref={anchorRef}
        type="button"
        aria-label={`更多操作 ${customer.name}`}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-transparent text-slate-500 transition hover:border-slate-200 hover:bg-slate-100 hover:text-slate-900"
      >
        <MoreHorizontal className="size-4" />
      </button>

      {open && rect && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              style={{
                position: "fixed",
                top: rect.top,
                right: rect.right,
                transform: rect.above ? "translateY(-100%)" : undefined,
              }}
              role="menu"
              className="workspace-menu z-[130] w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/15"
            >
              <Link
                href={`/customers/${customer.id}`}
                onClick={() => setOpen(false)}
                role="menuitem"
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950"
              >
                <ExternalLink className="size-3.5 text-slate-400" />
                打开客户全景档案
              </Link>
              <Link
                href={`/customers/${customer.id}/edit`}
                onClick={() => setOpen(false)}
                role="menuitem"
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950"
              >
                <Pencil className="size-3.5 text-slate-400" />
                编辑资料 / 默认单据
              </Link>
              {waHref ? (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpen(false)}
                  role="menuitem"
                  className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                >
                  <MessageCircle className="size-3.5" />
                  WhatsApp 直聊
                </a>
              ) : null}
              <div className="my-1 border-t border-slate-100" />
              <Link
                href={`/orders/new?customer=${customer.id}`}
                onClick={() => setOpen(false)}
                role="menuitem"
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700"
              >
                <ShoppingCart className="size-3.5 text-slate-400" />
                新建订单
              </Link>
              <Link
                href={`/trade-documents/new?type=pi&customer=${customer.id}`}
                onClick={() => setOpen(false)}
                role="menuitem"
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700"
              >
                <FileText className="size-3.5 text-slate-400" />
                制作 PI 报价单
              </Link>
              <Link
                href={`/catalog/shares?customer=${customer.id}`}
                onClick={() => setOpen(false)}
                role="menuitem"
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700"
              >
                <BookOpen className="size-3.5 text-slate-400" />
                制作专属画册
              </Link>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function PriorityBadge({ value }: { value: string }) {
  if (value === "优先跟进") return <Badge tone="danger">{value}</Badge>;
  if (value === "可跟进") return <Badge tone="warning">{value}</Badge>;
  return <Badge>{value}</Badge>;
}
