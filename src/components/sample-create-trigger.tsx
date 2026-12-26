"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Plus, Search, Users, X } from "lucide-react";
import { Button } from "@/components/ui";

type CustomerChoice = {
  id: string;
  name: string;
  country: string | null;
  contact: string | null;
  total_orders: number;
};

export function SampleCreateTrigger({
  variant = "primary",
  label = "为客户新增样品",
}: {
  variant?: "primary" | "secondary";
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [customers, setCustomers] = useState<CustomerChoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ limit: "12" });
        if (query.trim()) params.set("q", query.trim());
        const res = await fetch(`/api/customers/search?${params.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) throw new Error("客户列表加载失败");
        const data = (await res.json()) as { customers?: CustomerChoice[] };
        setCustomers(Array.isArray(data.customers) ? data.customers : []);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setError("客户列表加载失败，请稍后重试");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, query.trim() ? 180 : 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <Plus aria-hidden className="mr-1.5 size-4" />
        {label}
      </Button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              className="workspace-dialog fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[1px]"
              role="dialog"
              aria-modal="true"
              aria-labelledby="sample-create-title"
              onClick={(e) => {
                if (e.target === e.currentTarget) setOpen(false);
              }}
            >
              <div className="ui-panel w-full max-w-lg overflow-hidden bg-white shadow-xl">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                  <div>
                    <h2 id="sample-create-title" className="text-base font-semibold text-slate-950">
                      选择客户新增样品
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      搜索并选择归属客户，直接进入客户样品页登记打样信息
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="关闭"
                    className="flex size-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </div>

                <div className="p-5">
                  <div className="relative">
                    <Search
                      aria-hidden
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      ref={inputRef}
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="输入客户姓名、国家或联系方式..."
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-950 shadow-sm shadow-slate-200/40 outline-none transition placeholder:text-slate-400 hover:border-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10"
                    />
                  </div>

                  <div className="mt-3 max-h-72 overflow-y-auto rounded-xl border border-slate-200/80 divide-y divide-slate-100">
                    {loading ? (
                      <div className="px-4 py-8 text-center text-sm text-slate-500">正在查找客户...</div>
                    ) : error ? (
                      <div className="px-4 py-8 text-center text-sm text-rose-600">{error}</div>
                    ) : customers.length === 0 ? (
                      <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-sm text-slate-500">
                        <Users className="size-5 text-slate-400" aria-hidden />
                        <p>{query.trim() ? "没有找到匹配的客户" : "暂无客户记录"}</p>
                        <Link
                          href="/customers"
                          onClick={() => setOpen(false)}
                          className="text-xs font-medium text-blue-700 hover:underline"
                        >
                          前往客户管理查看或新建 →
                        </Link>
                      </div>
                    ) : (
                      customers.map((c) => (
                        <Link
                          key={c.id}
                          href={`/customers/${c.id}?tab=samples`}
                          onClick={() => setOpen(false)}
                          className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-blue-50/50"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-medium text-slate-900">{c.name}</span>
                              {c.country ? (
                                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                  {c.country}
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 truncate text-xs text-slate-500">
                              {c.contact || "未填写联系方式"}
                              {c.total_orders > 0 ? ` · 历史 ${c.total_orders} 单` : ""}
                            </div>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-blue-700">
                            新增样品
                            <ArrowRight className="size-3.5" aria-hidden />
                          </span>
                        </Link>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-5 py-3 text-xs">
                  <Link
                    href="/customers"
                    onClick={() => setOpen(false)}
                    className="font-medium text-slate-600 transition hover:text-blue-700"
                  >
                    找不到客户？前往客户管理 →
                  </Link>
                  <Button variant="secondary" onClick={() => setOpen(false)}>
                    取消
                  </Button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
