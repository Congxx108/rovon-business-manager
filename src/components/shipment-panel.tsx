import Link from "next/link";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { hongKongToday } from "@/lib/followups";
import { computeOrderBalance } from "@/lib/payment";
import { isPendingShippingStatus } from "@/lib/shipping";
import { shippable, type Shipment } from "@/lib/shipments";
import type { Order, OrderItem } from "@/lib/types";
import { Field, MutationForm } from "./fulfillment-form";
import { ShipmentCreateForm } from "./shipment-create-form";
import { Badge } from "./ui";

function BatchCard({ batch: b, order }: { batch: Shipment; order: Order }) {
  const active = b.status === "confirmed";
  const link = `/trade-documents/new?order=${order.id}&shipment=${b.id}&type=`;
  const totalQty = b.shipment_items.reduce((n, l) => n + l.shipped_qty, 0);
  return (
    <article
      className={`mt-3 rounded-xl border p-4 ${
        active ? "border-slate-200 bg-white" : "border-slate-200/70 bg-slate-50/70 opacity-80"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="font-mono text-sm text-slate-950">{b.batch_no}</strong>
          <Badge tone={!active ? "danger" : b.is_legacy_opening ? "warning" : "info"}>
            {!active ? "已冲销" : b.is_legacy_opening ? "历史期初" : "实发批次"}
          </Badge>
          <span className="text-xs font-semibold text-slate-700 tabular-nums">{totalQty} 件</span>
        </div>
        {active && !b.is_legacy_opening && !order.is_refund_or_cancelled ? (
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <Link
              href={link + "ci"}
              className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-blue-700 transition hover:bg-blue-100"
            >
              生成本批 CI
            </Link>
            <Link
              href={link + "packing"}
              className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-blue-700 transition hover:bg-blue-100"
            >
              生成本批装箱单 PL
            </Link>
          </div>
        ) : null}
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {b.shipment_items.map((l) => (
          <span
            key={l.order_item_id || l.style_code}
            className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 tabular-nums"
          >
            {l.style_code} × {l.shipped_qty}
          </span>
        ))}
      </div>

      <p className="mt-2 text-xs text-slate-600">
        {[
          b.shipped_date || "日期待核",
          b.shipping_method,
          b.shipping_company,
          b.tracking_no,
          b.container_no ? `柜号 ${b.container_no}` : null,
          b.warehouse_snapshot,
          b.cartons ? `${b.cartons} 箱` : null,
          b.gross_weight_kg ? `${b.gross_weight_kg} kg` : null,
          b.cbm ? `${b.cbm} m³` : null,
          b.shipping_remark,
          b.confirmed_by,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>

      {(b.attachment_id || b.trade_documents.length > 0) ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          {b.attachment_id ? (
            <a
              className="font-medium text-blue-700 underline underline-offset-2"
              target="_blank"
              rel="noreferrer"
              href={`/api/orders/${order.id}/attachments?view=${b.attachment_id}`}
            >
              查看物流底单
            </a>
          ) : null}
          {b.trade_documents.map((d) => (
            <Link
              key={d.id}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-blue-800 hover:bg-blue-50"
              href={`/trade-documents/${d.id}`}
            >
              {d.document_no}
              {d.status === "void" ? "（已作废）" : ""}
            </Link>
          ))}
        </div>
      ) : null}

      {b.override_by ? (
        <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
          未结清例外放行 · {b.override_by} · {b.override_at?.slice(0, 10)} · {b.override_reason}
        </p>
      ) : null}

      {active ? (
        <details className="mt-2.5">
          <summary className="cursor-pointer text-xs font-medium text-rose-700">冲销误录批次</summary>
          <MutationForm action="voidShipment" label="确认冲销并恢复数量">
            <input type="hidden" name="order_id" value={order.id} />
            <input type="hidden" name="shipment_id" value={b.id} />
            <Field title="冲销原因" name="reason" required />
            <label className="flex items-center gap-2 self-center text-xs text-slate-700">
              <input name="ack" type="checkbox" required className="h-4 w-4 rounded border-slate-300" />
              {b.is_legacy_opening ? "期初录入有误，冲销后需重新核对" : "已核实本批实际未发出"}
            </label>
          </MutationForm>
        </details>
      ) : (
        <p className="mt-2 text-xs text-rose-700">
          已冲销 · {b.voided_by} · {b.voided_at?.slice(0, 10)} · {b.void_reason}
        </p>
      )}
    </article>
  );
}

export async function ShipmentPanel({ order: o, items }: { order: Order; items: OrderItem[] }) {
  if (o.legacy_partial_needs_reconcile === undefined) return null;
  const db = getSupabaseAdminClient();
  const opening = o.legacy_partial_needs_reconcile;
  const { balanceRmb: balance, dueLabel } = computeOrderBalance(o);
  const pending = isPendingShippingStatus(o.shipping_status) && !o.is_refund_or_cancelled;
  const [res, files, custRes] = await Promise.all([
    db
      .from("order_shipments")
      .select("*,shipment_items(style_code,order_item_id,shipped_qty),trade_documents(id,document_no,status)")
      .eq("order_id", o.id)
      .order("confirmed_at", { ascending: false }),
    pending
      ? db.from("order_attachments").select("id,file_name").eq("order_id", o.id).eq("category", "物流底单")
      : null,
    pending && o.customer_id
      ? db.from("customers").select("shipping_warehouse").eq("id", o.customer_id).maybeSingle()
      : null,
  ]);
  if (res.error) return <p role="alert" className="text-sm text-rose-700">发货批次读取失败，请检查数据库迁移或刷新重试。</p>;
  const batches = res.data as Shipment[];
  const sent = items.reduce((n, i) => n + (i.shipped_qty ?? 0), 0);
  const ready = items.reduce((n, i) => n + shippable(i), 0);
  const defaultWarehouse = String(custRes?.data?.shipping_warehouse ?? "").trim();

  return (
    <section id="shipments" className="ui-panel scroll-mt-16 p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold text-slate-950">分批出货与批次单据</h2>
          {opening ? (
            <Badge tone="danger">历史已发数量待核对</Badge>
          ) : (
            <Badge tone={sent >= o.quantity ? "success" : sent > 0 ? "info" : "neutral"}>
              已发 {sent} / {o.quantity} 件 · 欠发 {Math.max(0, o.quantity - sent)} 件 · 本批可发 {ready} 件
            </Badge>
          )}
        </div>
      </div>

      {pending ? (
        <details className="mt-3" open={opening || o.shipping_status === "部分发货" || batches.length === 0}>
          <summary className="cursor-pointer text-sm font-semibold text-blue-700">
            {opening ? "逐款核对历史已发数" : "+ 登记新出货批次"}
          </summary>
          <ShipmentCreateForm
            key={o.updated_at}
            order={o}
            items={items}
            opening={opening}
            balance={balance}
            dueLabel={dueLabel}
            defaultDate={hongKongToday()}
            defaultWarehouse={defaultWarehouse}
            initialAttachments={(files?.data ?? []) as { id: string; file_name: string }[]}
            initialUseOrderLogistics={sent === 0}
          />
        </details>
      ) : batches.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">当前订单暂无分批出货记录。</p>
      ) : null}

      {batches.map((b) => (
        <BatchCard key={b.id} batch={b} order={o} />
      ))}
    </section>
  );
}
