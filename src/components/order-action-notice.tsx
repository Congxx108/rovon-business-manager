"use client";

import { CircleCheck } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect } from "react";

// Keep only row geometry in memory across the server action redirect.
let submitted: { id: string; path: string; at: number; scroll: number; tops: Map<string, number> } | undefined;

function orderRows() {
  return Array.from(document.querySelectorAll<HTMLTableRowElement>("main tr[data-order-id]"));
}

export function rememberOrderRows(id: string) {
  submitted = undefined;
  const rows = orderRows();
  if (!rows.some(row => row.dataset.orderId === id)) return;
  submitted = {
    id, path: location.pathname, at: performance.now(), scroll: window.scrollY,
    tops: new Map(rows.map(row => [row.dataset.orderId!, row.offsetTop])),
  };
}

function animateSavedRows() {
  const before = submitted;
  submitted = undefined;
  if (!before || location.pathname !== before.path || performance.now() - before.at > 30000) return;
  if (before.scroll) window.scrollTo({ top: before.scroll, behavior: "instant" });
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const rows = orderRows();
  const updated = rows.find(row => row.dataset.orderId === before.id);
  if (updated) {
    for (const cell of updated.cells) {
      cell.animate?.([{ backgroundColor: "#dcfce7" }, {}], { duration: 380 });
    }
    return;
  }
  // Only rows that actually moved up close the gap. Never replay the removed order.
  const moves = rows.map(row => ({ row, top: before.tops.get(row.dataset.orderId!), now: row.offsetTop }));
  for (const { row, top, now } of moves) {
    if (top === undefined || top <= now || top - now > 400) continue;
    row.animate?.([{ translate: "0 " + (top - now) + "px" }, { translate: "0 0" }],
      { duration: 300, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
}

export function OrderActionNotice() {
  const params = useSearchParams();
  const completed = params.get("completed");
  const message = completed === "shipping" ? "已标记发货" : completed === "payment" ? "收款记录已保存" : null;
  useLayoutEffect(() => {
    if (message) animateSavedRows();
  }, [message]);
  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => {
      const url = new URL(window.location.href);
      if (url.searchParams.get("completed") !== completed) return;
      url.searchParams.delete("completed");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }, 4500);
    return () => window.clearTimeout(timeout);
  }, [completed, message]);

  if (!message) return null;
  return (
    <div role="status" className="action-notice pointer-events-none fixed flex items-center gap-2 inset-x-0 bottom-6 z-50 mx-auto w-fit rounded-xl bg-emerald-800 px-5 py-3 text-sm font-medium text-white shadow-lg">
      <CircleCheck size={18} aria-hidden />
      {message}，已刷新当前列表
    </div>
  );
}
