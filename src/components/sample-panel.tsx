"use client";

import Link from "next/link";
import { useState } from "react";
import { Copy, Check, FileText, Plus } from "lucide-react";
import { WaTemplatePicker } from "./wa-template-picker";
import { entries, type Sample } from "@/lib/samples";
import { sampleStatusTone } from "@/lib/crm-timeline";
import { formatRmb } from "@/lib/format";
import { MutationForm, Field } from "./fulfillment-form";
import { SampleForm, type Option, type SampleDraftPrefill } from "./sample-form";
import { Badge, Button, inputClassName } from "./ui";

type Target = { id: string; order_no: string };

function CopyTrackingButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }).catch(() => {});
      }}
      className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
      title={`复制单号：${value}`}
    >
      <span>{value}</span>
      {copied ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3 text-slate-400" />}
    </button>
  );
}

function Ledger({ sample: s, orders }: { sample: Sample; orders: Target[] }) {
  const [kind, setKind] = useState("receipt");
  const offset = kind === "order_offset" || kind === "quote_discount";
  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-700 tabular-nums">
        <span>应收样费 <strong>{formatRmb(s.sample_fee_rmb)}</strong></span>
        <span>·</span>
        <span>净实收 <strong className="text-emerald-700">{formatRmb(s.net)}</strong></span>
        <span>·</span>
        <span>已占用 <strong>{formatRmb(s.used)}</strong></span>
        <span>·</span>
        <span>可抵上限 <strong>{formatRmb(s.deductible_limit_rmb)}</strong></span>
        <span>·</span>
        <span>快递费 <strong>{formatRmb(s.express_fee_rmb)}</strong></span>
      </div>
      {s.status === "已取消" && s.net > s.used ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          该样品已取消，仍有未核销样费 {formatRmb(s.net - s.used)}，请核对是否需要退还样费。
        </p>
      ) : null}
      {s.credits.length > 0 ? (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
          {s.credits.map((e) => {
            const canReverse =
              (e.entry_type === "order_offset" || e.entry_type === "quote_discount") &&
              (e.cancelled || !["已发货", "部分发货"].includes(e.shipping_status ?? "")) &&
              !s.credits.some((a) => a.reversal_of === e.id);
            return (
              <div key={e.id} className="px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-slate-500 tabular-nums">{e.created_at.slice(0, 10)}</span>
                    <Badge tone={e.entry_type === "receipt" ? "success" : e.entry_type === "refund" ? "warning" : "info"}>
                      {entries[e.entry_type]}
                    </Badge>
                    <strong className="text-slate-900 tabular-nums">{formatRmb(e.amount_rmb)}</strong>
                    {e.order_no ? <span className="font-mono text-slate-600">{e.order_no}</span> : null}
                    {e.remark ? <span className="text-slate-600">· {e.remark}</span> : null}
                  </div>
                  <span className="text-slate-400">{e.recorded_by}</span>
                </div>
                {canReverse ? (
                  <details className="mt-2">
                    <summary className="cursor-pointer font-medium text-rose-700">
                      {e.cancelled ? "取消单 · 释放抵扣额度" : "误录冲正 · 释放抵扣额度"}
                    </summary>
                    <MutationForm label="确认释放额度" action="credit">
                      <input type="hidden" name="id" value={s.id} />
                      <input type="hidden" name="customer_id" value={s.customer_id} />
                      <input type="hidden" name="entry_type" value="reversal" />
                      <input type="hidden" name="reversal_of" value={e.id} />
                      <input type="hidden" name="target_order_id" value={e.target_order_id} />
                      <input type="hidden" name="amount_rmb" value={e.amount_rmb} />
                      <Field name="remark" title="释放/冲正原因" required />
                    </MutationForm>
                  </details>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      <MutationForm action="credit" label="登记样费流水">
        <input type="hidden" name="id" value={s.id} />
        <input type="hidden" name="customer_id" value={s.customer_id} />
        <label className="block text-xs font-medium text-slate-700">
          业务类型
          <select
            className={inputClassName}
            name="entry_type"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            {Object.entries(entries)
              .filter(([k]) => k !== "reversal")
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </select>
        </label>
        <Field title="折合人民币 ¥" type="number" name="amount_rmb" required />
        {offset ? (
          <label className="block text-xs font-medium text-slate-700">
            同客户大货订单
            <select className={inputClassName} name="target_order_id" required>
              <option value="">选择订单</option>
              {orders.map((o) => (
                <option value={o.id} key={o.id}>
                  {o.order_no}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <Field name="currency" title="币种" value={s.fee_currency} />
            <Field name="foreign_amount" type="number" title="原币金额" />
          </>
        )}
        <Field name="remark" title="流水备注" />
        {offset ? (
          <p className="col-span-full text-xs text-amber-800">
            {kind === "quote_discount" ? "仅占用样费抵扣额度，不再减少订单应收。" : "直接冲减目标订单应收余额，不增加现金实收。"}
          </p>
        ) : null}
      </MutationForm>
    </div>
  );
}

export function SamplePanel({
  customer,
  rows,
  pi,
  orders,
  expanded = false,
  initialPrefill,
}: {
  customer: string;
  rows: Sample[];
  pi: Option[];
  orders: Target[];
  expanded?: boolean;
  initialPrefill?: SampleDraftPrefill | null;
}) {
  const [editing, setEditing] = useState(initialPrefill ? "new" : "");
  const done = () => setEditing("");

  return (
    <section className="space-y-3 text-sm text-slate-700">
      <div className="flex items-center justify-between gap-2">
        <Button type="button" onClick={() => setEditing(editing ? "" : "new")}>
          <Plus className="mr-1 size-4" />
          {editing ? "收起编辑" : "新增样品"}
        </Button>
      </div>

      {editing === "new" ? <SampleForm customer={customer} pi={pi} prefill={initialPrefill} done={done} /> : null}

      {rows.map((s) => {
        const query = `?customer=${customer}&sample=${s.id}`;
        const latestRev = s.revisions[0];
        const feeTone =
          s.fee_status === "待收样费"
            ? "warning"
            : s.fee_status === "已收样费" || s.fee_status === "已抵扣货款"
              ? "success"
              : "neutral";

        return (
          <article key={s.id} className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-slate-500">
                  {s.sample_no || "历史样品"}
                </span>
                <strong className="text-sm font-semibold text-slate-950">{s.sku_summary}</strong>
                <Badge tone="neutral">V{latestRev?.revision_no ?? 1}</Badge>
                <Badge tone={sampleStatusTone(s.status)}>{s.status}</Badge>
                <Badge tone={feeTone}>
                  {s.fee_status}
                  {Number(s.available) > 0 ? ` · 可抵 ${formatRmb(s.available)}` : ""}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditing(editing === s.id ? "" : s.id)}
                  className="inline-flex h-7 cursor-pointer items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                >
                  编辑 / 寄出
                </button>
                {s.revisions.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setEditing(editing === "next" + s.id ? "" : "next" + s.id)}
                    className="inline-flex h-7 cursor-pointer items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                  >
                    新增改版
                  </button>
                ) : null}
                {s.status !== "已取消" ? (
                  <Link
                    href={`/trade-documents/new${query}&type=pi&purpose=sample`}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                  >
                    <FileText className="size-3" />
                    样品 PI
                  </Link>
                ) : null}
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
              <span className="tabular-nums">{s.quantity} 件</span>
              {s.promised_ship_date ? <span>承诺寄样 {s.promised_ship_date}</span> : null}
              {s.courier ? <span>{s.courier}</span> : null}
              {s.tracking_no ? <CopyTrackingButton value={s.tracking_no} /> : null}
              {latestRev?.factory_name ? <span>打样厂：{latestRev.factory_name}</span> : null}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {latestRev ? (
                <WaTemplatePicker
                  key={s.id + latestRev.revision_no}
                  contact={s.customer_contact ?? undefined}
                  context={{
                    customerName: s.customer_name,
                    country: s.country,
                  }}
                  triggerLabel="WhatsApp 样品确认摘要"
                  confirmation={[
                    `Sample confirmation | ${s.sample_no} V${latestRev.revision_no}`,
                    `${s.sku_summary} | ${s.quantity} pcs`,
                    s.catalog_snapshot?.specification,
                    latestRev.changes_summary,
                    "Please review this sample version and reply APPROVED or list the changes needed.",
                  ]
                    .filter(Boolean)
                    .join("\n")}
                />
              ) : null}

              {s.status === "确认满意" && latestRev?.status === "确认满意" ? (
                <>
                  <Link
                    href={`/trade-documents/new${query}`}
                    className="inline-flex h-8 items-center rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
                  >
                    生成大货 PI →
                  </Link>
                  <Link
                    href={`/orders/new${query}`}
                    className="inline-flex h-8 items-center rounded-lg bg-[#0f274a] px-3 text-xs font-semibold text-white transition hover:bg-[#193a6b]"
                  >
                    转正式大货订单 →
                  </Link>
                </>
              ) : null}
            </div>

            {editing.endsWith(s.id) ? (
              <SampleForm
                key={editing}
                customer={customer}
                sample={s}
                next={editing !== s.id}
                pi={pi}
                done={done}
              />
            ) : null}

            <details open={expanded} className="mt-3 rounded-xl border border-slate-100 bg-slate-50/60 px-3.5 py-2">
              <summary className="cursor-pointer py-1 text-xs font-semibold text-slate-700">
                改版记录与私有附件（{s.revisions.length} 版）
              </summary>
              <div className="mt-2 space-y-2.5">
                {s.revisions.map((r) => (
                  <div key={r.id} className="rounded-xl border border-slate-200/80 bg-white p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="neutral">V{r.revision_no}</Badge>
                      <Badge tone={sampleStatusTone(r.status)}>{r.status}</Badge>
                      {r.factory_name ? <span className="text-slate-600">{r.factory_name}</span> : null}
                      {r.completed_date ? <span className="text-slate-500">完工 {r.completed_date}</span> : null}
                    </div>
                    {r.changes_summary ? <p className="mt-1.5 text-slate-800">{r.changes_summary}</p> : null}
                    {(r.courier || r.tracking_no || r.shipped_date || r.received_date) ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-slate-500">
                        {r.courier ? <span>{r.courier}</span> : null}
                        {r.tracking_no ? <CopyTrackingButton value={r.tracking_no} /> : null}
                        {r.shipped_date ? <span>寄出 {r.shipped_date}</span> : null}
                        {r.received_date ? <span>签收 {r.received_date}</span> : null}
                      </div>
                    ) : null}
                    {r.customer_feedback ? (
                      <p className="mt-1 text-slate-600">客户反馈：{r.customer_feedback}</p>
                    ) : null}
                    {r.confirmed_evidence ? (
                      <p className="mt-1 text-emerald-700">确认依据：{r.confirmed_evidence}</p>
                    ) : null}
                    {r.attachments.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {r.attachments.map((file, i) => (
                          <a
                            className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-medium text-blue-700 hover:bg-blue-100"
                            key={file}
                            href={`/api/samples?revision=${r.id}&file=${i}`}
                          >
                            下载 {file.split("/").pop()?.slice(37)}
                          </a>
                        ))}
                      </div>
                    ) : null}
                    <MutationForm action="upload" label="上传私有附件">
                      <input type="hidden" name="revision" value={r.id} />
                      <label className="col-span-full block text-xs font-medium text-slate-700">
                        样图、Logo、确认图或水单（JPG / PNG / PDF，4 MB 内）
                        <input
                          className="mt-1 block text-xs"
                          type="file"
                          name="file"
                          required
                          accept="image/png,image/jpeg,application/pdf"
                        />
                      </label>
                    </MutationForm>
                  </div>
                ))}
              </div>
            </details>

            <details open={expanded} className="mt-2 rounded-xl border border-slate-100 bg-slate-50/60 px-3.5 py-2">
              <summary className="cursor-pointer py-1 text-xs font-semibold text-slate-700">
                样费台账与抵扣（{s.credits.length} 笔流水）
              </summary>
              <Ledger sample={s} orders={orders} />
            </details>
          </article>
        );
      })}
    </section>
  );
}
