"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ListProgress } from "@/components/list-feedback";

export type StatusTabItem = {
  key: string;
  label: string;
  href: string;
  count?: number;
  tone?: "neutral" | "warning" | "danger" | "success";
};

function activeClassForTone(tone: StatusTabItem["tone"]) {
  switch (tone) {
    case "danger":
      return "border-rose-700 bg-rose-700 text-white shadow-sm";
    case "warning":
      return "border-amber-700 bg-amber-700 text-white shadow-sm";
    case "success":
      return "border-emerald-700 bg-emerald-700 text-white shadow-sm";
    default:
      return "border-[#0f274a] bg-[#0f274a] text-white shadow-sm";
  }
}

function countPillClass(tone: StatusTabItem["tone"], isActive: boolean, count?: number) {
  if (isActive) return "bg-white/20 text-white";
  if ((count ?? 0) > 0) {
    if (tone === "danger") return "bg-rose-100 text-rose-700";
    if (tone === "warning") return "bg-amber-100 text-amber-800";
    if (tone === "success") return "bg-emerald-100 text-emerald-700";
  }
  return "bg-slate-100 text-slate-600";
}

export function StatusTabs({
  label,
  activeKey,
  items,
  className = "",
}: {
  label: string;
  activeKey: string;
  items: StatusTabItem[];
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [optimisticKey, setOptimisticKey] = useState<string | null>(null);
  const prefetched = useRef<Set<string>>(new Set());

  const currentKey = pending && optimisticKey !== null ? optimisticKey : activeKey;

  function warm(href: string) {
    if (prefetched.current.has(href)) return;
    prefetched.current.add(href);
    router.prefetch(href);
  }

  return (
    <div
      className={`order-status-links flex flex-wrap items-center gap-2 ${className}`.trim()}
      role="navigation"
      aria-label={label}
      aria-busy={pending}
    >
      <ListProgress pending={pending} />
      {items.map((tab) => {
        const isActive = currentKey === tab.key;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={isActive ? "page" : undefined}
            onMouseEnter={() => warm(tab.href)}
            onFocus={() => warm(tab.href)}
            onClick={(event) => {
              if (
                event.defaultPrevented ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey ||
                event.button !== 0
              ) {
                return;
              }
              event.preventDefault();
              if (tab.key === activeKey && !pending) return;
              setOptimisticKey(tab.key);
              startTransition(() => {
                router.push(tab.href, { scroll: false });
              });
            }}
            className={`inline-flex h-9 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition ${
              isActive
                ? activeClassForTone(tab.tone)
                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
            }`}
          >
            <span>{tab.label}</span>
            {typeof tab.count === "number" ? (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${countPillClass(
                  tab.tone,
                  isActive,
                  tab.count,
                )}`}
              >
                {tab.count}
              </span>
            ) : null}
          </Link>
        );
      })}
    </div>
  );
}
