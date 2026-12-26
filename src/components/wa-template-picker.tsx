"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, ExternalLink, Languages, MessageSquareText } from "lucide-react";
import { Button, inputClassName, textareaClassName } from "@/components/ui";
import {
  buildWhatsAppSendHref,
  detectWaLanguageFromCountry,
  renderWaTemplate,
  WA_LANGUAGES,
  WA_TEMPLATE_SCENES,
  type WaLanguage,
  type WaTemplateContext,
  type WaTemplateScene,
} from "@/lib/wa-templates";

import {downloadConfirmation} from "@/lib/production/card";

export type WaTemplatePickerProps = {
  contact?: string | null;
  context: WaTemplateContext & { shareToken?: string | null; waChannel?: string | null };
  /** Default scene; auto-inferred when omitted */
  defaultScene?: WaTemplateScene;
  /** "modal" shows a trigger button that opens a clean dialog; "inline" renders a collapsible panel */
  mode?: "modal" | "inline";
  triggerLabel?: string;
  confirmation?: string;
};

function resolveDefaultScene(ctx: WaTemplatePickerProps["context"]): WaTemplateScene {
  if (Number(ctx.unpaidRmb ?? 0) > 0) return "balance_reminder";
  if (ctx.sampleSku) return "sample_followup";
  if (ctx.piNo) return "pi_followup";
  if (ctx.hotSkus && ctx.hotSkus.length > 0) return "catalog_viewed";
  if (ctx.shareToken || ctx.shareUrl) return "send_catalog";
  return "send_catalog";
}

function resolvePublicShareUrl(shareUrl?: string | null, shareToken?: string | null, waChannel?: string | null): string | null {
  if (shareUrl?.trim()) return shareUrl.trim();
  if (!shareToken?.trim()) return null;
  const origin =
    typeof window !== "undefined" && window.location.origin
      ? window.location.origin
      : "https://catalog.rovonglobal.com";
  const base = `${origin}/c/${encodeURIComponent(shareToken.trim())}`;
  const waCode = String(waChannel ?? "").trim().toLowerCase();
  if (/^wa[1-4]$/.test(waCode)) {
    return `${base}?wa=${waCode}`;
  }
  return base;
}

export function WaTemplatePicker({
  contact,
  context,
  defaultScene,
  mode = "modal",
  confirmation,
  triggerLabel = "多语种话术",
}: WaTemplatePickerProps) {
  const [open, setOpen] = useState(false);
  const detectedLang = useMemo(() => detectWaLanguageFromCountry(context.country), [context.country]);
  const initialScene = useMemo(() => defaultScene ?? resolveDefaultScene(context), [defaultScene, context]);

  const [selectedLang, setSelectedLang] = useState<WaLanguage | null>(null);
  const [selectedScene, setSelectedScene] = useState<WaTemplateScene | null>(null);
  const [customMessage, setCustomMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const titleId = useId();

  const lang = selectedLang ?? detectedLang;
  const scene = selectedScene ?? initialScene;

  useEffect(() => {
    if (!open || mode !== "modal") return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, mode]);

  const resolvedShareUrl = useMemo(
    () => resolvePublicShareUrl(context.shareUrl, context.shareToken, context.waChannel),
    [context.shareUrl, context.shareToken, context.waChannel],
  );

  const generatedMessage = useMemo(
    () =>
      renderWaTemplate(scene, lang, {
        ...context,
        shareUrl: resolvedShareUrl,
      }),
    [scene, lang, context, resolvedShareUrl],
  );

  const message = customMessage ?? confirmation ?? generatedMessage;
  const sendHref = buildWhatsAppSendHref(contact, message);
  const isRtl = !confirmation && lang === "AR";

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored gracefully
    }
  }

  const editorBody = (
    <div className="space-y-3">
      {!confirmation && <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {WA_LANGUAGES.map((item) => {
            const active = lang === item.code;
            return (
              <button
                key={item.code}
                type="button"
                onClick={() => {
                  setSelectedLang(item.code);
                  setCustomMessage(null);
                }}
                className={`inline-flex h-7 items-center rounded-lg px-2.5 text-xs font-semibold transition ${
                  active
                    ? "bg-[#0f274a] text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {item.shortLabel}
                {item.code === detectedLang ? " ·推荐" : ""}
              </button>
            );
          })}
        </div>
        <select
          aria-label="选择跟进场景"
          value={scene}
          onChange={(e) => {
            setSelectedScene(e.target.value as WaTemplateScene);
            setCustomMessage(null);
          }}
          className={`${inputClassName} mt-0! h-8! w-auto! min-w-[150px] px-2.5! text-xs`}
        >
          {WA_TEMPLATE_SCENES.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
      </div>}

      <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-500">
        {resolvedShareUrl ? <span className="rounded bg-slate-100 px-1.5 py-0.5">已带画册链接</span> : null}
        {context.piNo ? <span className="rounded bg-slate-100 px-1.5 py-0.5">已带 {context.piNo}</span> : null}
        {context.sampleSku ? <span className="rounded bg-slate-100 px-1.5 py-0.5">已带样品 {context.sampleSku}</span> : null}
        {Number(context.unpaidRmb ?? 0) > 0 ? (
          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">
            已带未结 RMB {Math.round(Number(context.unpaidRmb)).toLocaleString("en-US")}
          </span>
        ) : null}
      </div>

      <textarea
        rows={mode === "inline" ? 5 : 6}
        dir={isRtl ? "rtl" : "ltr"}
        value={message}
        onChange={(e) => setCustomMessage(e.target.value)}
        className={`${textareaClassName} mt-0! text-xs leading-relaxed`}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {customMessage !== null ? (
            <button
              type="button"
              onClick={() => setCustomMessage(null)}
              className="text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              恢复默认模板
            </button>
          ) : (
            <span className="text-[11px] text-slate-400">
              {confirmation ? "请核对英文摘要后再发送" : WA_TEMPLATE_SCENES.find((s) => s.key === scene)?.hint}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {confirmation && <button type="button" className="text-xs text-blue-700" onClick={()=>downloadConfirmation(message)}>下载确认卡</button>}
          <Button type="button" variant="secondary" onClick={handleCopy} className="h-8 px-3 text-xs">
            {copied ? <Check className="mr-1 size-3.5 text-emerald-600" /> : <Copy className="mr-1 size-3.5" />}
            {copied ? "已复制" : "复制话术"}
          </Button>
          {sendHref ? (
            <a
              href={sendHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-600 px-3 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700"
            >
              <ExternalLink className="size-3.5" />
              打开 WhatsApp 发送
            </a>
          ) : (
            <span className="text-[11px] text-slate-400">无有效号码，请复制发送</span>
          )}
        </div>
      </div>
    </div>
  );

  if (mode === "inline") {
    return (
      <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/30 p-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold text-emerald-900"
        >
          <span className="inline-flex items-center gap-1.5">
            <Languages className="size-3.5 text-emerald-700" />
            多语种 WhatsApp 话术（自动推荐 {detectedLang}）
          </span>
          <span className="text-[11px] font-medium text-emerald-700">
            {open ? "收起" : "展开一键发消息"}
          </span>
        </button>
        {open ? <div className="mt-3 border-t border-emerald-200/60 pt-3">{editorBody}</div> : null}
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 text-sm font-semibold text-emerald-800 shadow-xs transition hover:bg-emerald-100"
      >
        <MessageSquareText className="size-4" />
        {triggerLabel}
      </button>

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
                <div className="mb-4 flex items-start justify-between gap-4">
                  <div>
                    <h2 id={titleId} className="text-lg font-semibold tracking-tight text-slate-950">
                      {confirmation ? triggerLabel : "多语种 WhatsApp 跟进话术"}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {confirmation ? "可编辑英文摘要，下载确认卡或复制后发送。" : "已按客户国家自动推荐语种（EN / FR / ES / AR），并填入画册链接、PI 号、样品单号或尾款信息，可直接微调发送。"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="shrink-0 rounded-full px-2.5 py-1 text-sm font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    关闭
                  </button>
                </div>
                {editorBody}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
