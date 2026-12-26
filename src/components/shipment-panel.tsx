import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { formatRmb } from "@/lib/format";
import { hongKongToday } from "@/lib/followups";
import { computeOrderBalance } from "@/lib/payment";
import { SHIPPING_METHODS, isPendingShippingStatus } from "@/lib/shipping";
import { shippable, type Shipment } from "@/lib/shipments";
import type { Order, OrderItem } from "@/lib/types";
import { Field, MutationForm } from "./fulfillment-form";
import { inputClassName } from "./ui";

function BatchCard({ batch: b, order }: { batch: Shipment; order: Order }) {
  const active = b.status === "confirmed";
  const link = "/trade-documents/new?order=" + order.id + "&shipment=" + b.id + "&type=";
  return (
    <article className="mt-3 rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap justify-between gap-3">
        <strong>
          {b.batch_no}　{b.is_legacy_opening ? "历史期初" : "实发"} ·{" "}
          {b.shipment_items.reduce((n, l) => n + l.shipped_qty, 0)} 件
        </strong>
        {active && !b.is_legacy_opening && !order.is_refund_or_cancelled && (
          <div className="flex gap-4 text-blue-800">
            <Link href={link + "ci"}>生成本批 CI</Link>
            <Link href={link + "packing"}>生成本批装箱单 PL</Link>
          </div>
        )}
      </div>
      <p className="mt-2">{b.shipment_items.map((l) => l.style_code + " × " + l.shipped_qty).join("　")}</p>
      <p className="mt-1 text-slate-600">
        {[
          b.shipped_date || "日期待核",
          b.shipping_method,
          b.shipping_company,
          b.tracking_no,
          b.container_no,
          b.warehouse_snapshot,
          b.cartons && b.cartons + " 箱",
          b.gross_weight_kg && b.gross_weight_kg + " kg",
          b.cbm && b.cbm + " m³",
          b.shipping_remark,
          b.confirmed_by,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {b.attachment_id && (
        <a
          className="text-blue-700"
          target="_blank"
          rel="noreferrer"
          href={"/api/orders/" + order.id + "/attachments?view=" + b.attachment_id}
        >
          查看物流底单
        </a>
      )}
      {b.trade_documents.map((d) => (
        <Link key={d.id} className="ml-2 text-blue-800" href={"/trade-documents/" + d.id}>
          {d.document_no}
          {d.status === "void" ? "（已作废）" : ""}
        </Link>
      ))}
      {b.override_by && (
        <p className="mt-1 text-rose-700">
          老板特批 · {b.override_by} · {b.override_at?.slice(0, 10)} · {b.override_reason}
        </p>
      )}
      {active ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-rose-700">冲销误录批次</summary>
          <MutationForm action="voidShipment" label="确认冲销并恢复数量">
            <input type="hidden" name="order_id" value={order.id} />
            <input type="hidden" name="shipment_id" value={b.id} />
            <Field title="冲销原因" name="reason" required />
            <label className="self-center">
              <input name="ack" type="checkbox" required />{" "}
              {b.is_legacy_opening ? "期初录入有误，冲销后需重新核对" : "已核实本批实际未发出"}
            </label>
          </MutationForm>
        </details>
      ) : (
        <p className="mt-2 text-rose-700">
          已冲销 · {b.voided_by} · {b.voided_at?.slice(0, 10)} · {b.void_reason}
        </p>
      )}
    </article>
  );
}

export async function ShipmentPanel({ order: o, items }: { order: Order; items: OrderItem[] }) {
  if (o.legacy_partial_needs_reconcile === undefined) return null;
  const db = getSupabaseAdminClient();
  const user = await requireUser();
  const opening = o.legacy_partial_needs_reconcile;
  const { balanceRmb: balance, dueLabel } = computeOrderBalance(o);
  const pending = isPendingShippingStatus(o.shipping_status) && !o.is_refund_or_cancelled;
  const [res, role, files] = await Promise.all([
    db
      .from("order_shipments")
      .select("*,shipment_items(style_code,order_item_id,shipped_qty),trade_documents(id,document_no,status)")
      .eq("order_id", o.id)
      .order("confirmed_at", { ascending: false }),
    pending && balance > 0 && user.email
      ? db.from("staff_roles").select("role").eq("email", user.email.trim().toLowerCase()).maybeSingle()
      : null,
    pending
      ? db.from("order_attachments").select("id,file_name").eq("order_id", o.id).eq("category", "物流底单")
      : null,
  ]);
  if (res.error) return <p role="alert">发货批次读取失败，请检查数据库迁移或刷新重试。</p>;
  const batches = res.data as Shipment[];
  const sent = items.reduce((n, i) => n + (i.shipped_qty ?? 0), 0);
  const ready = items.reduce((n, i) => n + shippable(i), 0);
  const allowed = opening || !balance || role?.data?.role === "owner";
  if (!pending && !batches.length) return null;
  const initial = sent === 0;
  return (
    <section id="shipments" className="ui-panel my-4 scroll-mt-16 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">分批出货与单据</h2>
        {opening ? (
          <strong className="text-rose-700">历史已发数量待核对</strong>
        ) : (
          <strong>
            已发 {sent} / {o.quantity} 件　欠发 {o.quantity - sent} 件　可用 {ready} 件
          </strong>
        )}
      </div>
      {pending && (
        <details className="mt-3" open={opening || o.shipping_status === "部分发货"}>
          <summary className="cursor-pointer font-medium text-blue-800">
            {opening ? "逐款核对历史已发数" : "登记本批出货"}
          </summary>
          {opening && (
            <p className="mt-2 text-rose-700">
              只登记升级前已经发出的数量。逐款核实后填写，未发填 0。核对前不计算可发余量。
            </p>
          )}
          {!allowed ? (
            <p className="mt-3 text-rose-700">
              尚欠 {dueLabel ?? formatRmb(balance)}，请先登记收款。例外须由老板账号确认本批放行。
            </p>
          ) : (
            <MutationForm
              key={o.updated_at}
              action="ship"
              label={opening ? "确认期初已发数量" : "确认本批已发出"}
            >
              <input type="hidden" name="order_id" value={o.id} />
              <input type="hidden" name="expected" value={o.updated_at} />
              {opening && <input type="hidden" name="opening" value="1" />}
              {items.map((i) => (
                <label
                  className="col-span-full flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2"
                  key={i.id}
                >
                  <span>
                    <strong>{i.catalog_snapshot?.orderCode || i.manual_code || i.product_line}</strong>　
                    {i.color_breakdown}　订购 {i.quantity}
                    {!opening && " · 已发 " + (i.shipped_qty ?? 0) + " · 可发 " + shippable(i)}
                  </span>
                  <input
                    className={inputClassName + " max-w-36"}
                    type="number"
                    name={"qty:" + (i.id || "legacy")}
                    min={0}
                    max={opening ? i.quantity : shippable(i)}
                    step={1}
                    required
                    placeholder={opening ? "历史已发数" : "本批实发"}
                    defaultValue={opening ? "" : 0}
                  />
                </label>
              ))}
              <Field
                title={opening ? "历史发货日（如已知）" : "发货日期"}
                name="shipping_date"
                type="date"
                required={!opening}
                value={opening ? o.shipping_date : hongKongToday()}
              />
              <label>
                交付方式
                <select
                  className={inputClassName}
                  name="shipping_method"
                  defaultValue={initial ? (o.shipping_method ?? "") : ""}
                >
                  <option value="">未填写</option>
                  {SHIPPING_METHODS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              <Field
                title="物流 / 货代公司"
                name="shipping_company"
                value={initial ? o.shipping_company : ""}
              />
              <Field title="运单号 / 提单号" name="tracking_no" value={initial ? o.tracking_no : ""} />
              <Field title="收货仓 / 地址快照" name="warehouse_snapshot" />
              <label>
                关联物流底单
                <select className={inputClassName} name="attachment_id">
                  <option value="">可在订单附件中上传后选择</option>
                  {files?.data?.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.file_name}
                    </option>
                  ))}
                </select>
              </label>
              <details className="col-span-full">
                <summary className="cursor-pointer">柜号、箱数、毛重、体积与备注</summary>
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  <Field name="container_no" title="柜号 / 参考号" />
                  {(["cartons", "gross_weight_kg", "cbm"] as const).map((n, i) => (
                    <label key={n}>
                      {["箱数", "毛重 kg", "体积 m³"][i]}
                      <input
                        name={n}
                        className={inputClassName}
                        type="number"
                        min={[1, 0.001, 0.0001][i]}
                        step={[1, 0.001, 0.0001][i]}
                      />
                    </label>
                  ))}
                  <Field name="shipping_remark" title="发货备注" value={initial ? o.shipping_remark : ""} />
                </div>
              </details>
              {!opening && balance > 0 && (
                <>
                  <label className="self-center text-rose-700">
                    <input type="checkbox" name="approve" required /> 老板特批本批放行 · 尚欠{" "}
                    {dueLabel ?? formatRmb(balance)}
                  </label>
                  <Field title="本批放行原因" name="override_reason" required />
                </>
              )}
            </MutationForm>
          )}
        </details>
      )}
      {batches.map((b) => (
        <BatchCard key={b.id} batch={b} order={o} />
      ))}
    </section>
  );
}
