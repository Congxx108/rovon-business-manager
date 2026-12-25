"use client";

import { useMemo, useState } from "react";
import { Check, Copy, Send, Trash2, X } from "lucide-react";
import {
  totals,
  type DocumentType,
  type SendChannel,
  type SendLogEntry,
  type TradeData,
} from "@/lib/trade-documents/model";

const CHANNEL_LABELS: Record<SendChannel, string> = {
  whatsapp: "WhatsApp",
  email: "Email",
  wechat: "微信",
  other: "其他",
};

function buildShareSummary(
  type: DocumentType,
  documentNo: string,
  documentDate: string,
  data: TradeData,
) {
  let sum: ReturnType<typeof totals> | null = null;
  try {
    sum = totals(data);
  } catch {
    sum = null;
  }
  const buyerGreeting = data.buyer.contact || data.buyer.name || "there";
  const docLabel =
    type === "pi"
      ? "Proforma Invoice (PI)"
      : type === "ci"
        ? "Commercial Invoice (CI)"
        : "Packing List";
  const lines: string[] = [
    `Hi ${buyerGreeting},`,
    "",
    `Please find attached our ${docLabel}${documentNo ? ` (${documentNo})` : ""}:`,
    `- Date: ${documentDate || "—"}`,
  ];

  if (type === "packing") {
    lines.push(
      `- Total Qty: ${sum?.quantity ?? 0} pcs`,
      `- Total Cartons: ${sum?.cartons ?? 0} ctns`,
      `- Total Gross / Net Weight: ${sum?.gross ?? "0"} kg / ${sum?.net ?? "0"} kg`,
      `- Total Volume: ${sum?.cbm ?? "0"} CBM`,
    );
    if (data.departure || data.destination) {
      lines.push(`- Route: ${data.departure || "—"} -> ${data.destination || "—"}`);
    }
  } else {
    const amountText = sum
      ? Number(sum.amount).toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      : "0.00";
    lines.push(
      `- Items: ${data.items.length} style(s), ${sum?.quantity ?? 0} pcs`,
      `- Total Amount: ${data.currency} ${amountText}`,
      `- Terms: ${[data.incoterm, data.fob_city, data.payment_terms, data.payment_method].filter(Boolean).join(" / ")}`,
    );
    if (type === "pi" && data.valid_until) {
      lines.push(`- Valid Until: ${data.valid_until}`);
    }
    if (data.bank_override) {
      lines.push("", "Bank Details:", data.bank_override);
    } else if (data.bank.bank_name || data.bank.account_no) {
      lines.push(
        "",
        "Bank Details:",
        ...(data.bank.bank_name ? [`Bank: ${data.bank.bank_name}`] : []),
        ...(data.bank.account_name ? [`Account Name: ${data.bank.account_name}`] : []),
        ...(data.bank.account_no ? [`Account No.: ${data.bank.account_no}`] : []),
        ...(data.bank.swift ? [`SWIFT/Code: ${data.bank.swift}`] : []),
      );
    }
  }

  lines.push(
    "",
    "Please review and let us know if anything needs adjustment.",
    `Best regards,`,
    data.seller.contact || data.seller.name,
  );
  return lines.join("\n");
}

export function TradeDocumentSendPanel({
  type,
  documentNo,
  documentDate,
  currentVersion,
  data,
  disabled,
  onAddLog,
  onRemoveLog,
  onClose,
}: {
  type: DocumentType;
  documentNo: string;
  documentDate: string;
  currentVersion: number;
  data: TradeData;
  disabled: boolean;
  onAddLog: (entry: SendLogEntry) => void;
  onRemoveLog: (id: string) => void;
  onClose: () => void;
}) {
  const [channel, setChannel] = useState<SendChannel>("whatsapp");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);

  const summaryText = useMemo(
    () => buildShareSummary(type, documentNo, documentDate, data),
    [type, documentNo, documentDate, data],
  );

  const logs = data.send_logs ?? [];

  async function copySummary(alsoLog: boolean) {
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* Clipboard may be unavailable in restricted contexts. */
    }
    if (alsoLog && !disabled) {
      onAddLog({
        id: crypto.randomUUID(),
        sent_at: new Date().toISOString(),
        channel,
        version: currentVersion,
        recipient: data.buyer.contact || data.buyer.name || "",
        note: note.trim(),
      });
      setNote("");
    }
  }

  return (
    <section className="rounded-2xl border border-blue-200/90 bg-gradient-to-br from-blue-50/60 via-white to-white p-3.5 shadow-sm">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Send className="size-3.5 text-blue-700" />
          <h3 className="text-xs font-semibold text-slate-900">发客摘要与外发留痕</h3>
          <span className="text-[11px] text-slate-500">
            一键复制英文消息发 WhatsApp / 邮件，并记录发送版本
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭发客摘要面板"
          className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="space-y-2">
          <textarea
            readOnly
            rows={7}
            aria-label="英文发客摘要"
            value={summaryText}
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-mono text-[11px] leading-4.5 text-slate-700 focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="外发渠道"
              disabled={disabled}
              value={channel}
              onChange={(e) => setChannel(e.target.value as SendChannel)}
              className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-700"
            >
              {Object.entries(CHANNEL_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <input
              type="text"
              disabled={disabled}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="备注（如：已发正式版、等付定金）"
              className="h-8 min-w-[140px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void copySummary(false)}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
              {copied ? "已复制" : "仅复制"}
            </button>
            {!disabled ? (
              <button
                type="button"
                onClick={() => void copySummary(true)}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-[#0f274a] px-3 text-xs font-semibold text-white hover:bg-[#16365f]"
              >
                <Send className="size-3" />
                复制并记一笔
              </button>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col rounded-xl border border-slate-200/80 bg-white p-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-600">
            <span>外发记录（{logs.length}）</span>
            <span className="font-normal text-slate-400">随单据一起保存</span>
          </div>
          {logs.length ? (
            <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto text-xs">
              {logs.map((entry) => (
                <div key={entry.id} className="flex items-start justify-between gap-2 py-1.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                        {CHANNEL_LABELS[entry.channel]}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                        {entry.version > 0 ? `v${entry.version}` : "草稿"}
                      </span>
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {new Date(entry.sent_at).toLocaleString("zh-CN", {
                          timeZone: "Asia/Hong_Kong",
                          month: "2-digit",
                          day: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    {entry.note || entry.recipient ? (
                      <div className="mt-0.5 truncate text-[11px] text-slate-600">
                        {[entry.recipient, entry.note].filter(Boolean).join(" · ")}
                      </div>
                    ) : null}
                  </div>
                  {!disabled ? (
                    <button
                      type="button"
                      onClick={() => onRemoveLog(entry.id)}
                      title="删除记录"
                      className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center py-6 text-center text-xs text-slate-400">
              暂无外发记录，点击「复制并记一笔」即可留痕
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
