"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PackageCheck } from "lucide-react";
import useSWR from "swr";
import { FilterForm } from "@/components/list-feedback";
import { SampleCreateTrigger } from "@/components/sample-create-trigger";
import { StatusTabs } from "@/components/status-tabs";
import {
  Badge,
  Button,
  FilterBar,
  inputClassName,
  labelClassName,
  tableHeadClassName,
  tableRowClassName,
} from "@/components/ui";
import { factoryImageSrc } from "@/lib/catalog/catalogAssetUrl";
import { formatRmb } from "@/lib/format";
import type { Sample } from "@/lib/samples";

const SAMPLE_TABS = ["全部", "进行中", "待寄出", "寄出待反馈", "需修改", "待收样费", "可抵扣余额"] as const;
type SampleTab = (typeof SAMPLE_TABS)[number];

const PAGE_SIZE = 25;

const TAB_TONES: Record<SampleTab, "neutral" | "warning" | "danger" | "success"> = {
  全部: "neutral",
  进行中: "neutral",
  待寄出: "warning",
  寄出待反馈: "warning",
  需修改: "danger",
  待收样费: "warning",
  可抵扣余额: "success",
};

export type SampleListDataset = {
  rows: Sample[];
  total: number;
  truncated: boolean;
  today: string;
};

type SampleServerFallback = {
  rows: Sample[];
  total: number;
  tabCounts: Record<SampleTab, number> | null;
};

function normalizeTab(raw: string | null | undefined): SampleTab {
  return SAMPLE_TABS.includes(raw as SampleTab) ? (raw as SampleTab) : "全部";
}

function sampleStatusTone(status: string): "neutral" | "success" | "warning" | "danger" | "info" {
  switch (status) {
    case "确认满意":
      return "success";
    case "需修改":
      return "danger";
    case "已寄出":
    case "客户已收":
      return "info";
    case "准备中":
      return "warning";
    default:
      return "neutral";
  }
}

function feeStatusTone(status: string): "neutral" | "success" | "warning" | "danger" | "info" {
  switch (status) {
    case "已收样费":
    case "已抵扣":
      return "success";
    case "待收样费":
      return "warning";
    case "已退还":
      return "info";
    default:
      return "neutral";
  }
}

function sampleListHref(tab: SampleTab, q?: string, page?: number) {
  const params = new URLSearchParams();
  if (tab !== "全部") params.set("tab", tab);
  if (q?.trim()) params.set("q", q.trim());
  if (page && page > 0) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/samples?${qs}` : "/samples";
}

function matchesSampleTab(row: Sample, tab: SampleTab): boolean {
  const latest = Array.isArray(row.revisions) ? row.revisions[0] : null;
  switch (tab) {
    case "进行中":
      return ["准备中", "已寄出", "客户已收", "需修改"].includes(row.status);
    case "待寄出":
      return row.status === "准备中" && Boolean(latest?.completed_date);
    case "寄出待反馈":
      return (row.status === "已寄出" || row.status === "客户已收") && !latest?.customer_feedback;
    case "需修改":
      return row.status === "需修改";
    case "待收样费":
      return row.fee_status === "待收样费";
    case "可抵扣余额":
      return Number(row.available ?? 0) > 0;
    default:
      return true;
  }
}

export function SamplesWorkspace({
  initialData,
  initialTab,
  initialQuery,
  initialPage,
  serverFallback,
}: {
  initialData: SampleListDataset;
  initialTab: SampleTab;
  initialQuery: string;
  initialPage: number;
  serverFallback?: SampleServerFallback;
}) {
  const isServerMode = Boolean(serverFallback);
  const { data } = useSWR<SampleListDataset>(isServerMode ? null : "/api/samples?mode=list", {
    fallbackData: initialData,
    revalidateOnMount: true,
  });

  const dataset = data ?? initialData;
  const [tab, setTab] = useState<SampleTab>(initialTab);
  const [query, setQuery] = useState<string>(initialQuery);
  const [page, setPage] = useState<number>(initialPage);

  useEffect(() => {
    if (isServerMode) return;
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      setTab(normalizeTab(params.get("tab")));
      setQuery((params.get("q") ?? "").trim());
      setPage(Math.max(0, Math.trunc(Number(params.get("page")) || 0)));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [isServerMode]);

  function syncUrl(nextTab: SampleTab, nextQuery: string, nextPage: number) {
    if (typeof window === "undefined") return;
    const href = sampleListHref(nextTab, nextQuery, nextPage);
    if (window.location.pathname + window.location.search !== href) {
      window.history.replaceState(null, "", href);
    }
  }

  function applyState(nextTab: SampleTab, nextQuery: string, nextPage = 0) {
    setTab(nextTab);
    setQuery(nextQuery);
    setPage(nextPage);
    syncUrl(nextTab, nextQuery, nextPage);
  }

  const tabCounts = useMemo(() => {
    const counts: Record<SampleTab, number> = {
      全部: 0,
      进行中: 0,
      待寄出: 0,
      寄出待反馈: 0,
      需修改: 0,
      待收样费: 0,
      可抵扣余额: 0,
    };
    for (const row of dataset.rows) {
      const latest = Array.isArray(row.revisions) ? row.revisions[0] : null;
      counts.全部 += 1;
      if (["准备中", "已寄出", "客户已收", "需修改"].includes(row.status)) counts.进行中 += 1;
      if (row.status === "准备中" && latest?.completed_date) counts.待寄出 += 1;
      if ((row.status === "已寄出" || row.status === "客户已收") && !latest?.customer_feedback) {
        counts.寄出待反馈 += 1;
      }
      if (row.status === "需修改") counts.需修改 += 1;
      if (row.fee_status === "待收样费") counts.待收样费 += 1;
      if (Number(row.available ?? 0) > 0) counts.可抵扣余额 += 1;
    }
    return counts;
  }, [dataset.rows]);

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return dataset.rows.filter((row) => {
      if (!matchesSampleTab(row, tab)) return false;
      if (!needle) return true;
      return (
        (row.sample_no ?? "").toLowerCase().includes(needle) ||
        (row.customer_name ?? "").toLowerCase().includes(needle) ||
        (row.country ?? "").toLowerCase().includes(needle) ||
        (row.sku_summary ?? "").toLowerCase().includes(needle) ||
        (row.owner_email ?? "").toLowerCase().includes(needle)
      );
    });
  }, [dataset.rows, tab, query]);

  const activeTab = isServerMode ? initialTab : tab;
  const activeQuery = isServerMode ? initialQuery : query;
  const trimmedQuery = activeQuery.trim();
  const totalCount = serverFallback ? serverFallback.total : filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const safePage = isServerMode ? initialPage : Math.min(page, totalPages - 1);
  const pageRows = useMemo(
    () =>
      serverFallback
        ? serverFallback.rows
        : filteredRows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE),
    [serverFallback, filteredRows, safePage],
  );
  const resolvedTabCounts = serverFallback ? serverFallback.tabCounts : tabCounts;

  const today = dataset.today;
  const hasFilter = Boolean(trimmedQuery || activeTab !== "全部");

  return (
    <>
      <StatusTabs
        label="样品状态视图"
        activeKey={activeTab}
        onSelect={isServerMode ? undefined : (nextKey) => applyState(normalizeTab(nextKey), query, 0)}
        items={SAMPLE_TABS.map((t) => ({
          key: t,
          label: t,
          href: sampleListHref(t, trimmedQuery),
          count: resolvedTabCounts?.[t],
          tone: TAB_TONES[t],
        }))}
      />

      <FilterBar className="list-filter-panel !mb-0">
        {isServerMode ? (
          <FilterForm
            key={`${activeTab}:${trimmedQuery}`}
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            action="/samples"
          >
            {activeTab !== "全部" ? <input type="hidden" name="tab" value={activeTab} /> : null}
            <label className={`${labelClassName} min-w-0 flex-1`}>
              <span className="block text-xs font-medium text-slate-600">搜索样品</span>
              <input
                name="q"
                defaultValue={trimmedQuery}
                placeholder="搜索样品编号、客户名称、国家、款号或跟单邮箱"
                className={`${inputClassName} block`}
              />
            </label>
            <div className="flex shrink-0 items-center gap-2">
              <Button type="submit">筛选</Button>
              {trimmedQuery ? (
                <Button href={sampleListHref(activeTab)} variant="secondary">
                  清除搜索
                </Button>
              ) : activeTab !== "全部" ? (
                <Button href="/samples" variant="secondary">
                  查看全部
                </Button>
              ) : null}
            </div>
          </FilterForm>
        ) : (
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              applyState(tab, query, 0);
            }}
          >
            <label className={`${labelClassName} min-w-0 flex-1`}>
              <span className="block text-xs font-medium text-slate-600">搜索样品</span>
              <input
                name="q"
                value={query}
                onChange={(event) => applyState(tab, event.target.value, 0)}
                placeholder="搜索样品编号、客户名称、国家、款号或跟单邮箱"
                className={`${inputClassName} block`}
              />
            </label>
            <div className="flex shrink-0 items-center gap-2">
              <Button type="submit">筛选</Button>
              {trimmedQuery ? (
                <Button type="button" variant="secondary" onClick={() => applyState(tab, "", 0)}>
                  清除搜索
                </Button>
              ) : tab !== "全部" ? (
                <Button type="button" variant="secondary" onClick={() => applyState("全部", "", 0)}>
                  查看全部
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
                <th className="px-4 py-3">样品编号 / 客户</th>
                <th className="px-4 py-3">款式与版本</th>
                <th className="px-4 py-3">状态</th>
                <th className="px-4 py-3">承诺寄样</th>
                <th className="px-4 py-3">样费与可抵扣</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((s) => {
                const overdueShip =
                  Boolean(s.promised_ship_date) && s.status === "准备中" && s.promised_ship_date < today;
                return (
                  <tr key={s.id} className={tableRowClassName}>
                    <td className="px-4 py-3">
                      <Link
                        prefetch={false}
                        className="font-semibold text-blue-700 hover:underline"
                        href={"/samples?id=" + s.id}
                      >
                        {s.sample_no || "历史样品"}
                      </Link>
                      <div className="mt-0.5 text-xs text-slate-500">
                        <Link
                          prefetch={false}
                          className="hover:text-slate-900 hover:underline"
                          href={`/customers/${s.customer_id}?tab=samples`}
                        >
                          {s.customer_name}
                        </Link>
                        {s.country ? ` · ${s.country}` : ""}
                      </div>
                    </td>
                    <td className="max-w-[280px] px-4 py-3">
                      <div className="flex items-center gap-3">
                        {s.catalog_snapshot?.imageUrl ? (
                          <Image
                            unoptimized
                            className="size-10 shrink-0 rounded-lg border border-slate-200 object-cover"
                            alt=""
                            width={40}
                            height={40}
                            src={factoryImageSrc(s.catalog_snapshot.imageUrl, 0, "thumb")}
                          />
                        ) : null}
                        <div className="min-w-0">
                          <div className="break-words font-medium text-slate-900">
                            {s.sku_summary || "未填写款式摘要"}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                              V{s.revisions[0]?.revision_no ?? 1}
                            </span>
                            {s.sample_type ? <span>{s.sample_type}</span> : null}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={sampleStatusTone(s.status)}>{s.status}</Badge>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <span className={overdueShip ? "font-semibold text-rose-700" : "text-slate-700"}>
                        {s.promised_ship_date || "—"}
                      </span>
                      {overdueShip ? <div className="mt-0.5 text-xs text-rose-600">已逾承诺寄样日</div> : null}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <div className="flex items-center gap-2">
                        <Badge tone={feeStatusTone(s.fee_status)}>{s.fee_status}</Badge>
                        <span className="font-medium text-slate-800">{formatRmb(s.sample_fee_rmb)}</span>
                      </div>
                      <div className="mt-1 text-xs text-emerald-700">可抵扣 {formatRmb(s.available)}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        prefetch={false}
                        className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700"
                        href={"/samples?id=" + s.id}
                      >
                        详情 / 编辑
                      </Link>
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
              <PackageCheck className="size-5" aria-hidden />
            </div>
            <div className="text-sm font-medium text-slate-800">
              {hasFilter ? "当前筛选条件下暂无样品记录" : "还没有登记任何样品记录"}
            </div>
            <p className="max-w-md text-xs leading-5 text-slate-500">
              {hasFilter
                ? "试试切换其他状态标签或清空搜索关键词。"
                : "点击右上角「为客户新增样品」，选择客户后即可创建打样版本、记录寄送单号与样费抵扣。"}
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
              {hasFilter ? (
                isServerMode ? (
                  <Button href="/samples" variant="secondary">
                    查看全部样品
                  </Button>
                ) : (
                  <Button type="button" variant="secondary" onClick={() => applyState("全部", "", 0)}>
                    查看全部样品
                  </Button>
                )
              ) : (
                <SampleCreateTrigger variant="secondary" />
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
                  href={sampleListHref(activeTab, trimmedQuery, safePage - 1)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  上一页
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => applyState(tab, query, safePage - 1)}
                  className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  上一页
                </button>
              )
            ) : null}
            {(safePage + 1) * PAGE_SIZE < totalCount ? (
              isServerMode ? (
                <Link
                  href={sampleListHref(activeTab, trimmedQuery, safePage + 1)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  下一页
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => applyState(tab, query, safePage + 1)}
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
