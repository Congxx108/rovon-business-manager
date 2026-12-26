"use client";

import { useQuickIntent } from "@/components/intent";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useSWR, { useSWRConfig } from "swr";
import { ListPosition } from "@/components/list-position";
import { ListProgress } from "@/components/list-feedback";
import { invalidateSwrPrefixes, preloadSwrKey } from "@/components/swr-provider";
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
  SlidersHorizontal,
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

type CustomersListPayload = {
  customers: Customer[];
  count: number;
  page: number;
  pageSize: number;
  counts: CustomerOverviewCounts;
  filterOptions: CustomerFilterOptions;
  intentRadar: BuyerIntentSignal[];
  pipelineProspects: Customer[];
};

function customersApiKeyFromHref(href: string) {
  return "/api" + href;
}

function buildCustomersHref(filters: InitialFilters, pageNumber = 1) {
  const params = new URLSearchParams();
  if (filters.view === "board") params.set("view", "board");
  if (filters.stage) params.set("stage", filters.stage);
  if (filters.dueOnly) params.set("dueOnly", filters.dueOnly);
  if (filters.riskOnly) params.set("riskOnly", filters.riskOnly);
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.followPriority) params.set("followPriority", filters.followPriority);
  if (filters.valueLevel) params.set("valueLevel", filters.valueLevel);
  if (filters.country) params.set("country", filters.country);
  if (filters.pipelineStage) params.set("pipelineStage", filters.pipelineStage);
  if (filters.leadSource) params.set("leadSource", filters.leadSource);
  if (filters.waChannel) params.set("waChannel", filters.waChannel);
  if (filters.tag) params.set("tag", filters.tag);
  const activeSort = normalizeCustomerSort(filters.sort);
  if (activeSort !== "sales_desc") params.set("sort", activeSort);
  if (pageNumber > 1 && filters.view !== "board") params.set("page", String(pageNumber));
  return params.size ? "/customers?" + params.toString() : "/customers";
}

function parseCustomersUrl(searchString: string): { filters: InitialFilters; page: number } {
  const params = new URLSearchParams(searchString);
  const requestedPage = Number(params.get("page"));
  const recent = params.get("recent");
  const rawSort = params.get("sort") || undefined;
  return {
    filters: {
      stage: params.get("stage") || undefined,
      dueOnly: params.get("dueOnly") || undefined,
      riskOnly: params.get("riskOnly") || undefined,
      search: params.get("search") || undefined,
      followPriority: params.get("followPriority") || undefined,
      valueLevel: params.get("valueLevel") || undefined,
      country: params.get("country") || undefined,
      pipelineStage: params.get("pipelineStage") || undefined,
      leadSource: params.get("leadSource") || undefined,
      waChannel: params.get("waChannel") || undefined,
      tag: params.get("tag") || undefined,
      sort: recent === "1" && !rawSort ? "last_follow_desc" : rawSort,
      view: params.get("view") === "board" ? "board" : "list",
    },
    page: Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1,
  };
}

export function CustomersWorkspace({
  allCustomers,
  filterOptions: initialFilterOptions,
  intentRadar: initialIntentRadar,
  pipelineProspects: initialPipelineProspects,
  counts: initialCounts,
  page: initialPage,
  total: initialTotal,
  pageSize,
  initialFilters,
  refreshToken = "",
}: {
  allCustomers: Customer[];
  filterOptions: CustomerFilterOptions;
  intentRadar: BuyerIntentSignal[];
  pipelineProspects: Customer[];
  counts: CustomerOverviewCounts;
  page: number;
  total: number;
  pageSize: number;
  initialFilters: InitialFilters;
  refreshToken?: string;
}) {
  const { mutate } = useSWRConfig();
  const initialHref = useMemo(() => buildCustomersHref(initialFilters, initialPage), [initialFilters, initialPage]);
  const initialApiKey = customersApiKeyFromHref(initialHref);
  const initialPayload = useMemo<CustomersListPayload>(
    () => ({
      customers: allCustomers,
      count: initialTotal,
      page: initialPage,
      pageSize,
      counts: initialCounts,
      filterOptions: initialFilterOptions,
      intentRadar: initialIntentRadar,
      pipelineProspects: initialPipelineProspects,
    }),
    [
      allCustomers,
      initialTotal,
      initialPage,
      pageSize,
      initialCounts,
      initialFilterOptions,
      initialIntentRadar,
      initialPipelineProspects,
    ],
  );

  const [activeHref, setActiveHref] = useState<string>(initialHref);
  const [stage, setStage] = useState<string>(
    initialFilters.stage === "ordered" || initialFilters.stage === "prospect" ? initialFilters.stage : "",
  );
  const [dueOnly, setDueOnly] = useState<boolean>(initialFilters.dueOnly === "1" || initialFilters.dueOnly === "today");
  const [dueWindow, setDueWindow] = useState<"1" | "today">(initialFilters.dueOnly === "today" ? "today" : "1");
  const [riskOnly, setRiskOnly] = useState<string>(
    initialFilters.riskOnly === "unpaid" || initialFilters.riskOnly === "shipped_unpaid" ? initialFilters.riskOnly : "",
  );
  const [viewMode, setViewMode] = useState<"list" | "board">(initialFilters.view === "board" ? "board" : "list");
  const [search, setSearch] = useState<string>(initialFilters.search ?? "");
  const [followPriority, setFollowPriority] = useState<string>(initialFilters.followPriority ?? "");
  const [valueLevel, setValueLevel] = useState<string>(initialFilters.valueLevel ?? "");
  const [country, setCountry] = useState<string>(initialFilters.country ?? "");
  const [pipelineStage, setPipelineStage] = useState<string>(initialFilters.pipelineStage ?? "");
  const [leadSource, setLeadSource] = useState<string>(initialFilters.leadSource ?? "");
  const [waChannel, setWaChannel] = useState<string>(initialFilters.waChannel ?? "");
  const [tag, setTag] = useState<string>(initialFilters.tag ?? "");
  const [sort, setSort] = useState<string>(normalizeCustomerSort(initialFilters.sort));
  const [currentPage, setCurrentPage] = useState<number>(initialPage);
  const secondaryFilterCount = [pipelineStage, tag, leadSource, waChannel].filter(Boolean).length;
  const [showMoreFilters, setShowMoreFilters] = useState<boolean>(secondaryFilterCount > 0);
  const [quickCustomer, setQuickCustomer] = useState<{ id: string; name: string } | null>(null);

  const lastRefreshRef = useRef(refreshToken);
  useEffect(() => {
    void mutate(initialApiKey, initialPayload, { revalidate: false });
    if (lastRefreshRef.current !== refreshToken) {
      lastRefreshRef.current = refreshToken;
      void invalidateSwrPrefixes("/api/customers");
    }
  }, [initialApiKey, initialPayload, mutate, refreshToken]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseCustomersUrl(window.location.search);
      const f = parsed.filters;
      setStage(f.stage === "ordered" || f.stage === "prospect" ? f.stage : "");
      setDueOnly(f.dueOnly === "1" || f.dueOnly === "today");
      setDueWindow(f.dueOnly === "today" ? "today" : "1");
      setRiskOnly(f.riskOnly === "unpaid" || f.riskOnly === "shipped_unpaid" ? f.riskOnly : "");
      setViewMode(f.view === "board" ? "board" : "list");
      setSearch(f.search ?? "");
      setFollowPriority(f.followPriority ?? "");
      setValueLevel(f.valueLevel ?? "");
      setCountry(f.country ?? "");
      setPipelineStage(f.pipelineStage ?? "");
      setLeadSource(f.leadSource ?? "");
      setWaChannel(f.waChannel ?? "");
      setTag(f.tag ?? "");
      setSort(normalizeCustomerSort(f.sort));
      setCurrentPage(parsed.page);
      setActiveHref(buildCustomersHref(f, parsed.page));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const apiKey = customersApiKeyFromHref(activeHref);
  const isInitialKey = apiKey === initialApiKey;
  const { data: swrData, isValidating } = useSWR<CustomersListPayload>(apiKey, {
    fallbackData: isInitialKey ? initialPayload : undefined,
    revalidateOnMount: !isInitialKey,
    keepPreviousData: true,
  });

  const payload = swrData ?? initialPayload;
  const visibleCustomers = payload.customers;
  const filterOptions = payload.filterOptions;
  const intentRadar = payload.intentRadar;
  const pipelineProspects = payload.pipelineProspects;
  const counts = payload.counts;
  const page = currentPage;
  const total = payload.count;
  const pending = isValidating;

  function navigate(href: string, targetPage = 1) {
    setActiveHref(href);
    setCurrentPage(targetPage);
    if (typeof window !== "undefined" && window.location.pathname + window.location.search !== href) {
      window.history.pushState(null, "", href);
    }
  }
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
    if (next.dueOnly) params.set("dueOnly", next.dueWindow ?? dueWindow);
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

  function quickTabHref(nextStage: string, nextDueOnly: boolean, nextRiskOnly = "") {
    return filterUrl(
      currentFilterState({
        stage: nextStage,
        dueOnly: nextDueOnly,
        riskOnly: nextRiskOnly,
        view: "list",
        sort: nextRiskOnly ? "unpaid_desc" : sort,
      }),
    );
  }

  function viewHref(nextView: "list" | "board") {
    return filterUrl(
      currentFilterState({
        view: nextView,
        stage: nextView === "board" ? "" : stage,
        dueOnly: nextView === "board" ? false : dueOnly,
        riskOnly: nextView === "board" ? "" : riskOnly,
      }),
    );
  }

  function selectQuickTab(nextStage: string, nextDueOnly: boolean, nextRiskOnly = "") {
    setViewMode("list");
    setStage(nextStage);
    setDueOnly(nextDueOnly);
    setRiskOnly(nextRiskOnly);
    if (nextRiskOnly) setSort("unpaid_desc");
    navigate(quickTabHref(nextStage, nextDueOnly, nextRiskOnly), 1);
  }

  function switchView(nextView: "list" | "board") {
    setViewMode(nextView);
    if (nextView === "board") {
      setStage("");
      setDueOnly(false);
      setRiskOnly("");
    }
    navigate(viewHref(nextView), 1);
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

  const activeTab = viewMode === "board"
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
    href: string;
    tone?: "neutral" | "warning" | "danger";
    onClick: () => void;
  }> = [
    { key: "all", label: "全部客户", count: counts.all, href: quickTabHref("", false), onClick: () => selectQuickTab("", false) },
    { key: "ordered", label: "已成单", count: counts.ordered, href: quickTabHref("ordered", false), onClick: () => selectQuickTab("ordered", false) },
    { key: "prospect", label: "意向未成单", count: counts.prospect, href: quickTabHref("prospect", false), onClick: () => selectQuickTab("prospect", false) },
    {
      key: "due",
      label: dueOnly && dueWindow === "today" ? "今日及逾期" : "7 天内及逾期",
      count: dueOnly && dueWindow === "today" ? total : counts.due,
      href: quickTabHref("", true),
      tone: "warning",
      onClick: () => selectQuickTab("", true),
    },
    ...(counts.unpaid > 0 || riskOnly
      ? [
          {
            key: "unpaid",
            label: counts.shippedUnpaid > 0 ? `有未结尾款（已发未结 ${counts.shippedUnpaid}）` : "有未结尾款",
            count: counts.unpaid,
            href: quickTabHref("", false, "unpaid"),
            tone: (counts.shippedUnpaid > 0 ? "danger" : "warning") as "danger" | "warning",
            onClick: () => selectQuickTab("", false, "unpaid"),
          },
        ]
      : []),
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
                onMouseEnter={() => preloadSwrKey(customersApiKeyFromHref(tab.href))}
                onFocus={() => preloadSwrKey(customersApiKeyFromHref(tab.href))}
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
            onMouseEnter={() => preloadSwrKey(customersApiKeyFromHref(viewHref("list")))}
            onFocus={() => preloadSwrKey(customersApiKeyFromHref(viewHref("list")))}
            onClick={() => switchView("list")}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 font-semibold transition ${
              viewMode === "list"
                ? "bg-[#0f274a] text-white"
                : "text-slate-600 hover:text-slate-950"
            }`}
          >
            <List className="size-3.5" aria-hidden />
            列表
          </button>
          <button
            type="button"
            onMouseEnter={() => preloadSwrKey(customersApiKeyFromHref(viewHref("board")))}
            onFocus={() => preloadSwrKey(customersApiKeyFromHref(viewHref("board")))}
            onClick={() => switchView("board")}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 font-semibold transition ${
              viewMode === "board"
                ? "bg-[#0f274a] text-white"
                : "text-slate-600 hover:text-slate-950"
            }`}
          >
            <Kanban className="size-3.5" aria-hidden />
            商机看板
          </button>
        </div>
      </div>

      <BuyerIntentRadar
        signals={intentRadar}
        onQuickView={(id, name) => setQuickCustomer({ id, name })}
      />

      {dueOnly && viewMode === "list" && (
        <div className="mb-3 flex flex-wrap gap-3 text-sm text-slate-600">
          <span>当前匹配 {total} 位</span>
          <button
            type="button"
            onClick={() => {
              const nextWindow: "1" | "today" = dueWindow === "today" ? "1" : "today";
              setDueWindow(nextWindow);
              navigate(filterUrl(currentFilterState({ dueWindow: nextWindow })), 1);
            }}
            className="cursor-pointer text-blue-700 hover:underline"
          >
            {dueWindow === "today" ? "同时查看未来 7 天" : "只看今日及逾期"}
          </button>
        </div>
      )}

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
              {viewMode === "list" ? (
                <>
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
                </>
              ) : null}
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
                <button
                  type="button"
                  onClick={() => setShowMoreFilters((v) => !v)}
                  className={`inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition ${
                    showMoreFilters || secondaryFilterCount > 0
                      ? "border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <SlidersHorizontal className="size-3.5" aria-hidden />
                  <span>更多筛选</span>
                  {secondaryFilterCount > 0 ? (
                    <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] leading-none text-white tabular-nums">
                      {secondaryFilterCount}
                    </span>
                  ) : null}
                </button>
                {hasFilters ? (
                  <Button type="button" variant="secondary" onClick={resetFilters}>
                    清空
                  </Button>
                ) : null}
              </div>

              {showMoreFilters ? (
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
              ) : null}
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
                            {!isProspect || customer.follow_priority === "不再跟进" ? (
                              <PriorityBadge value={customer.follow_priority} />
                            ) : customer.last_follow_date ? (
                              <span className="text-xs text-slate-600 tabular-nums">
                                跟进 {formatDate(customer.last_follow_date)}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">待首次跟进</span>
                            )}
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
                    type="button"
                    variant="secondary"
                    onClick={() => navigate(filterUrl(currentFilterState(), page - 1), page - 1)}
                  >
                    上一页
                  </Button>
                )}
                {page * pageSize < total && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => navigate(filterUrl(currentFilterState(), page + 1), page + 1)}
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
  const quickIntent = useQuickIntent();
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
        {...quickIntent("/api/customers/" + encodeURIComponent(customer.id) + "/quick")}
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
