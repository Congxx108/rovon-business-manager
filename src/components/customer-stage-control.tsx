"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { invalidateSwrPrefixes } from "@/components/swr-provider";
import { Badge, inputClassName } from "@/components/ui";
import {
  LOST_REASONS,
  pipelineStageTone,
  PROSPECT_PIPELINE_STAGES,
  resolveEffectivePipelineStage,
} from "@/lib/crm";

export function CustomerStageControl({
  customerId,
  totalOrders,
  initialStage,
  initialLostReason,
  compact = false,
  onUpdated,
}: {
  customerId: string;
  totalOrders: number;
  initialStage?: string | null;
  initialLostReason?: string | null;
  compact?: boolean;
  onUpdated?: (nextStage: string, nextLostReason: string | null) => void;
}) {
  const router = useRouter();
  const isOrdered = Number(totalOrders ?? 0) > 0;
  const [stage, setStage] = useState<string>(() =>
    resolveEffectivePipelineStage({ total_orders: totalOrders, pipeline_stage: initialStage }),
  );
  const [lostReason, setLostReason] = useState<string>(initialLostReason ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (isOrdered) {
    return <Badge tone="success">已成交</Badge>;
  }

  async function save(nextStage: string, nextLostReason: string | null) {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/customers/${encodeURIComponent(customerId)}/crm`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pipeline_stage: nextStage,
          lost_reason: nextStage === "暂缓/丢单" ? nextLostReason : null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "更新商机阶段失败");
      setStage(nextStage);
      setLostReason(nextStage === "暂缓/丢单" ? (nextLostReason ?? "") : "");
      onUpdated?.(nextStage, nextStage === "暂缓/丢单" ? nextLostReason : null);
      void invalidateSwrPrefixes("/api/customers");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <select
        aria-label="切换商机阶段"
        value={stage}
        disabled={saving}
        onChange={(e) => {
          const next = e.target.value;
          void save(next, next === "暂缓/丢单" ? lostReason || null : null);
        }}
        className={`${inputClassName} mt-0! ${compact ? "h-7! w-auto! px-2! text-xs" : "h-8! w-auto! px-2.5! text-xs font-semibold"}`}
      >
        {PROSPECT_PIPELINE_STAGES.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>

      {stage === "暂缓/丢单" ? (
        <select
          aria-label="选择丢单或暂缓原因"
          value={lostReason}
          disabled={saving}
          onChange={(e) => {
            const nextReason = e.target.value || null;
            void save("暂缓/丢单", nextReason);
          }}
          className={`${inputClassName} mt-0! ${compact ? "h-7! w-auto! px-2! text-xs" : "h-8! w-auto! px-2! text-xs"}`}
        >
          <option value="">原因（选填）</option>
          {LOST_REASONS.map((reason) => (
            <option key={reason} value={reason}>
              {reason}
            </option>
          ))}
        </select>
      ) : (
        <Badge tone={pipelineStageTone(stage)}>{saving ? "保存中…" : stage}</Badge>
      )}

      {error ? <span className="text-[11px] text-rose-600">{error}</span> : null}
    </div>
  );
}
