"use client";

import { useEffect, useState, type ReactNode } from "react";

export type OrderCenterTabKey = "shipments" | "payments" | "costs" | "docs" | "edit";

export type OrderCenterTabItem = {
  key: OrderCenterTabKey;
  label: string;
  badge?: string | number | null;
  tone?: "neutral" | "warning" | "danger" | "success" | "info";
};

const VALID_TABS = new Set<OrderCenterTabKey>(["shipments", "payments", "costs", "docs", "edit"]);

export function OrderDetailTabs({
  initialTab,
  tabs,
  panels,
}: {
  initialTab: OrderCenterTabKey;
  tabs: OrderCenterTabItem[];
  panels: Record<OrderCenterTabKey, ReactNode>;
}) {
  const [active, setActive] = useState<OrderCenterTabKey>(initialTab);

  useEffect(() => {
    const syncFromLocation = () => {
      const hash = window.location.hash.replace(/^#/, "");
      if (hash === "shipments") {
        setActive("shipments");
        return;
      }
      if (hash === "costs") {
        setActive("costs");
        return;
      }
      const tabParam = new URLSearchParams(window.location.search).get("tab") as OrderCenterTabKey | null;
      if (tabParam && VALID_TABS.has(tabParam)) {
        setActive(tabParam);
      }
    };
    syncFromLocation();
    window.addEventListener("hashchange", syncFromLocation);
    window.addEventListener("popstate", syncFromLocation);
    return () => {
      window.removeEventListener("hashchange", syncFromLocation);
      window.removeEventListener("popstate", syncFromLocation);
    };
  }, []);

  function selectTab(key: OrderCenterTabKey) {
    setActive(key);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", key);
      url.hash = "";
      window.history.replaceState(null, "", url.pathname + url.search);
    }
  }

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="订单运营中心标签"
        className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white/95 p-1.5 shadow-sm shadow-slate-200/50"
      >
        {tabs.map((tab) => {
          const isActive = active === tab.key;
          const badgeTone =
            tab.tone === "danger"
              ? isActive
                ? "bg-rose-400/30 text-white"
                : "bg-rose-100 text-rose-700"
              : tab.tone === "warning"
                ? isActive
                  ? "bg-amber-400/30 text-white"
                  : "bg-amber-100 text-amber-800"
                : tab.tone === "success"
                  ? isActive
                    ? "bg-emerald-400/30 text-white"
                    : "bg-emerald-100 text-emerald-800"
                  : isActive
                    ? "bg-white/20 text-white"
                    : "bg-slate-100 text-slate-600";
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => selectTab(tab.key)}
              className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition ${
                isActive
                  ? "bg-[#0f274a] text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge !== null && tab.badge !== "" ? (
                <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${badgeTone}`}>
                  {tab.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div>{panels[active]}</div>
    </div>
  );
}
