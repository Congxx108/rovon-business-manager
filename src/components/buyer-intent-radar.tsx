"use client";

import { useQuickIntent } from "@/components/intent";

import Link from "next/link";
import { Flame, MessageCircle } from "lucide-react";
import { Badge } from "@/components/ui";
import {
  formatIntentHeadline,
  formatRelativeHours,
  pipelineStageTone,
  type BuyerIntentSignal,
} from "@/lib/crm";
import { whatsAppHrefFromContact } from "@/lib/followups";

export function BuyerIntentRadar({
  signals,
  onQuickView,
  compact = false,
}: {
  signals: BuyerIntentSignal[];
  onQuickView?: (customerId: string, customerName: string) => void;
  compact?: boolean;
}) {
  const quickIntent = useQuickIntent();
  if (!signals.length) return null;

  return (
    <section
      aria-label="买家意图雷达"
      className="mb-3 rounded-2xl border border-orange-200/80 bg-gradient-to-r from-orange-50/75 via-amber-50/40 to-white px-4 py-3 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-orange-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
            <Flame className="size-3" aria-hidden />
            近 72h 买家看款活跃 ({signals.length})
          </span>
          <span className="text-xs text-slate-600">
            刚打开画册、点看款式或提交 #INQ 但尚未下新单的高意向客户，建议趁热联系
          </span>
        </div>
        {compact ? (
          <Link href="/customers" className="text-xs font-semibold text-orange-800 hover:underline">
            前往客户列表 →
          </Link>
        ) : null}
      </div>

      <div className={`mt-2.5 grid gap-2 ${compact ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2 lg:grid-cols-4"}`}>
        {signals.slice(0, compact ? 6 : 8).map((sig) => {
          const waHref = whatsAppHrefFromContact(sig.contact);
          const headline = formatIntentHeadline(sig);
          return (
            <div
              key={sig.customerId}
              className="flex flex-col justify-between gap-2 rounded-xl border border-orange-200/70 bg-white/95 px-3 py-2.5 text-xs shadow-2xs transition hover:border-orange-300"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {onQuickView ? (
                      <button
                        type="button"
                        {...quickIntent("/api/customers/" + encodeURIComponent(sig.customerId) + "/quick")}
                        onClick={() => onQuickView(sig.customerId, sig.customerName)}
                        className="block max-w-full cursor-pointer truncate text-left font-semibold text-slate-950 hover:text-blue-700 hover:underline"
                        title={sig.customerName}
                      >
                        {sig.customerName}
                      </button>
                    ) : (
                      <Link
                        href={`/customers/${sig.customerId}`}
                        className="block truncate font-semibold text-slate-950 hover:text-blue-700 hover:underline"
                        title={sig.customerName}
                      >
                        {sig.customerName}
                      </Link>
                    )}
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                      <span>{sig.country || "未填国家"}</span>
                      {sig.waChannel ? (
                        <span className="rounded bg-slate-100 px-1 py-0.2 font-medium text-slate-700">
                          {sig.waChannel}
                        </span>
                      ) : null}
                      <span>· {formatRelativeHours(sig.hoursAgo)}</span>
                    </div>
                  </div>
                  <Badge tone={pipelineStageTone(sig.pipelineStage)}>{sig.pipelineStage}</Badge>
                </div>

                <div className="mt-1.5 font-medium text-orange-800">{headline}</div>

                {sig.topSkus.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {sig.topSkus.slice(0, 4).map((sku) => (
                      <span
                        key={sku}
                        className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
                      >
                        #{sku}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                {onQuickView ? (
                  <button
                    type="button"
                    {...quickIntent("/api/customers/" + encodeURIComponent(sig.customerId) + "/quick")}
                    onClick={() => onQuickView(sig.customerId, sig.customerName)}
                    className="cursor-pointer font-semibold text-blue-700 hover:underline"
                  >
                    速览 / 跟进
                  </button>
                ) : (
                  <Link href={`/customers/${sig.customerId}`} className="font-semibold text-blue-700 hover:underline">
                    打开档案
                  </Link>
                )}
                <div className="flex items-center gap-2">
                  <Link
                    href={`/trade-documents/new?type=pi&customer=${sig.customerId}`}
                    className="font-medium text-slate-600 hover:text-blue-700 hover:underline"
                  >
                    做 PI
                  </Link>
                  {waHref ? (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 hover:underline"
                    >
                      <MessageCircle className="size-3" aria-hidden />
                      WA
                    </a>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
