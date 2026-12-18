"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, type ReactNode } from "react";
import { orderListReturn } from "@/lib/order-navigation";

// Navigation state lives only in this tab. Never persist searches or customer data on disk.
type List = "/dashboard" | "/orders" | "/customers" | "/trade-documents";
type Position = { href: string; id: string; top: number; scroll: number; left: number; version?: string };
const positions = new Map<List, Position>();

function currentList(list: List) {
  const url = new URL(window.location.href);
  if (list === "/dashboard" || list === "/orders") return orderListReturn(list + url.search) ?? list;
  url.searchParams.delete("refreshed");
  url.searchParams.delete("error");
  return list + url.search;
}

function findRow(id: string) {
  return Array.from(document.querySelectorAll<HTMLTableRowElement>("main tr[data-row-id], main tr[data-order-id]"))
    .find(row => (row.dataset.rowId ?? row.dataset.orderId) === id && row.getClientRects().length);
}

export function detailReturnHref(list: "/customers" | "/trade-documents") {
  const saved = positions.get(list);
  const id = window.location.pathname.split("/")[2];
  return saved && id === saved.id ? saved.href : list;
}

export function CustomerReturnLink({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    <Link className="ui-button inline-flex h-10 items-center rounded-lg px-4 text-sm font-semibold text-slate-600 transition hover:bg-slate-100"
      href="/customers" onNavigate={event => {
        event.preventDefault();
        router.push(detailReturnHref("/customers"));
      }}>
      {children}
    </Link>
  );
}

export function clearListPositions() {
  positions.clear();
}

export function flashRow(row: HTMLTableRowElement, saved: boolean) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const color = saved ? "#dcfce7" : "#e2edff";
  for (const cell of row.cells) {
    cell.animate?.([{ backgroundColor: color }, { backgroundColor: color, offset: .45 }, {}],
      { duration: 1200, easing: reduced ? "steps(1, end)" : "ease-out" });
  }
}

export function ListPosition({ list }: { list: List }) {
  useLayoutEffect(() => {
    const saved = positions.get(list);
    let frame: number | undefined;
    if (saved && currentList(list) === saved.href) {
      // Allow Next's own focus/scroll handling to finish after the actual rows mount.
      frame = requestAnimationFrame(() => {
        positions.delete(list);
        const row = findRow(saved.id);
        const top = row ? window.scrollY + row.getBoundingClientRect().top - saved.top : saved.scroll;
        window.scrollTo({ top, behavior: "instant" });
        if (!row) return;
        const table = row.closest(".ui-table");
        if (table) table.scrollLeft = saved.left;
        if (row.getBoundingClientRect().top > innerHeight - 32) row.scrollIntoView({ block: "center" });
        flashRow(row, Boolean(saved.version && saved.version !== row.dataset.version));
      });
    }
    function capture(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (!link || link.target === "_blank" || link.origin !== location.origin) return;
      const section = list === "/dashboard" ? "/orders" : list;
      if (!link.pathname.startsWith(section + "/")) return;
      const id = link.pathname.split("/")[2];
      const row = findRow(id);
      if (!row) return;
      positions.set(list, {
        href: currentList(list), id, top: row.getBoundingClientRect().top,
        scroll: window.scrollY, left: row.closest(".ui-table")?.scrollLeft ?? 0, version: row.dataset.version,
      });
    }
    document.addEventListener("click", capture, true);
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      document.removeEventListener("click", capture, true);
    };
  }, [list]);
  return null;
}
