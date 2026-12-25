"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Badge, inputClassName, labelClassName } from "@/components/ui";
import {
  LEAD_SOURCE_OPTIONS,
  LOST_REASONS,
  normalizeCustomerTags,
  PROSPECT_PIPELINE_STAGES,
  resolveEffectivePipelineStage,
  SUGGESTED_CUSTOMER_TAGS,
  WA_CHANNEL_OPTIONS,
} from "@/lib/crm";

export function CustomerCrmFields({
  totalOrders,
  initialStage,
  initialLostReason,
  initialLeadSource,
  initialWaChannel,
  initialTags,
}: {
  totalOrders: number;
  initialStage?: string | null;
  initialLostReason?: string | null;
  initialLeadSource?: string | null;
  initialWaChannel?: string | null;
  initialTags?: string[] | null;
}) {
  const isOrdered = Number(totalOrders ?? 0) > 0;
  const [stage, setStage] = useState<string>(() =>
    resolveEffectivePipelineStage({ total_orders: totalOrders, pipeline_stage: initialStage }),
  );
  const [lostReason, setLostReason] = useState<string>(initialLostReason ?? "");
  const [tags, setTags] = useState<string[]>(() => normalizeCustomerTags(initialTags ?? []));
  const [draftTag, setDraftTag] = useState("");

  function toggleTag(tag: string) {
    setTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === tag.toLowerCase());
      if (exists) return prev.filter((t) => t.toLowerCase() !== tag.toLowerCase());
      if (prev.length >= 12) return prev;
      return [...prev, tag];
    });
  }

  function addCustomTag() {
    const clean = draftTag.trim().slice(0, 24);
    if (!clean) return;
    setTags((prev) => normalizeCustomerTags([...prev, clean]));
    setDraftTag("");
  }

  return (
    <div className="space-y-4">
      <input type="hidden" name="tags_json" value={JSON.stringify(tags)} />

      <div className="business-field-grid">
        <label className={labelClassName}>
          当前商机阶段
          {isOrdered ? (
            <>
              <input type="hidden" name="pipeline_stage" value="已成交" />
              <div className="mt-1 flex h-10 items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 text-sm text-emerald-900">
                <span className="font-semibold">已成交</span>
                <span className="text-[11px] text-emerald-700">已有有效订单，自动锁定</span>
              </div>
            </>
          ) : (
            <select
              name="pipeline_stage"
              value={stage}
              onChange={(e) => setStage(e.target.value)}
              className={inputClassName}
            >
              {PROSPECT_PIPELINE_STAGES.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          )}
        </label>

        <label className={labelClassName}>
          获客来源
          <select
            name="lead_source"
            defaultValue={initialLeadSource ?? ""}
            className={inputClassName}
          >
            <option value="">未填写</option>
            {initialLeadSource && !(LEAD_SOURCE_OPTIONS as readonly string[]).includes(initialLeadSource) ? (
              <option value={initialLeadSource}>{initialLeadSource}</option>
            ) : null}
            {LEAD_SOURCE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>

        <label className={labelClassName}>
          主沟通号（WA / 微信）
          <select
            name="wa_channel"
            defaultValue={initialWaChannel ?? ""}
            className={inputClassName}
          >
            <option value="">未填写</option>
            {initialWaChannel && !(WA_CHANNEL_OPTIONS as readonly string[]).includes(initialWaChannel) ? (
              <option value={initialWaChannel}>{initialWaChannel}</option>
            ) : null}
            {WA_CHANNEL_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!isOrdered && stage === "暂缓/丢单" ? (
        <div className="max-w-md">
          <label className={labelClassName}>
            暂缓 / 丢单原因（便于复盘与后续重新激活）
            <select
              name="lost_reason"
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value)}
              className={inputClassName}
            >
              <option value="">请选择原因（选填）</option>
              {lostReason && !(LOST_REASONS as readonly string[]).includes(lostReason) ? (
                <option value={lostReason}>{lostReason}</option>
              ) : null}
              {LOST_REASONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <input type="hidden" name="lost_reason" value="" />
      )}

      <div>
        <div className="flex items-center justify-between gap-2 text-sm font-medium text-slate-700">
          <span>客户标签（{tags.length}/12，支持列表定向筛选推新品）</span>
        </div>

        {tags.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800"
              >
                {tag}
                <button
                  type="button"
                  onClick={() => toggleTag(tag)}
                  aria-label={`移除标签 ${tag}`}
                  className="cursor-pointer rounded-full p-0.5 text-blue-600 hover:bg-blue-100 hover:text-blue-900"
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-1.5 text-xs text-slate-400">暂未打标，点击下方常用标签快速添加或输入自定义标签。</p>
        )}

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {SUGGESTED_CUSTOMER_TAGS.map((preset) => {
            const selected = tags.some((t) => t.toLowerCase() === preset.toLowerCase());
            return (
              <button
                key={preset}
                type="button"
                onClick={() => toggleTag(preset)}
                className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  selected
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700"
                }`}
              >
                {selected ? "✓ " : "+ "}
                {preset}
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 flex max-w-sm items-center gap-2">
          <input
            type="text"
            value={draftTag}
            onChange={(e) => setDraftTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addCustomTag();
              }
            }}
            maxLength={24}
            placeholder="输入自定义标签后按回车添加"
            className={`${inputClassName} mt-0! h-8! text-xs`}
          />
          <button
            type="button"
            onClick={addCustomTag}
            disabled={!draftTag.trim() || tags.length >= 12}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="size-3.5" />
            添加
          </button>
        </div>

        {tags.length >= 12 ? (
          <div className="mt-1.5">
            <Badge tone="warning">最多 12 个标签</Badge>
          </div>
        ) : null}
      </div>
    </div>
  );
}
