"use client";

import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useFormStatus } from "react-dom";
import { Loader2, Sparkles } from "lucide-react";
import { createProspectCustomer } from "@/app/(admin)/customers/actions";
import { Button, inputClassName, textareaClassName } from "@/components/ui";
import { detectCountryFromContact } from "@/lib/country-detection";
import { LEAD_SOURCE_OPTIONS, PROSPECT_PIPELINE_STAGES, WA_CHANNEL_OPTIONS } from "@/lib/crm";
import { FOLLOWUP_ACTION_TYPES, FOLLOWUP_CHANNELS } from "@/lib/followups";

export function NewProspectForm({ countries }: { countries: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [country, setCountry] = useState("");
  const [countryTouched, setCountryTouched] = useState(false);
  const [nextFollowDate, setNextFollowDate] = useState("");
  const [actionType, setActionType] = useState<string>("发产品手册");
  const [pipelineStage, setPipelineStage] = useState<string>("");
  const [firstSummary, setFirstSummary] = useState("");

  // Optional WhatsApp chat snippet quick-fill
  const [pasteOpen, setPasteOpen] = useState(false);
  const [rawChat, setRawChat] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseFeedback, setParseFeedback] = useState("");

  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  function handleContactChange(next: string) {
    setContact(next);
    if (!countryTouched) {
      const detected = detectCountryFromContact(next);
      if (detected) setCountry(detected);
    }
  }

  async function handleParseSnippet() {
    if (!rawChat.trim() || parsing) return;
    setParsing(true);
    setParseFeedback("");
    try {
      const res = await fetch("/api/ai/parse-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: rawChat.trim() }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        parsed?: {
          customerName?: string;
          companyName?: string;
          contact?: string;
          country?: string;
          remark?: string;
          suggestedSummary?: string;
          suggestedActionType?: string;
          suggestedNextFollowDate?: string;
          suggestedPipelineStage?: string;
          mode?: "rule" | "ai";
        };
      };
      if (!res.ok || !json.parsed) {
        throw new Error(json.error || "识别失败");
      }
      const p = json.parsed;
      const bestName = p.customerName || p.companyName || "";
      if (bestName) setName(bestName);
      if (p.contact) setContact(p.contact);
      if (p.country) {
        setCountry(p.country);
        setCountryTouched(true);
      }
      if (p.suggestedNextFollowDate) setNextFollowDate(p.suggestedNextFollowDate);
      if (p.suggestedActionType && (FOLLOWUP_ACTION_TYPES as readonly string[]).includes(p.suggestedActionType)) {
        setActionType(p.suggestedActionType);
      }
      if (p.suggestedPipelineStage && (PROSPECT_PIPELINE_STAGES as readonly string[]).includes(p.suggestedPipelineStage)) {
        setPipelineStage(p.suggestedPipelineStage);
      }
      if (p.suggestedSummary || p.remark) {
        setFirstSummary(p.suggestedSummary || p.remark || "");
      }
      setParseFeedback(
        p.mode === "ai"
          ? "AI 已解析聊天信息并自动填表，请快速核对后建档。"
          : "已按规则提取姓名、号码、国家与需求摘要，请核对后建档。",
      );
      setPasteOpen(false);
    } catch (err) {
      setParseFeedback(err instanceof Error ? err.message : "解析失败，请手动输入。");
    } finally {
      setParsing(false);
    }
  }

  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        新增意向客户
      </Button>

      {open
        ? createPortal(
            <div
              className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/30 px-4 py-6 backdrop-blur-[2px]"
              onMouseDown={() => setOpen(false)}
              role="presentation"
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl shadow-slate-900/20"
                onMouseDown={(event) => event.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 id={titleId} className="text-lg font-semibold tracking-tight text-slate-950">
                      新增意向客户（未成单建档）
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                      用于记录已发产品手册、已出 PI 或寄样的重点准客户；客户下首单时将按联系方式自动合并转正，不污染成交统计。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-sm font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                  >
                    关闭
                  </button>
                </div>

                {/* Chat snippet paste helper */}
                <div className="mt-4 rounded-2xl border border-blue-200/80 bg-blue-50/40 p-3">
                  <button
                    type="button"
                    onClick={() => setPasteOpen((v) => !v)}
                    className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold text-blue-900"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="size-3.5 text-blue-600" />
                      粘贴 WhatsApp 聊天记录 / 客户名片，一键自动填表
                    </span>
                    <span className="text-blue-700">{pasteOpen ? "收起" : "展开粘贴"}</span>
                  </button>
                  {pasteOpen ? (
                    <div className="mt-2.5 space-y-2">
                      <textarea
                        rows={3}
                        value={rawChat}
                        onChange={(e) => setRawChat(e.target.value)}
                        placeholder="直接粘贴 WhatsApp 聊天或客户名片，如：[12/25, 11:02] +234 803 555 0199: Hi I'm Ahmed from Lagos, need 300 pcs TR-1001 travel bag catalog & quote..."
                        className={`${textareaClassName} mt-0! text-xs`}
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          disabled={parsing || !rawChat.trim()}
                          onClick={handleParseSnippet}
                          className="h-7 px-3 text-xs"
                        >
                          {parsing ? <Loader2 className="mr-1 size-3 animate-spin" /> : <Sparkles className="mr-1 size-3" />}
                          智能识别并填充
                        </Button>
                      </div>
                    </div>
                  ) : null}
                  {parseFeedback ? (
                    <div className="mt-2 text-[11px] font-medium text-blue-800">{parseFeedback}</div>
                  ) : null}
                </div>

                <form action={createProspectCustomer} className="mt-4 space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block text-sm font-medium text-slate-700">
                      客户名 / 公司名<span className="ml-1 text-rose-600">*</span>
                      <input
                        name="name"
                        required
                        autoFocus
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="例如：Lagos Ahmed / Al-Noor"
                        className={inputClassName}
                      />
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      联系方式（WhatsApp / 微信）
                      <input
                        name="contact"
                        value={contact}
                        onChange={(e) => handleContactChange(e.target.value)}
                        placeholder="+234 ... 或微信号（自动识别国家）"
                        className={inputClassName}
                      />
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      国家/渠道
                      <input
                        name="country"
                        list="prospect-country-list"
                        value={country}
                        onChange={(e) => {
                          setCountry(e.target.value);
                          setCountryTouched(true);
                        }}
                        placeholder="如 尼日利亚、加纳、阿联酋"
                        className={inputClassName}
                      />
                      <datalist id="prospect-country-list">
                        {countries.map((item) => (
                          <option key={item} value={item} />
                        ))}
                      </datalist>
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      下次联系提醒日期（选填）
                      <input
                        name="next_follow_date"
                        type="date"
                        value={nextFollowDate}
                        onChange={(e) => setNextFollowDate(e.target.value)}
                        className={inputClassName}
                      />
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      沟通渠道
                      <select name="channel" defaultValue="WhatsApp" className={inputClassName}>
                        {FOLLOWUP_CHANNELS.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      当前推进动作
                      <select
                        name="action_type"
                        value={actionType}
                        onChange={(e) => setActionType(e.target.value)}
                        className={inputClassName}
                      >
                        {FOLLOWUP_ACTION_TYPES.map((a) => (
                          <option key={a} value={a}>{a}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      获客来源（选填）
                      <select name="lead_source" defaultValue="" className={inputClassName}>
                        <option value="">未填写</option>
                        {LEAD_SOURCE_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      主沟通号（选填）
                      <select name="wa_channel" defaultValue="" className={inputClassName}>
                        <option value="">未填写</option>
                        {WA_CHANNEL_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
                      初始商机阶段（留空按推进动作自动匹配）
                      <select
                        name="pipeline_stage"
                        value={pipelineStage}
                        onChange={(e) => setPipelineStage(e.target.value)}
                        className={inputClassName}
                      >
                        <option value="">自动匹配（如发产品手册 → 已发画册）</option>
                        {PROSPECT_PIPELINE_STAGES.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="block text-sm font-medium text-slate-700">
                    首条跟进摘要 / 客户需求（选填）
                    <textarea
                      name="first_summary"
                      rows={3}
                      value={firstSummary}
                      onChange={(e) => setFirstSummary(e.target.value)}
                      placeholder="例如：已发 PU 旅行包手册链接，客户主要找 ¥25-40 价位跑量款，预计下周选款做 PI。"
                      className={textareaClassName}
                    />
                  </label>

                  <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                    <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                      取消
                    </Button>
                    <SubmitProspectButton />
                  </div>
                </form>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function SubmitProspectButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "保存中..." : "建档并查看客户"}
    </Button>
  );
}
