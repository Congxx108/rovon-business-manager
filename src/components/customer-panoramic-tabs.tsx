"use client";

import { useState, type ReactNode } from "react";
import { Clock, FileSpreadsheet, FolderKanban, PackageCheck, ShoppingBag } from "lucide-react";

export type CustomerPanoramicTabKey = "timeline" | "samples" | "quotes" | "orders" | "assets";

type CustomerPanoramicTabsProps = {
  initialTab?: CustomerPanoramicTabKey;
  counts: {
    timeline: number;
    samples: number;
    quotes: number;
    orders: number;
    assets: number;
  };
  followDueStatus?: "overdue" | "today" | "soon" | "scheduled" | "none";
  hasActiveSamples?: boolean;
  timelinePanel: ReactNode;
  samplesPanel: ReactNode;
  quotesPanel: ReactNode;
  ordersPanel: ReactNode;
  assetsPanel: ReactNode;
};

const TAB_ITEMS: Array<{
  key: CustomerPanoramicTabKey;
  label: string;
  icon: typeof Clock;
  countKey: keyof CustomerPanoramicTabsProps["counts"];
}> = [
  { key: "timeline", label: "全景活动轴", icon: Clock, countKey: "timeline" },
  { key: "samples", label: "样品与打样", icon: PackageCheck, countKey: "samples" },
  { key: "quotes", label: "历史报价与成交价", icon: FileSpreadsheet, countKey: "quotes" },
  { key: "orders", label: "历史订单", icon: ShoppingBag, countKey: "orders" },
  { key: "assets", label: "单据·询盘·画册·已购", icon: FolderKanban, countKey: "assets" },
];

export function CustomerPanoramicTabs({
  initialTab = "timeline",
  counts,
  followDueStatus,
  hasActiveSamples,
  timelinePanel,
  samplesPanel,
  quotesPanel,
  ordersPanel,
  assetsPanel,
}: CustomerPanoramicTabsProps) {
  const [activeTab, setActiveTab] = useState<CustomerPanoramicTabKey>(initialTab);

  const panels: Record<CustomerPanoramicTabKey, ReactNode> = {
    timeline: timelinePanel,
    samples: samplesPanel,
    quotes: quotesPanel,
    orders: ordersPanel,
    assets: assetsPanel,
  };

  function selectTab(next: CustomerPanoramicTabKey) {
    setActiveTab(next);
    if (typeof window !== "undefined") {
      try {
        const url = new URL(window.location.href);
        if (next === "timeline") url.searchParams.delete("tab");
        else url.searchParams.set("tab", next);
        window.history.replaceState(null, "", url.toString());
      } catch {}
    }
  }

  return (
    <section
      aria-label="客户全景业务详情"
      className="mt-6 overflow-hidden rounded-2xl border border-slate-200/80 bg-white/95 shadow-sm shadow-slate-200/70"
    >
      <div className="border-b border-slate-200/80 bg-slate-50/80 px-3 py-3 sm:px-5">
        <div
          role="tablist"
          aria-label="客户全景标签页"
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
        >
          {TAB_ITEMS.map((item, idx) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            const count = counts[item.countKey];
            const showDueDot =
              item.key === "timeline" &&
              (followDueStatus === "overdue" || followDueStatus === "today");
            const showSampleDot = item.key === "samples" && Boolean(hasActiveSamples);

            return (
              <button
                key={item.key}
                id={`customer-tab-${item.key}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`customer-tabpanel-${item.key}`}
                tabIndex={active ? 0 : -1}
                onClick={() => selectTab(item.key)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowRight") {
                    event.preventDefault();
                    selectTab(TAB_ITEMS[(idx + 1) % TAB_ITEMS.length].key);
                  } else if (event.key === "ArrowLeft") {
                    event.preventDefault();
                    selectTab(TAB_ITEMS[(idx - 1 + TAB_ITEMS.length) % TAB_ITEMS.length].key);
                  }
                }}
                className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold whitespace-nowrap transition duration-150 ${
                  active
                    ? "bg-[#0f274a] text-white shadow-sm shadow-blue-950/15"
                    : "text-slate-600 hover:bg-white hover:text-slate-950"
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? "text-blue-200" : "text-slate-400"}`} />
                <span>{item.label}</span>
                <span
                  className={`inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${
                    active ? "bg-white/18 text-white" : "bg-slate-200/80 text-slate-600"
                  }`}
                >
                  {count}
                </span>
                {showDueDot ? (
                  <span
                    aria-label={followDueStatus === "overdue" ? "已逾期跟进" : "今日到期跟进"}
                    className={`h-2 w-2 rounded-full ${
                      followDueStatus === "overdue" ? "bg-rose-500" : "bg-amber-400"
                    }`}
                  />
                ) : null}
                {showSampleDot ? (
                  <span
                    aria-label="存在进行中的样品/打样"
                    className="h-2 w-2 rounded-full bg-amber-400"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div
        id={`customer-tabpanel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`customer-tab-${activeTab}`}
        className="p-4 sm:p-5"
      >
        {panels[activeTab]}
      </div>
    </section>
  );
}
