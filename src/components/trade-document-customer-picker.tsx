"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Loader2, Search, UserCheck, X } from "lucide-react";
import type { TradeCustomerOption } from "@/lib/data";

export function TradeCustomerCombobox({
  customers,
  value,
  onSelect,
  onClear,
  disabled = false,
}: {
  customers: TradeCustomerOption[];
  value: string | null;
  onSelect: (customer: TradeCustomerOption) => void;
  onClear: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [remoteResults, setRemoteResults] = useState<TradeCustomerOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedSnapshot, setSelectedSnapshot] = useState<TradeCustomerOption | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null);

  const selected = useMemo(() => {
    if (!value) return null;
    return (
      customers.find((c) => c.id === value) ??
      remoteResults.find((c) => c.id === value) ??
      (selectedSnapshot?.id === value ? selectedSnapshot : null)
    );
  }, [customers, remoteResults, selectedSnapshot, value]);

  // Live server search for queries >= 2 chars (covers >300 customers, secondary contacts, warehouses, tags)
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `/api/customers/search?q=${encodeURIComponent(trimmed)}&limit=30`,
          { signal: controller.signal, cache: "no-store" },
        );
        if (!res.ok) return;
        const json = (await res.json()) as { customers?: TradeCustomerOption[] };
        if (Array.isArray(json.customers)) {
          setRemoteResults(json.customers);
        }
      } catch {
        // Ignore aborted or transient fetch errors; local filter stays available
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
      setSearching(false);
    };
  }, [open, query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers.slice(0, 60);
    const localMatches = customers.filter((c) =>
      [c.name, c.default_buyer_name, c.contact, c.country]
        .filter(Boolean)
        .some((field) => field!.toLowerCase().includes(q)),
    );
    if (q.length < 2 || remoteResults.length === 0) return localMatches.slice(0, 60);
    const merged = new Map<string, TradeCustomerOption>();
    for (const row of remoteResults) merged.set(row.id, row);
    for (const row of localMatches) {
      if (!merged.has(row.id)) merged.set(row.id, row);
    }
    return Array.from(merged.values()).slice(0, 60);
  }, [customers, query, remoteResults]);

  useEffect(() => {
    if (!open) return;
    function updateRect() {
      const el = anchorRef.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      setRect({
        top: box.bottom + 6,
        left: box.left,
        width: Math.max(box.width, 300),
      });
    }
    updateRect();
    const frame = window.requestAnimationFrame(() => {
      updateRect();
      inputRef.current?.focus();
    });
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!anchorRef.current?.contains(target) && !dropdownRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("resize", updateRect);
    window.addEventListener("scroll", updateRect, true);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateRect);
      window.removeEventListener("scroll", updateRect, true);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={anchorRef} className="relative mt-1">
      <div
        className={`flex h-9 w-full items-center gap-1.5 rounded-lg border bg-white px-2.5 text-sm shadow-sm shadow-slate-200/40 transition ${
          disabled
            ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400"
            : open
              ? "border-blue-600 ring-4 ring-blue-600/10"
              : "border-slate-300 hover:border-slate-400"
        }`}
      >
        <button
          type="button"
          disabled={disabled}
          aria-expanded={open}
          aria-label="选择客户带入资料"
          onClick={() => {
            if (!disabled) {
              setQuery("");
              setOpen((prev) => !prev);
            }
          }}
          className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left disabled:cursor-not-allowed"
        >
          {selected ? (
            <span className="flex min-w-0 items-center gap-1.5 truncate text-slate-950">
              <UserCheck className="size-3.5 shrink-0 text-blue-600" />
              <span className="truncate font-medium">{selected.default_buyer_name || selected.name}</span>
              {selected.country ? (
                <span className="shrink-0 text-xs text-slate-400">· {selected.country}</span>
              ) : null}
            </span>
          ) : (
            <span className="truncate text-slate-400">选择老客户一键带入抬头与条款…</span>
          )}
          <ChevronDown className="size-3.5 shrink-0 text-slate-400" />
        </button>
        {selected && !disabled ? (
          <button
            type="button"
            title="清除客户绑定"
            aria-label="清除客户绑定"
            onClick={() => {
              setSelectedSnapshot(null);
              onClear();
              setOpen(false);
            }}
            className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>

      {open && rect && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={dropdownRef}
              style={{ top: rect.top, left: rect.left, width: rect.width }}
              className="fixed z-50 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/15"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
                {searching ? (
                  <Loader2 className="size-3.5 shrink-0 animate-spin text-blue-600" />
                ) : (
                  <Search className="size-3.5 shrink-0 text-slate-400" />
                )}
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索客户名、抬头、主/副号码、货代仓或国家…"
                  className="w-full bg-transparent text-xs text-slate-900 outline-none placeholder:text-slate-400"
                />
              </div>
              <div className="max-h-64 overflow-y-auto p-1">
                {filtered.length ? (
                  filtered.map((c) => {
                    const active = c.id === value;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedSnapshot(c);
                          onSelect(c);
                          setOpen(false);
                        }}
                        className={`flex w-full cursor-pointer flex-col rounded-lg px-2.5 py-2 text-left transition ${
                          active ? "bg-blue-50 text-blue-950" : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-slate-900">
                            {c.default_buyer_name || c.name}
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            {c.default_currency ? (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                                {c.default_currency}
                              </span>
                            ) : null}
                            {c.country ? (
                              <span className="text-[11px] text-slate-400">{c.country}</span>
                            ) : null}
                          </div>
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 truncate text-[11px] text-slate-500">
                          {c.default_buyer_name && c.default_buyer_name !== c.name ? (
                            <span>联系人：{c.name}</span>
                          ) : null}
                          {c.contact ? <span className="truncate">{c.contact}</span> : null}
                          {c.default_buyer_address ? (
                            <span className="truncate text-slate-400">· {c.default_buyer_address}</span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })
                ) : (
                  <p className="px-3 py-5 text-center text-xs text-slate-400">没有匹配的客户</p>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
