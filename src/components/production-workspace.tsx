"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Factory } from "lucide-react";
import useSWR from "swr";
import { FilterForm } from "@/components/list-feedback";
import { StatusTabs } from "@/components/status-tabs";
import {
  Badge,
  Button,
  FilterBar,
  inputClassName,
  tableHeadClassName,
  tableRowClassName,
} from "@/components/ui";
import { stages } from "@/lib/production/model";
import type { BoardLine, ProductionBoardRow, ProductionView } from "@/lib/production-server";

const PAGE_SIZE = 40;
const PRODUCTION_VIEWS: readonly ProductionView[] = ["all", "unscheduled", "active", "blocked", "urgent", "done"];

const QUICK_TABS: Array<{
  key: ProductionView;
  label: string;
  tone: "neutral" | "warning" | "danger" | "success";
}> = [
  { key: "all", label: "全部任务", tone: "neutral" },
  { key: "unscheduled", label: "待排产", tone: "warning" },
  { key: "active", label: "生产中", tone: "neutral" },
  { key: "blocked", label: "阻塞 / 缺料", tone: "danger" },
  { key: "urgent", label: "临期 / 逾期", tone: "danger" },
  { key: "done", label: "已完工", tone: "success" },
];

export type ProductionListDataset = {
  rows: ProductionBoardRow[];
  total: number;
  truncated: boolean;
  today: string;
  soonDate: string;
};

type ProductionServerFallback = {
  rows: ProductionBoardRow[];
  total: number;
  tabCounts: Record<ProductionView, number> | null;
};

type FilterState = {
  view: ProductionView;
  type: string;
  factory: string;
  owner: string;
  stage: string;
  page: number;
};

function normalizeView(raw: string | null | undefined, blocked?: string | null): ProductionView {
  if (raw && (PRODUCTION_VIEWS as readonly string[]).includes(raw)) return raw as ProductionView;
  if (blocked) return "blocked";
  return "all";
}

function stageTone(stage: string): "neutral" | "success" | "warning" | "danger" | "info" {
  switch (stage) {
    case "已完工":
      return "success";
    case "暂停":
      return "danger";
    case "验货/返工":
      return "warning";
    case "生产中":
    case "备料/产前样":
      return "info";
    default:
      return "neutral";
  }
}

function productionHref(state: FilterState) {
  const params = new URLSearchParams();
  if (state.view !== "all") params.set("view", state.view);
  if (state.type) params.set("type", state.type);
  if (state.factory.trim()) params.set("factory", state.factory.trim());
  if (state.owner.trim()) params.set("owner", state.owner.trim());
  if (state.stage) params.set("stage", state.stage);
  if (state.page > 0) params.set("page", String(state.page));
  const qs = params.toString();
  return qs ? `/production?${qs}` : "/production";
}

function matchesProductionView(row: ProductionBoardRow, view: ProductionView, soonDate: string): boolean {
  switch (view) {
    case "unscheduled":
      return row.stage === "待排产";
    case "active":
      return ["备料/产前样", "生产中", "验货/返工"].includes(row.stage);
    case "blocked":
      return Boolean(row.blocked);
    case "urgent":
      return Boolean(row.promised_delivery_date && row.promised_delivery_date <= soonDate && row.stage !== "已完工");
    case "done":
      return row.stage === "已完工";
    default:
      return true;
  }
}

export function ProductionWorkspace({
  initialData,
  initialFilters,
  serverFallback,
}: {
  initialData: ProductionListDataset;
  initialFilters: FilterState;
  serverFallback?: ProductionServerFallback;
}) {
  const isServerMode = Boolean(serverFallback);
  const { data } = useSWR<ProductionListDataset>(isServerMode ? null : "/api/production", {
    fallbackData: initialData,
    revalidateOnMount: true,
  });

  const dataset = data ?? initialData;
  const [filters, setFilters] = useState<FilterState>(initialFilters);

  useEffect(() => {
    if (isServerMode) return;
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      setFilters({
        view: normalizeView(params.get("view"), params.get("blocked")),
        type: params.get("type") ?? "",
        factory: params.get("factory") ?? "",
        owner: params.get("owner") ?? "",
        stage: params.get("stage") ?? "",
        page: Math.max(0, Math.floor(Number(params.get("page")) || 0)),
      });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [isServerMode]);

  function updateFilters(patch: Partial<FilterState>) {
    setFilters((prev) => {
      const next: FilterState = {
        ...prev,
        ...patch,
        page: patch.page !== undefined ? patch.page : 0,
      };
      if (typeof window !== "undefined") {
        const href = productionHref(next);
        if (window.location.pathname + window.location.search !== href) {
          window.history.replaceState(null, "", href);
        }
      }
      return next;
    });
  }

  const tabCounts = useMemo(() => {
    const counts: Record<ProductionView, number> = {
      all: 0,
      unscheduled: 0,
      active: 0,
      blocked: 0,
      urgent: 0,
      done: 0,
    };
    for (const row of dataset.rows) {
      counts.all += 1;
      if (row.stage === "待排产") counts.unscheduled += 1;
      if (["备料/产前样", "生产中", "验货/返工"].includes(row.stage)) counts.active += 1;
      if (row.blocked) counts.blocked += 1;
      if (row.promised_delivery_date && row.promised_delivery_date <= dataset.soonDate && row.stage !== "已完工") {
        counts.urgent += 1;
      }
      if (row.stage === "已完工") counts.done += 1;
    }
    return counts;
  }, [dataset.rows, dataset.soonDate]);

  const filteredRows = useMemo(() => {
    const factoryNeedle = filters.factory.trim().toLowerCase();
    const ownerNeedle = filters.owner.trim().toLowerCase();
    return dataset.rows.filter((row) => {
      if (!matchesProductionView(row, filters.view, dataset.soonDate)) return false;
      if (filters.type && row.factory_type !== filters.type) return false;
      if (filters.stage && row.stage !== filters.stage) return false;
      if (factoryNeedle && !(row.factory_name ?? "").toLowerCase().includes(factoryNeedle)) return false;
      if (ownerNeedle && !(row.owner_email ?? "").toLowerCase().includes(ownerNeedle)) return false;
      return true;
    });
  }, [dataset.rows, dataset.soonDate, filters]);

  const activeFilters = isServerMode ? initialFilters : filters;
  const totalCount = serverFallback ? serverFallback.total : filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const safePage = isServerMode ? initialFilters.page : Math.min(filters.page, totalPages - 1);
  const pageRows = useMemo(
    () =>
      serverFallback
        ? serverFallback.rows
        : filteredRows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE),
    [serverFallback, filteredRows, safePage],
  );
  const resolvedTabCounts = serverFallback ? serverFallback.tabCounts : tabCounts;

  const today = dataset.today;
  const hasFilters = Boolean(
    activeFilters.view !== "all" ||
      activeFilters.type ||
      activeFilters.factory.trim() ||
      activeFilters.owner.trim() ||
      activeFilters.stage,
  );

  function resetAll() {
    updateFilters({ view: "all", type: "", factory: "", owner: "", stage: "", page: 0 });
  }

  return (
    <>
      <StatusTabs
        label="生产状态视图"
        activeKey={activeFilters.view}
        onSelect={isServerMode ? undefined : (key) => updateFilters({ view: normalizeView(key), page: 0 })}
        items={QUICK_TABS.map((tab) => ({
          key: tab.key,
          label: tab.label,
          href: productionHref({ ...activeFilters, view: tab.key, page: 0 }),
          count: resolvedTabCounts?.[tab.key],
          tone: tab.tone,
        }))}
      />

      <FilterBar className="list-filter-panel !mb-0">
        {isServerMode ? (
          <FilterForm
            key={`${activeFilters.view}:${activeFilters.type}:${activeFilters.factory}:${activeFilters.owner}:${activeFilters.stage}`}
            className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto]"
            action="/production"
          >
            {activeFilters.view !== "all" ? <input type="hidden" name="view" value={activeFilters.view} /> : null}
            <label className="flex flex-col text-sm font-medium text-slate-700">
              <span className="text-xs font-medium text-slate-600">生产单位</span>
              <select name="type" className={inputClassName} defaultValue={activeFilters.type}>
                <option value="">全部生产单位</option>
                <option value="in_house">自有工厂</option>
                <option value="outsourced">外协加工</option>
              </select>
            </label>
            <label className="flex flex-col text-sm font-medium text-slate-700">
              <span className="text-xs font-medium text-slate-600">工厂名称</span>
              <input
                className={inputClassName}
                name="factory"
                placeholder="输入工厂名称"
                defaultValue={activeFilters.factory}
              />
            </label>
            <label className="flex flex-col text-sm font-medium text-slate-700">
              <span className="text-xs font-medium text-slate-600">跟单负责人</span>
              <input
                className={inputClassName}
                name="owner"
                placeholder="输入跟单邮箱"
                defaultValue={activeFilters.owner}
              />
            </label>
            <label className="flex flex-col text-sm font-medium text-slate-700">
              <span className="text-xs font-medium text-slate-600">生产阶段</span>
              <select name="stage" className={inputClassName} defaultValue={activeFilters.stage}>
                <option value="">全部阶段</option>
                {stages.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-1">
              <Button type="submit">筛选</Button>
              {hasFilters ? (
                <Button href="/production" variant="secondary">
                  重置
                </Button>
              ) : null}
            </div>
          </FilterForm>
        ) : (
          <form
            className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              updateFilters({ page: 0 });
            }}
          >
            <label className="flex flex-col text-sm font-medium text-slate-700">
              <span className="text-xs font-medium text-slate-600">生产单位</span>
              <select
                name="type"
                className={inputClassName}
                value={filters.type}
                onChange={(event) => updateFilters({ type: event.target.value })}
              >
                <option value="">全部生产单位</option>
                <option value="in_house">自有工厂</option>
                <option value="outsourced">外协加工</option>
              </select>
            </label>
            <label className="flex flex-col text-sm font-medium text-slate-700">
              <span className="text-xs font-medium text-slate-600">工厂名称</span>
              <input
                className={inputClassName}
                name="factory"
                placeholder="输入工厂名称"
                value={filters.factory}
                onChange={(event) => updateFilters({ factory: event.target.value })}
              />
            </label>
            <label className="flex flex-col text-sm font-medium text-slate-700">
              <span className="text-xs font-medium text-slate-600">跟单负责人</span>
              <input
                className={inputClassName}
                name="owner"
                placeholder="输入跟单邮箱"
                value={filters.owner}
                onChange={(event) => updateFilters({ owner: event.target.value })}
              />
            </label>
            <label className="flex flex-col text-sm font-medium text-slate-700">
              <span className="text-xs font-medium text-slate-600">生产阶段</span>
              <select
                name="stage"
                className={inputClassName}
                value={filters.stage}
                onChange={(event) => updateFilters({ stage: event.target.value })}
              >
                <option value="">全部阶段</option>
                {stages.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-1">
              <Button type="submit">筛选</Button>
              {hasFilters ? (
                <Button type="button" variant="secondary" onClick={resetAll}>
                  重置
                </Button>
              ) : null}
            </div>
          </form>
        )}
      </FilterBar>

      <div className="ui-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="ui-table w-full min-w-[780px] text-left text-sm">
            <thead className={tableHeadClassName}>
              <tr>
                <th className="px-4 py-3">任务 / 订单</th>
                <th className="px-4 py-3">生产单位 / 跟单</th>
                <th className="px-4 py-3">款号与进度（分配 / 合格 / 返工）</th>
                <th className="px-4 py-3">阶段 / 阻塞</th>
                <th className="px-4 py-3">计划完工 / 客户交期</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((t) => {
                const url = "/production?order=" + t.order_id + "&task=" + (t.task_id || "new");
                const days = t.promised_delivery_date
                  ? (Date.parse(t.promised_delivery_date) - Date.parse(today)) / 86400000
                  : Infinity;
                const missingMaterials = Object.entries(t.material_checks ?? {});
                const unitTypeLabel =
                  t.factory_type === "in_house" ? "自有" : t.factory_type === "outsourced" ? "外协" : null;

                return (
                  <tr key={t.task_id || `${t.order_id}-unscheduled`} className={tableRowClassName}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">
                        {t.task_no || <span className="font-medium text-amber-700">待排产 / 拆单</span>}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        <Link
                          prefetch={false}
                          className="text-xs font-medium text-blue-700 hover:underline"
                          href={"/orders/" + t.order_id + "/edit"}
                        >
                          {t.order_no}
                        </Link>
                        {t.payment_status ? (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              t.payment_status === "已付全款"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-amber-50 text-amber-800"
                            }`}
                          >
                            {t.payment_status === "已付全款" ? "已结清" : "待收尾款"}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className={t.factory_name ? "font-medium text-slate-900" : "text-slate-400"}>
                          {t.factory_name || "待安排工厂"}
                        </span>
                        {unitTypeLabel ? (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                            {unitTypeLabel}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">{t.owner_email || "—"}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="space-y-1">
                        {(t.lines as BoardLine[] | null)?.length ? (
                          (t.lines as BoardLine[]).map((l, i) => (
                            <div key={i} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                              <span className="font-semibold text-slate-900">{l.code}</span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-700">
                                {l.allocated} / {l.passed} / {l.repair}
                              </span>
                              {l.colors ? <span className="text-slate-500">{l.colors}</span> : null}
                            </div>
                          ))
                        ) : (
                          <span className="text-xs text-slate-400">尚未分配款式数量</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={stageTone(t.stage)}>{t.stage}</Badge>
                      {t.blocker_note || missingMaterials.length > 0 ? (
                        <div className="mt-1.5 space-y-1 text-xs">
                          {t.blocker_note ? (
                            <div className="rounded-md bg-rose-50 px-2 py-0.5 text-rose-700">{t.blocker_note}</div>
                          ) : null}
                          {missingMaterials.map(([m, d]) => (
                            <div key={m} className="rounded-md bg-amber-50 px-2 py-0.5 text-amber-800">
                              缺{m}
                              {d ? ` · ${String(d)}` : ""}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <div className="text-xs text-slate-500">
                        计划 <span className="font-medium text-slate-800">{t.planned_finish_date || "—"}</span>
                      </div>
                      <div
                        className={`mt-1 text-xs font-medium ${
                          days < 0 ? "text-rose-700" : days <= 3 ? "text-amber-700" : "text-slate-600"
                        }`}
                      >
                        交期 {t.promised_delivery_date || "未约定"}
                        {days < 0 ? "（已逾期）" : days <= 3 && t.promised_delivery_date ? "（临期）" : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <Link
                          prefetch={false}
                          className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700"
                          href={url}
                        >
                          {t.task_id ? "更新进度" : "安排生产"}
                        </Link>
                        <Link
                          prefetch={false}
                          className="inline-flex h-8 items-center rounded-lg px-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                          href={url + "#photos"}
                        >
                          验货实拍
                        </Link>
                        {t.stage === "已完工" || t.partial_ready ? (
                          <Link
                            prefetch={false}
                            className="inline-flex h-8 items-center rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                            href={`/orders/${t.order_id}/edit?tab=shipments`}
                          >
                            去分批出货 →
                          </Link>
                        ) : null}
                        {t.task_id ? (
                          <Link
                            prefetch={false}
                            className="inline-flex h-8 items-center rounded-lg px-2 text-xs font-medium text-blue-700 transition hover:bg-blue-50"
                            href={url + "#sheet"}
                          >
                            生产单 PDF{t.current_sheet_version ? ` V${t.current_sheet_version}` : ""}
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {pageRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center">
            <div className="flex size-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
              <Factory className="size-5" aria-hidden />
            </div>
            <div className="text-sm font-medium text-slate-800">
              {hasFilters ? "当前筛选条件下暂无生产任务" : "暂无待跟进的生产任务"}
            </div>
            <p className="max-w-md text-xs leading-5 text-slate-500">
              {hasFilters
                ? "试试切换其他状态标签或重置筛选条件。"
                : "在订单的「交期与定制」中选择「生产跟单」并保存后，订单会自动进入此处进行排产与进度跟进。"}
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
              {hasFilters ? (
                isServerMode ? (
                  <Button href="/production" variant="secondary">
                    查看全部任务
                  </Button>
                ) : (
                  <Button type="button" variant="secondary" onClick={resetAll}>
                    查看全部任务
                  </Button>
                )
              ) : (
                <Button href="/orders" variant="secondary">
                  前往订单管理
                </Button>
              )}
            </div>
          </div>
        ) : null}

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-xs text-slate-500">
          <span className="tabular-nums">
            共 <strong className="font-semibold text-slate-700">{totalCount}</strong> 条记录
            {totalCount > PAGE_SIZE ? ` · 第 ${safePage + 1} / ${totalPages} 页` : ""}
          </span>
          <div className="flex items-center gap-2">
            {safePage > 0 ? (
              isServerMode ? (
                <Link
                  href={productionHref({ ...activeFilters, page: safePage - 1 })}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  上一页
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => updateFilters({ page: safePage - 1 })}
                  className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  上一页
                </button>
              )
            ) : null}
            {(safePage + 1) * PAGE_SIZE < totalCount ? (
              isServerMode ? (
                <Link
                  href={productionHref({ ...activeFilters, page: safePage + 1 })}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  下一页
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => updateFilters({ page: safePage + 1 })}
                  className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  下一页
                </button>
              )
            ) : null}
          </div>
        </footer>
      </div>
    </>
  );
}
