"use client";

import { useQuickIntent } from "@/components/intent";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { invalidateSwrPrefixes } from "@/components/swr-provider";
import { ArrowRight, MessageCircle } from "lucide-react";
import { Badge } from "@/components/ui";
import {
  PIPELINE_BOARD_COLUMNS,
  PROSPECT_PIPELINE_STAGES,
  resolveEffectivePipelineStage,
} from "@/lib/crm";
import { classifyFollowDue, whatsAppHrefFromContact } from "@/lib/followups";
import { formatDate } from "@/lib/format";
import type { Customer } from "@/lib/types";

export function CustomerPipelineBoard({
  prospects,
  orderedCount,
  onQuickView,
  onSelectOrderedTab,
}: {
  prospects: Customer[];
  orderedCount: number;
  onQuickView: (id: string, name: string) => void;
  onSelectOrderedTab: () => void;
}) {
  const quickIntent = useQuickIntent();
  const router = useRouter();
  const [stageOverrides, setStageOverrides] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function moveStage(customerId: string, nextStage: string) {
    setSavingId(customerId);
    setError("");
    setStageOverrides((prev) => ({ ...prev, [customerId]: nextStage }));
    try {
      const res = await fetch(`/api/customers/${encodeURIComponent(customerId)}/crm`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pipeline_stage: nextStage }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "更新商机阶段失败");
      void invalidateSwrPrefixes("/api/customers");
      router.refresh();
    } catch (err) {
      setStageOverrides((prev) => {
        const next = { ...prev };
        delete next[customerId];
        return next;
      });
      setError(err instanceof Error ? err.message : "更新商机阶段失败");
    } finally {
      setSavingId(null);
    }
  }

  const grouped = new Map<string, Customer[]>();
  for (const col of PIPELINE_BOARD_COLUMNS) {
    grouped.set(col.stage, []);
  }
  for (const customer of prospects) {
    const stage = stageOverrides[customer.id] ?? resolveEffectivePipelineStage(customer);
    const bucket = grouped.get(stage) ?? grouped.get("新线索");
    bucket?.push(customer);
  }

  return (
    <section aria-label="商机推进看板" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 text-xs text-slate-600 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-900">意向客户商机漏斗</span>
          <span>共 {prospects.length} 位未成单客户 · 发画册 / 建 PI / 下单时自动向前推进</span>
        </div>
        <button
          type="button"
          onClick={onSelectOrderedTab}
          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
        >
          已成交客户（{orderedCount} 位）
          <ArrowRight className="size-3" />
        </button>
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          {error}
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        {PIPELINE_BOARD_COLUMNS.map((col) => {
          const items = grouped.get(col.stage) ?? [];
          return (
            <div
              key={col.stage}
              className="flex min-h-[260px] flex-col rounded-2xl border border-slate-200/90 bg-slate-50/70 p-2.5"
            >
              <div className="mb-2 flex items-center justify-between gap-2 px-1">
                <div>
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xs font-bold text-slate-900">{col.shortLabel}</h3>
                    <Badge tone={col.tone}>{items.length}</Badge>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">{col.hint}</p>
                </div>
              </div>

              <div className="flex-1 space-y-2">
                {items.length > 0 ? (
                  items.map((c) => {
                    const due = classifyFollowDue(c.next_follow_date);
                    const waHref = whatsAppHrefFromContact(c.contact);
                    const currentStage = stageOverrides[c.id] ?? resolveEffectivePipelineStage(c);
                    const isSaving = savingId === c.id;
                    return (
                      <div
                        key={c.id}
                        className={`rounded-xl border border-slate-200/90 bg-white p-2.5 text-xs shadow-2xs transition hover:border-blue-300 ${
                          isSaving ? "opacity-60" : ""
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <button
                            type="button"
                            {...quickIntent("/api/customers/" + encodeURIComponent(c.id) + "/quick")}
                            onClick={() => onQuickView(c.id, c.name)}
                            className="min-w-0 cursor-pointer truncate text-left font-semibold text-slate-950 hover:text-blue-700 hover:underline"
                            title={c.name}
                          >
                            {c.name}
                          </button>
                          {c.wa_channel ? (
                            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                              {c.wa_channel}
                            </span>
                          ) : null}
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                          <span>{c.country || "未填国家"}</span>
                          {c.lead_source ? <span>· {c.lead_source}</span> : null}
                        </div>

                        {Array.isArray(c.tags) && c.tags.length > 0 ? (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {c.tags.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        ) : null}

                        {c.lost_reason && currentStage === "暂缓/丢单" ? (
                          <div className="mt-1.5 text-[11px] text-rose-700">原因：{c.lost_reason}</div>
                        ) : null}

                        {due.status !== "none" ? (
                          <div className="mt-1.5">
                            <span
                              className={`text-[11px] font-semibold ${
                                due.status === "overdue"
                                  ? "text-rose-700"
                                  : due.status === "today"
                                    ? "text-amber-700"
                                    : "text-slate-500"
                              }`}
                            >
                              提醒：{due.label}
                            </span>
                          </div>
                        ) : c.last_follow_date ? (
                          <div className="mt-1.5 text-[11px] text-slate-400">
                            上次跟进 {formatDate(c.last_follow_date)}
                          </div>
                        ) : null}

                        <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-slate-100 pt-2">
                          <select
                            aria-label={`调整 ${c.name} 商机阶段`}
                            value={currentStage}
                            disabled={isSaving}
                            onChange={(e) => void moveStage(c.id, e.target.value)}
                            className="h-6 max-w-[110px] cursor-pointer rounded border border-slate-200 bg-slate-50 px-1 text-[11px] font-medium text-slate-700 focus:border-blue-400 focus:outline-none"
                          >
                            {PROSPECT_PIPELINE_STAGES.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-1.5">
                            <Link
                              href={`/trade-documents/new?type=pi&customer=${c.id}`}
                              className="text-[11px] font-medium text-slate-600 hover:text-blue-700 hover:underline"
                            >
                              PI
                            </Link>
                            {waHref ? (
                              <a
                                href={waHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center text-emerald-700 hover:text-emerald-800"
                                title="WhatsApp 直聊"
                              >
                                <MessageCircle className="size-3.5" />
                              </a>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-white/50 px-2.5 py-6 text-center text-[11px] text-slate-400">
                    暂无客户
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
