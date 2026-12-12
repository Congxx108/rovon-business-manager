"use client";

import { useState } from "react";
import { Button, textareaClassName } from "@/components/ui";
import type { ParsedCustomerText } from "@/lib/ai-helpers";

export function TextParseHelper({
  mode = "order",
  onApply,
}: {
  mode?: "order" | "trade";
  onApply?: (parsed: ParsedCustomerText) => void;
}) {
  const [open, setOpen] = useState(false);
  const [rawText, setRawText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  async function handleParse() {
    if (!rawText.trim()) {
      setError("请先粘贴客户在 WhatsApp 发来的地址、联系方式或选款文本。");
      return;
    }
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const res = await fetch("/api/ai/parse-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: rawText }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.parsed) {
        throw new Error(json.error || "文本识别失败");
      }
      const parsed = json.parsed as ParsedCustomerText;
      if (onApply) {
        onApply(parsed);
      } else if (mode === "order") {
        window.dispatchEvent(
          new CustomEvent("rovon-prefill-customer", { detail: parsed }),
        );
        const remarkEl = document.querySelector<HTMLTextAreaElement>('textarea[name="remark"]');
        if (remarkEl && (parsed.address || parsed.remark)) {
          const extra = [
            parsed.address ? `收货地址：${parsed.address}` : "",
            parsed.remark,
          ]
            .filter(Boolean)
            .join("\n");
          if (extra && !remarkEl.value.includes(extra)) {
            remarkEl.value = remarkEl.value ? `${remarkEl.value}\n${extra}` : extra;
          }
        }
      }
      const hitParts = [
        parsed.customerName ? `客户「${parsed.customerName}」` : "",
        parsed.contact ? `联系方式 ${parsed.contact}` : "",
        parsed.country ? `国家 ${parsed.country}` : "",
        parsed.address ? "地址" : "",
        parsed.skuHints.length ? `${parsed.skuHints.length} 个款号` : "",
      ].filter(Boolean);
      setStatus(
        hitParts.length
          ? `已${parsed.mode === "ai" ? " AI 智能" : "规则"}拆分并回填：${hitParts.join("、")}，请核对。`
          : "未识别出明显字段，请检查粘贴内容后手动补充。",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "解析失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-slate-600">
          <span className="font-semibold text-slate-900">粘贴 WhatsApp 消息自动填表</span>
          <span className="ml-2 text-slate-500">
            自动识别姓名、电话/区号国家、公司地址与款号数量，减少手动复制粘贴
          </span>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="text-xs font-semibold text-blue-700 hover:underline"
        >
          {open ? "收起" : "展开粘贴识别"}
        </button>
      </div>
      {open ? (
        <div className="mt-2.5 space-y-2">
          <textarea
            rows={3}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={
              "直接粘贴客户 WhatsApp 发的整段信息，例如：\nName: Kwame Mensah\nCompany: Accra Fashion Mart\nTel: +233 24 555 8899\nAddress: Makola Market, Accra, Ghana\nTR-1001 x 50pcs, SC-204 x 30pcs"
            }
            className={`${textareaClassName} mt-0! bg-white text-xs`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void handleParse()}
              className="h-8! text-xs!"
            >
              {busy ? "正在拆分…" : "一键识别并回填"}
            </Button>
            {rawText ? (
              <button
                type="button"
                onClick={() => {
                  setRawText("");
                  setStatus("");
                  setError("");
                }}
                className="text-xs text-slate-500 hover:text-slate-800"
              >
                清空
              </button>
            ) : null}
            {status ? <span className="text-xs text-emerald-700">{status}</span> : null}
            {error ? <span className="text-xs text-rose-700">{error}</span> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
