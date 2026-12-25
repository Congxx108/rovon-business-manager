"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { Loader2, Sparkles } from "lucide-react";
import { addCustomerFollowup, deleteCustomerFollowup } from "@/app/(admin)/customers/actions";
import { Badge, Button, inputClassName, textareaClassName } from "@/components/ui";
import {
  countTimelineByCategory,
  type CustomerTimelineEvent,
  type TimelineEventCategory,
} from "@/lib/crm-timeline";
import {
  FOLLOWUP_ACTION_TYPES,
  FOLLOWUP_CHANNELS,
  FOLLOWUP_RESULT_OPTIONS,
  classifyFollowDue,
  hongKongToday,
} from "@/lib/followups";
import { formatDate } from "@/lib/format";
import type { CustomerFollowup } from "@/lib/types";

type CategoryFilter = "all" | TimelineEventCategory;

const FILTER_OPTIONS: ReadonlyArray<{ key: CategoryFilter; label: string }> = [
  { key: "all", label: "全部活动" },
  { key: "followup", label: "人工跟进" },
  { key: "catalog", label: "展厅与询盘" },
  { key: "trade", label: "单据·订单·收款" },
  { key: "sample", label: "样品打样" },
];

function dotClassForCategory(category: TimelineEventCategory): string {
  switch (category) {
    case "followup":
      return "bg-blue-600";
    case "catalog":
      return "bg-cyan-500";
    case "trade":
      return "bg-emerald-600";
    case "sample":
      return "bg-amber-500";
  }
}

export function CustomerFollowupPanel({
  customerId,
  followups,
  timelineEvents,
  tableMissing,
  legacySummary,
  embedded = false,
}: {
  customerId: string;
  followups: CustomerFollowup[];
  timelineEvents?: CustomerTimelineEvent[];
  tableMissing?: boolean;
  legacySummary: {
    lastFollowDate: string | null;
    lastFollowResult: string | null;
    nextFollowDate: string | null;
    remark: string | null;
  };
  embedded?: boolean;
}) {
  const addAction = addCustomerFollowup.bind(null, customerId);
  const due = classifyFollowDue(legacySummary.nextFollowDate);

  // Controlled form inputs so AI chat-snippet parser can prefill them cleanly
  const [channel, setChannel] = useState<string>("WhatsApp");
  const [actionType, setActionType] = useState<string>("常规跟进");
  const [result, setResult] = useState<string>("已联系-有兴趣");
  const [nextFollowDate, setNextFollowDate] = useState<string>("");
  const [summary, setSummary] = useState<string>("");

  // Optional WhatsApp chat-snippet parser helper
  const [pasteOpen, setPasteOpen] = useState(false);
  const [rawChat, setRawChat] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseNote, setParseNote] = useState("");

  // Timeline category filter
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");

  const resolvedTimeline = useMemo<CustomerTimelineEvent[]>(() => {
    if (timelineEvents) return timelineEvents;
    return followups.map((item) => ({
      id: `followup-${item.id}`,
      category: "followup",
      date: item.follow_date,
      sortKey: item.created_at || item.follow_date,
      title: `人工跟进 · ${item.action_type}`,
      body: item.summary,
      badges: [
        { label: item.channel, tone: "info" as const },
        { label: item.action_type, tone: "neutral" as const },
        ...(item.result ? [{ label: item.result, tone: "success" as const }] : []),
      ],
      followupId: item.id,
      nextFollowDate: item.next_follow_date,
    }));
  }, [timelineEvents, followups]);

  const counts = useMemo(() => countTimelineByCategory(resolvedTimeline), [resolvedTimeline]);
  const visibleEvents = useMemo(
    () =>
      categoryFilter === "all"
        ? resolvedTimeline
        : resolvedTimeline.filter((ev) => ev.category === categoryFilter),
    [resolvedTimeline, categoryFilter],
  );

  async function handleParseChat() {
    if (!rawChat.trim() || parsing) return;
    setParsing(true);
    setParseNote("");
    try {
      const res = await fetch("/api/ai/parse-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: rawChat.trim() }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        parsed?: {
          suggestedSummary?: string;
          remark?: string;
          suggestedActionType?: string;
          suggestedResult?: string;
          suggestedNextFollowDate?: string;
          mode?: "rule" | "ai";
        };
      };
      if (!res.ok || !json.parsed) {
        throw new Error(json.error || "解析失败");
      }
      const p = json.parsed;
      if (p.suggestedSummary || p.remark) {
        setSummary(p.suggestedSummary || p.remark || "");
      }
      if (p.suggestedActionType && (FOLLOWUP_ACTION_TYPES as readonly string[]).includes(p.suggestedActionType)) {
        setActionType(p.suggestedActionType);
      }
      if (p.suggestedResult && (FOLLOWUP_RESULT_OPTIONS as readonly string[]).includes(p.suggestedResult)) {
        setResult(p.suggestedResult);
      }
      if (p.suggestedNextFollowDate) {
        setNextFollowDate(p.suggestedNextFollowDate);
      }
      setChannel("WhatsApp");
      setParseNote(
        p.mode === "ai"
          ? "AI 已提炼聊天要点并填充表单，核对后直接点「追加跟进记录」。"
          : "已自动提取聊天摘要与建议跟进日，核对后直接保存即可。",
      );
      setPasteOpen(false);
    } catch (err) {
      setParseNote(err instanceof Error ? err.message : "解析失败，请手动输入。");
    } finally {
      setParsing(false);
    }
  }

  const content = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-slate-950">全景活动时间轴</h2>
            {due.status === "overdue" ? <Badge tone="danger">{due.label}</Badge> : null}
            {due.status === "today" ? <Badge tone="warning">{due.label}</Badge> : null}
            {due.status === "soon" ? <Badge tone="info">{due.label}</Badge> : null}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            同一时间轴串联人工跟进、画册浏览、选品询盘、报价 PI、样品打样、成交订单与收发货记录。
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPasteOpen((v) => !v)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
        >
          <Sparkles className="size-3.5" />
          {pasteOpen ? "收起聊天粘贴" : "粘贴 WhatsApp 聊天一键记跟进"}
        </button>
      </div>

      {tableMissing ? (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
          数据库执行跟进时间线迁移后，即可追加记录。
        </div>
      ) : null}

      {pasteOpen ? (
        <div className="mt-3 rounded-xl border border-blue-200/80 bg-blue-50/40 p-3.5">
          <div className="text-xs font-semibold text-blue-950">粘贴 WhatsApp 对话片段</div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            系统自动提炼款号、客户需求、建议动作类型和下次提醒日期，回填到下方表单（无需手工逐字整理）。
          </p>
          <textarea
            rows={3}
            value={rawChat}
            onChange={(e) => setRawChat(e.target.value)}
            placeholder="例如：[12/25, 10:15] Ahmed: Hi please send PI for TR-1001 x 200 pcs and sample to Guangzhou warehouse, I will confirm next week."
            className={`${textareaClassName} mt-2! text-xs`}
          />
          <div className="mt-2 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPasteOpen(false)} className="h-7 px-2.5 text-xs">
              取消
            </Button>
            <Button
              type="button"
              disabled={parsing || !rawChat.trim()}
              onClick={handleParseChat}
              className="h-7 px-3 text-xs"
            >
              {parsing ? <Loader2 className="mr-1 size-3 animate-spin" /> : <Sparkles className="mr-1 size-3" />}
              智能提取并填入
            </Button>
          </div>
        </div>
      ) : null}

      {parseNote ? (
        <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2 text-xs text-blue-900">
          {parseNote}
        </div>
      ) : null}

      <form action={addAction} className="mt-4 rounded-xl border border-slate-200/90 bg-slate-50/70 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="block text-xs font-medium text-slate-700">
            跟进日期
            <input name="follow_date" type="date" defaultValue={hongKongToday()} className={`${inputClassName} h-9!`} />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            沟通渠道
            <select
              name="channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              className={`${inputClassName} h-9!`}
            >
              {FOLLOWUP_CHANNELS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-slate-700">
            动作类型
            <select
              name="action_type"
              value={actionType}
              onChange={(e) => setActionType(e.target.value)}
              className={`${inputClassName} h-9!`}
            >
              {FOLLOWUP_ACTION_TYPES.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-slate-700">
            跟进结果
            <select
              name="result"
              value={result}
              onChange={(e) => setResult(e.target.value)}
              className={`${inputClassName} h-9!`}
            >
              <option value="">未选择</option>
              {FOLLOWUP_RESULT_OPTIONS.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-slate-700">
            下次联系提醒
            <input
              name="next_follow_date"
              type="date"
              value={nextFollowDate}
              onChange={(e) => setNextFollowDate(e.target.value)}
              className={`${inputClassName} h-9!`}
            />
          </label>
        </div>

        <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" name="clear_reminder" className="h-4 w-4 rounded border-slate-300" />
          取消现有提醒
        </label>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block flex-1 text-xs font-medium text-slate-700">
            本次跟进内容 / 客户反馈<span className="ml-1 text-rose-600">*</span>
            <textarea
              name="summary"
              required
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="例如：发了新款旅行包 H5 链接，客户看中 TR-1001 和 SC-3005，下周一确认数量与报价。"
              className={`${textareaClassName} mt-1!`}
            />
          </label>
          <SubmitFollowupButton />
        </div>
      </form>

      {/* Category Filter Pills */}
      <div className="mt-5 flex flex-wrap items-center gap-1.5">
        {FILTER_OPTIONS.map((opt) => {
          const active = categoryFilter === opt.key;
          const cnt = counts[opt.key];
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => setCategoryFilter(opt.key)}
              className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition ${
                active
                  ? "bg-[#0f274a] text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              <span>{opt.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                  active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
                }`}
              >
                {cnt}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-4">
        {visibleEvents.length > 0 ? (
          <ol className="space-y-3 border-l-2 border-slate-200 pl-4">
            {visibleEvents.map((ev) => (
              <li key={ev.id} className="relative rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
                <span
                  className={`absolute top-4 -left-[23px] h-2.5 w-2.5 rounded-full border-2 border-white ${dotClassForCategory(ev.category)}`}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <strong className="text-sm text-slate-950 tabular-nums">{formatDate(ev.date)}</strong>
                    <span className="font-semibold text-slate-800">{ev.title}</span>
                    {ev.badges.map((badge, idx) => (
                      <Badge key={`${ev.id}-b-${idx}`} tone={badge.tone}>
                        {badge.label}
                      </Badge>
                    ))}
                    {ev.nextFollowDate ? (
                      <span className="text-slate-500">下次提醒：{formatDate(ev.nextFollowDate)}</span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    {ev.href ? (
                      <Link
                        href={ev.href}
                        className="text-xs font-semibold text-blue-700 hover:underline"
                      >
                        {ev.hrefLabel || "查看"}
                      </Link>
                    ) : null}
                    {ev.followupId ? (
                      <form action={deleteCustomerFollowup.bind(null, customerId, ev.followupId)}>
                        <button type="submit" className="text-xs font-medium text-slate-400 hover:text-rose-600">
                          删除
                        </button>
                      </form>
                    ) : null}
                  </div>
                </div>
                {ev.subtitle ? (
                  <div className="mt-1 text-xs font-medium text-slate-500">{ev.subtitle}</div>
                ) : null}
                {ev.body ? (
                  <p className="mt-1.5 whitespace-pre-wrap text-sm leading-6 text-slate-700">{ev.body}</p>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-4 text-sm text-slate-500">
            {categoryFilter !== "all" ? (
              "该分类下暂无活动记录，可切换「全部活动」查看完整往来。"
            ) : legacySummary.lastFollowDate || legacySummary.remark ? (
              <div>
                <div className="font-medium text-slate-700">已有历史人工记录（时间线启用前）：</div>
                <div className="mt-1">
                  最后跟进：{formatDate(legacySummary.lastFollowDate)} · 结果：{legacySummary.lastFollowResult ?? "-"} · 备注：{legacySummary.remark ?? "-"}
                </div>
              </div>
            ) : (
              "暂无活动记录，请在上方快速录入第一条沟通脉络。"
            )}
          </div>
        )}
      </div>
    </>
  );

  if (embedded) return <div>{content}</div>;

  return (
    <section className="mt-6 rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm shadow-slate-200/70">
      {content}
    </section>
  );
}

function SubmitFollowupButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="shrink-0">
      {pending ? "保存中..." : "追加跟进记录"}
    </Button>
  );
}
