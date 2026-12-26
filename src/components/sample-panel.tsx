"use client";
import {WaTemplatePicker} from "./wa-template-picker";
import Link from "next/link";
import { useState } from "react";
import { entries, type Sample } from "@/lib/samples";
import { formatRmb } from "@/lib/format";
import { MutationForm, Field } from "./fulfillment-form";
import { SampleForm, type Option } from "./sample-form";
import { inputClassName } from "./ui";

type Target = { id: string; order_no: string };
function Ledger({ sample: s, orders }: { sample: Sample; orders: Target[] }) {
  const [kind, setKind] = useState("receipt");
  const offset = kind === "order_offset" || kind === "quote_discount";
  return (
    <div className="mt-3 space-y-2">
      <p>
        应收样费 {formatRmb(s.sample_fee_rmb)} · 净收 {formatRmb(s.net)} · 已占用 {formatRmb(s.used)} · 上限{" "}
        {formatRmb(s.deductible_limit_rmb)} · 快递费 {formatRmb(s.express_fee_rmb)}
      </p>
      {s.status === "已取消" && s.net > s.used && (
        <p className="text-amber-800">已归档，仍有未核销样费，请核对退款约定。</p>
      )}
      {s.credits.map((e) => (
        <div key={e.id} className="border-t pt-2">
          {e.created_at.slice(0, 10)} · {entries[e.entry_type]} {formatRmb(e.amount_rmb)}　{e.order_no}　
          {e.remark}　{e.recorded_by}
          {e.cancelled && e.entry_type !== "reversal" && !s.credits.some((a) => a.reversal_of === e.id) && (
            <MutationForm label="取消单 · 确认释放额度" action="credit">
              <input type="hidden" name="id" value={s.id} />
              <input type="hidden" name="customer_id" value={s.customer_id} />
              <input type="hidden" name="entry_type" value="reversal" />
              <input type="hidden" name="reversal_of" value={e.id} />
              <input type="hidden" name="target_order_id" value={e.target_order_id} />
              <input type="hidden" name="amount_rmb" value={e.amount_rmb} />
              <Field name="remark" title="释放原因" required />
            </MutationForm>
          )}
        </div>
      ))}
      <MutationForm action="credit" label="登记流水">
        <input type="hidden" name="id" value={s.id} />
        <input type="hidden" name="customer_id" value={s.customer_id} />
        <label>
          业务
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
          <label>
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
        {offset && (
          <p className="col-span-full text-amber-800">
            {kind === "quote_discount" ? "仅占用额度，不再减少应收。" : "减少订单应收，不增加现金实收。"}
          </p>
        )}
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
}: {
  customer: string;
  rows: Sample[];
  pi: Option[];
  orders: Target[];
  expanded?: boolean;
}) {
  const [editing, setEditing] = useState("");
  const done = () => setEditing("");
  return (
    <section className="space-y-3 text-sm text-slate-700">
      <button
        className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white"
        onClick={() => setEditing(editing ? "" : "new")}
      >
        {editing ? "收起编辑" : "新增样品"}
      </button>
      {editing === "new" && <SampleForm customer={customer} pi={pi} done={done} />}
      {rows.map((s) => {
        const query = "?customer=" + customer + "&sample=" + s.id;
        return (
          <article key={s.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>
                {s.sample_no || "历史样品"} · {s.sku_summary}　V{s.revisions[0]?.revision_no ?? 1}　{s.status}
              </strong>
              <div className="flex gap-3 text-blue-700">
                <button onClick={() => setEditing(s.id)}>编辑 / 寄出</button>
                {!!s.revisions.length && <button onClick={() => setEditing("next" + s.id)}>新增改版</button>}
              </div>
            </div>
            <p className="my-2 text-slate-600">
              {s.quantity} 件　{s.promised_ship_date && "承诺寄样 " + s.promised_ship_date}　{s.courier}{" "}
              {s.tracking_no}　{s.fee_status} · 可抵 {formatRmb(s.available)}
            </p>
            {s.revisions[0] && <WaTemplatePicker key={s.id+s.revisions[0].revision_no} context={{}} triggerLabel="WhatsApp 样品确认摘要"
              confirmation={["Sample confirmation | "+s.sample_no+" V"+s.revisions[0].revision_no,
                s.sku_summary+" | "+s.quantity+" pcs",s.catalog_snapshot?.specification,s.revisions[0].changes_summary,
                "Please review this sample version and reply APPROVED or list the changes needed."].filter(Boolean).join("\n")}/>}
            {editing.endsWith(s.id) && (
              <SampleForm
                key={editing}
                customer={customer}
                sample={s}
                next={editing !== s.id}
                pi={pi}
                done={done}
              />
            )}
            {s.status === "确认满意" && s.revisions[0]?.status === "确认满意" && (
              <div className="my-2 flex gap-4 font-semibold text-blue-700">
                <Link href={"/trade-documents/new" + query}>生成大货 PI</Link>
                <Link href={"/orders/new" + query}>转正式大货订单</Link>
              </div>
            )}
            <details open={expanded}>
              <summary className="cursor-pointer py-2 font-semibold">改版记录与私有附件</summary>
              {s.revisions.map((r) => (
                <div key={r.id} className="border-t py-2">
                  <p>
                    V{r.revision_no} · {r.status}　{r.changes_summary}　{r.factory_name} {r.completed_date}
                  </p>
                  <p>
                    {r.courier} {r.tracking_no} {r.shipped_date} {r.received_date}　{r.customer_feedback}　
                    {r.confirmed_evidence}
                  </p>
                  {r.attachments.map((file, i) => (
                    <a
                      className="mr-3 text-blue-700"
                      key={file}
                      href={"/api/samples?revision=" + r.id + "&file=" + i}
                    >
                      下载 {file.split("/").pop()?.slice(37)}
                    </a>
                  ))}
                  <MutationForm action="upload" label="上传私有附件">
                    <input type="hidden" name="revision" value={r.id} />
                    <label className="col-span-full">
                      样图、Logo、确认图或水单（JPG / PNG / PDF，4 MB 内）
                      <input
                        className="block"
                        type="file"
                        name="file"
                        required
                        accept="image/png,image/jpeg,application/pdf"
                      />
                    </label>
                  </MutationForm>
                </div>
              ))}
            </details>
            <details open={expanded}>
              <summary className="cursor-pointer py-2 font-semibold">样费台账与抵扣</summary>
              <Ledger sample={s} orders={orders} />
            </details>
          </article>
        );
      })}
    </section>
  );
}
