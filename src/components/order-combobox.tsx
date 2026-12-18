"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Search, X } from "lucide-react";

export type OrderOption = {
  id: string;
  order_no: string;
  customer_name: string;
  is_refund_or_cancelled?: boolean;
};

export function OrderCombobox({
  orders,
  value,
  onChange,
  disabled = false,
}: {
  orders: OrderOption[];
  value: string;
  onChange: (nextId: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const anchorRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null);

  const selected = useMemo(
    () => orders.find((o) => o.id === value) ?? null,
    [orders, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const available = orders.filter(order => !order.is_refund_or_cancelled);
    if (!q) return available.slice(0, 60);
    return available
      .filter(
        (o) =>
          o.order_no.toLowerCase().includes(q) ||
          o.customer_name.toLowerCase().includes(q),
      )
      .slice(0, 60);
  }, [orders, query]);

  useEffect(() => {
    if (!open) return;
    function updateRect() {
      const el = anchorRef.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      setRect({
        top: box.bottom + 6,
        left: box.left,
        width: Math.max(box.width, 280),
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
          aria-label="关联订单（可选）"
          onClick={() => {
            if (!disabled) {
              setQuery("");
              setOpen((prev) => !prev);
            }
          }}
          className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left disabled:cursor-not-allowed"
        >
          {selected ? (
            <span className="truncate text-slate-950">
              <strong className="font-mono font-semibold">{selected.order_no}</strong>
              <span className="mx-1 text-slate-400">·</span>
              <span className="text-slate-600">{selected.customer_name}</span>
            </span>
          ) : (
            <span className="truncate text-slate-400">不关联订单（点击搜索绑定）</span>
          )}
          <ChevronDown className={`size-4 shrink-0 text-slate-400 transition ${open ? "rotate-180" : ""}`} />
        </button>
        {selected && !disabled ? (
          <button
            type="button"
            title="取消关联订单"
            aria-label="取消关联订单"
            onClick={(event) => {
              event.stopPropagation();
              onChange("");
            }}
            className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>

      {open && rect && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={dropdownRef}
              style={{ position: "fixed", top: rect.top, left: rect.left, width: rect.width }}
              className="z-[140] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/18"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
                <Search className="size-3.5 shrink-0 text-slate-400" />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索订单编号或客户名…"
                  className="w-full bg-transparent text-xs text-slate-900 outline-none placeholder:text-slate-400"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>
              <div className="max-h-64 overflow-y-auto p-1">
                <button
                  type="button"
                  onClick={() => {
                    onChange("");
                    setOpen(false);
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition ${
                    !value ? "bg-blue-50 font-semibold text-blue-700" : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <span>不关联订单（独立单据）</span>
                </button>
                {filtered.length ? (
                  filtered.map((o) => {
                    const isSelected = o.id === value;
                    return (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => {
                          onChange(o.id);
                          setOpen(false);
                        }}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                          isSelected ? "bg-blue-50 font-semibold text-blue-800" : "text-slate-800 hover:bg-slate-50"
                        }`}
                      >
                        <span className="font-mono font-semibold">{o.order_no}</span>
                        <span className="truncate text-slate-500">{o.customer_name}</span>
                      </button>
                    );
                  })
                ) : (
                  <div className="px-3 py-4 text-center text-xs text-slate-400">未找到匹配的订单</div>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
