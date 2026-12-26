"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { invalidateSwrPrefixes } from "@/components/swr-provider";
import { Button, inputClassName } from "@/components/ui";
import { formatRmb } from "@/lib/format";
import { uploadOrderAttachment } from "@/lib/order-attachment-upload";
import { SHIPPING_METHODS, SHIPPING_METHOD_OPTIONS } from "@/lib/shipping";
import { shippable } from "@/lib/shipments";
import type { Order, OrderItem } from "@/lib/types";

type AttachmentOption = { id: string; file_name: string };

export function ShipmentCreateForm({
  order,
  items,
  opening,
  balance,
  dueLabel,
  defaultDate,
  defaultWarehouse,
  initialAttachments,
  initialUseOrderLogistics,
}: {
  order: Order;
  items: OrderItem[];
  opening: boolean;
  balance: number;
  dueLabel: string | null;
  defaultDate: string;
  defaultWarehouse: string;
  initialAttachments: AttachmentOption[];
  initialUseOrderLogistics: boolean;
}) {
  const router = useRouter();
  const [qtys, setQtys] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((i) => [i.id || "legacy", opening ? "" : "0"])),
  );
  const [shippingDate, setShippingDate] = useState(opening ? (order.shipping_date ?? "") : defaultDate);
  const [shippingMethod, setShippingMethod] = useState(initialUseOrderLogistics ? (order.shipping_method ?? "") : "");
  const [shippingCompany, setShippingCompany] = useState(initialUseOrderLogistics ? (order.shipping_company ?? "") : "");
  const [trackingNo, setTrackingNo] = useState(initialUseOrderLogistics ? (order.tracking_no ?? "") : "");
  const [warehouse, setWarehouse] = useState(defaultWarehouse);
  const [shippingRemark, setShippingRemark] = useState(initialUseOrderLogistics ? (order.shipping_remark ?? "") : "");
  const [attachments, setAttachments] = useState<AttachmentOption[]>(initialAttachments);
  const [attachmentId, setAttachmentId] = useState("");
  const [ocrConfigured, setOcrConfigured] = useState<boolean | null>(null);
  const [waybillBusy, setWaybillBusy] = useState(false);
  const [waybillNotice, setWaybillNotice] = useState("");
  const [waybillError, setWaybillError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());

  useEffect(() => {
    fetch("/api/ai/ocr-waybill")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => setOcrConfigured(Boolean(json?.configured)))
      .catch(() => setOcrConfigured(false));
  }, []);

  const methodOptions: string[] =
    shippingMethod && !(SHIPPING_METHOD_OPTIONS as readonly string[]).includes(shippingMethod)
      ? [shippingMethod, ...SHIPPING_METHOD_OPTIONS]
      : [...SHIPPING_METHOD_OPTIONS];

  function fillAllShippable() {
    setQtys(
      Object.fromEntries(items.map((i) => [i.id || "legacy", String(opening ? i.quantity : shippable(i))])),
    );
  }

  function clearAllQtys() {
    setQtys(Object.fromEntries(items.map((i) => [i.id || "legacy", "0"])));
  }

  async function handleWaybillUpload(file: File) {
    setWaybillBusy(true);
    setWaybillError("");
    setWaybillNotice("");
    try {
      const uploaded = await uploadOrderAttachment(order.id, file, "物流底单", "分批出货上传的物流底单");
      setAttachments((prev) => [{ id: uploaded.id, file_name: uploaded.file_name }, ...prev]);
      setAttachmentId(uploaded.id);
      setWaybillNotice(`已上传并关联底单：${uploaded.file_name}`);
    } catch (e) {
      setWaybillError(e instanceof Error ? e.message : "底单上传失败");
    } finally {
      setWaybillBusy(false);
    }
  }

  async function handleRecognizeWaybill() {
    if (!attachmentId) return;
    setWaybillBusy(true);
    setWaybillError("");
    try {
      const res = await fetch("/api/ai/ocr-waybill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, attachmentId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "底单识别失败");
      const r = json.result || {};
      if (r.shipping_company) setShippingCompany(r.shipping_company);
      if (r.tracking_no) setTrackingNo(r.tracking_no);
      if (r.shipping_date) setShippingDate(r.shipping_date);
      if (r.shipping_method && (SHIPPING_METHODS as readonly string[]).includes(r.shipping_method)) {
        setShippingMethod(r.shipping_method);
      }
      if (r.shipping_remark && !shippingRemark) setShippingRemark(r.shipping_remark);
      setWaybillNotice("已从物流底单识别单号与物流信息，请核对后提交。");
    } catch (e) {
      setWaybillError(e instanceof Error ? e.message : "底单识别失败");
    } finally {
      setWaybillBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const body = new FormData(e.currentTarget);
    body.set("action", "ship");
    body.set("request_id", requestId);
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const res = await fetch("/api/orders/shipments", { method: "POST", body });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "提交发货批次失败");
      setRequestId(crypto.randomUUID());
      setSaved(true);
      void invalidateSwrPrefixes("/api/orders", "/api/production", "/api/customers");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-3 grid gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3"
    >
      <input type="hidden" name="order_id" value={order.id} />
      <input type="hidden" name="expected" value={order.updated_at} />
      {opening ? <input type="hidden" name="opening" value="1" /> : null}

      <div className="col-span-full flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <span className="text-xs font-semibold text-slate-700">
          {opening ? "逐款填写升级前已发出的历史数量（未发填 0）" : "填写本批实发数量（可一键填满全部可发数）"}
        </span>
        <div className="flex items-center gap-2">
          {!opening ? (
            <button
              type="button"
              onClick={fillAllShippable}
              className="inline-flex h-7 cursor-pointer items-center rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
            >
              一键填满可发数
            </button>
          ) : null}
          <button
            type="button"
            onClick={clearAllQtys}
            className="inline-flex h-7 cursor-pointer items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
          >
            清零
          </button>
        </div>
      </div>

      {items.map((i) => {
        const key = i.id || "legacy";
        const avail = shippable(i);
        return (
          <label
            key={key}
            className="col-span-full flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-3 py-2"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-slate-900">
                  {i.catalog_snapshot?.orderCode || i.manual_code || i.product_line}
                </strong>
                {i.color_breakdown ? (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">{i.color_breakdown}</span>
                ) : null}
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                订购 {i.quantity} 件
                {!opening ? ` · 已发 ${i.shipped_qty ?? 0} 件 · 本批可发 ${avail} 件` : ""}
              </div>
            </div>
            <input
              className={`${inputClassName} max-w-36`}
              type="number"
              name={`qty:${key}`}
              min={0}
              max={opening ? i.quantity : avail}
              step={1}
              required
              placeholder={opening ? "历史已发数" : "本批实发"}
              value={qtys[key] ?? "0"}
              onChange={(e) => setQtys((prev) => ({ ...prev, [key]: e.target.value }))}
            />
          </label>
        );
      })}

      {/* Direct Waybill Upload + AI OCR right inside Shipment Form */}
      <div className="col-span-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-600">
            <span className="font-semibold text-slate-900">
              就地上传物流底单{ocrConfigured ? " / AI 自动识别单号" : ""}
            </span>
            <span className="ml-2 text-slate-500">上传后自动留档并选中，无需跳到底部附件区</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100">
              <span>{waybillBusy ? "处理中…" : "上传底单留档"}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={waybillBusy}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleWaybillUpload(file);
                  e.target.value = "";
                }}
              />
            </label>
            {ocrConfigured && attachmentId ? (
              <Button type="button" variant="secondary" disabled={waybillBusy} onClick={() => void handleRecognizeWaybill()}>
                AI 识别已选底单
              </Button>
            ) : null}
          </div>
        </div>
        {waybillNotice ? <p className="mt-1.5 text-xs text-emerald-700">{waybillNotice}</p> : null}
        {waybillError ? <p className="mt-1.5 text-xs text-rose-700">{waybillError}</p> : null}
      </div>

      <label className="block text-xs font-medium text-slate-700">
        {opening ? "历史发货日（如已知）" : "发货日期"}
        <input
          className={inputClassName}
          type="date"
          name="shipping_date"
          required={!opening}
          value={shippingDate}
          onChange={(e) => setShippingDate(e.target.value)}
        />
      </label>

      <label className="block text-xs font-medium text-slate-700">
        交付方式
        <select
          className={inputClassName}
          name="shipping_method"
          value={shippingMethod}
          onChange={(e) => setShippingMethod(e.target.value)}
        >
          <option value="">未填写</option>
          {methodOptions.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </label>

      <label className="block text-xs font-medium text-slate-700">
        物流 / 货代公司
        <input
          className={inputClassName}
          type="text"
          name="shipping_company"
          value={shippingCompany}
          onChange={(e) => setShippingCompany(e.target.value)}
        />
      </label>

      <label className="block text-xs font-medium text-slate-700">
        运单号 / 提单号
        <input
          className={inputClassName}
          type="text"
          name="tracking_no"
          value={trackingNo}
          onChange={(e) => setTrackingNo(e.target.value)}
        />
      </label>

      <label className="block text-xs font-medium text-slate-700">
        收货仓 / 地址快照
        <input
          className={inputClassName}
          type="text"
          name="warehouse_snapshot"
          placeholder="默认带入客户常用货代仓"
          value={warehouse}
          onChange={(e) => setWarehouse(e.target.value)}
        />
      </label>

      <label className="block text-xs font-medium text-slate-700">
        关联物流底单
        <select
          className={inputClassName}
          name="attachment_id"
          value={attachmentId}
          onChange={(e) => setAttachmentId(e.target.value)}
        >
          <option value="">不关联 / 稍后补充</option>
          {attachments.map((a) => (
            <option key={a.id} value={a.id}>
              {a.file_name}
            </option>
          ))}
        </select>
      </label>

      <details className="col-span-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
        <summary className="cursor-pointer text-xs font-semibold text-slate-700">
          柜号、箱数、毛重、体积与备注（将自动带入本批 CI / 装箱单）
        </summary>
        <div className="mt-2.5 grid gap-3 sm:grid-cols-3">
          <label className="block text-xs font-medium text-slate-700">
            柜号 / 参考号
            <input name="container_no" className={inputClassName} type="text" />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            箱数
            <input name="cartons" className={inputClassName} type="number" min={1} step={1} />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            总毛重 (kg)
            <input name="gross_weight_kg" className={inputClassName} type="number" min={0.001} step={0.001} />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            体积 (m³)
            <input name="cbm" className={inputClassName} type="number" min={0.0001} step={0.0001} />
          </label>
          <label className="block text-xs font-medium text-slate-700 sm:col-span-2">
            发货备注
            <input
              name="shipping_remark"
              className={inputClassName}
              type="text"
              value={shippingRemark}
              onChange={(e) => setShippingRemark(e.target.value)}
            />
          </label>
        </div>
      </details>

      {!opening && balance > 0 ? (
        <div className="col-span-full grid gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-xs font-semibold text-amber-900">
            <input type="checkbox" name="approve" required className="h-4 w-4 rounded border-amber-400" />
            确认未结清例外放行本批（尚欠 {dueLabel ?? formatRmb(balance)}）
          </label>
          <label className="block text-xs font-medium text-amber-900">
            放行原因（必填，留痕备查）
            <input
              name="override_reason"
              required
              placeholder="例如：老客月结 / 见提单付尾款"
              className={inputClassName}
            />
          </label>
        </div>
      ) : null}

      <div className="col-span-full flex flex-wrap items-center gap-3 pt-1">
        <Button type="submit" disabled={busy || waybillBusy}>
          {busy ? "提交中…" : opening ? "确认期初已发数量" : "确认本批已发出"}
        </Button>
        {error ? (
          <span role="alert" className="text-xs font-medium text-rose-700">
            {error}
          </span>
        ) : saved ? (
          <span role="status" className="text-xs font-medium text-emerald-700">
            发货批次已登记，订单与单据状态已更新。
          </span>
        ) : null}
      </div>
    </form>
  );
}
