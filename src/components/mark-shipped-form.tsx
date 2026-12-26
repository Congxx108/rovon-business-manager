"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { useFormStatus } from "react-dom";
import { markOrderShipped } from "@/app/(admin)/orders/actions";
import { rememberOrderRows } from "@/components/order-action-notice";
import { BusinessDialog } from "@/components/business-dialog";
import { Button, inputClassName, textareaClassName } from "@/components/ui";
import { todayString } from "@/lib/csv";
import { formatNumber, formatRmb } from "@/lib/format";
import { uploadOrderAttachment } from "@/lib/order-attachment-upload";
import type { Order } from "@/lib/types";
import { SHIPPING_METHODS, SHIPPING_METHOD_OPTIONS } from "@/lib/shipping";

type MarkShippedFormProps = {
  orderId: string;
  expected: string;
  initialShipping: Pick<Order, "shipping_method" | "shipping_company" | "tracking_no" | "shipping_date" | "shipping_remark">;
  returnTo?: string;
  triggerClassName?: string;
  orderNo?: string | null;
  customerName?: string | null;
  country?: string | null;
  quantity?: number | null;
  salesAmountRmb?: number | null;
  balanceRmb: number;
};

export function MarkShippedForm({
  orderId,
  expected,
  initialShipping,
  returnTo = "/orders?pendingShipping=1",
  triggerClassName = "",
  orderNo,
  customerName,
  country,
  quantity,
  salesAmountRmb,
  balanceRmb,
}: MarkShippedFormProps) {
  const [open, setOpen] = useState(false);
  const [shippingMethod, setShippingMethod] = useState(initialShipping.shipping_method ?? "");
  const [shippingCompany, setShippingCompany] = useState(initialShipping.shipping_company ?? "");
  const [trackingNo, setTrackingNo] = useState(initialShipping.tracking_no ?? "");
  const [shippingDate, setShippingDate] = useState(initialShipping.shipping_date ?? todayString());
  const [shippingRemark, setShippingRemark] = useState(initialShipping.shipping_remark ?? "");
  const [ocrConfigured, setOcrConfigured] = useState<boolean | null>(null);
  const [waybillBusy, setWaybillBusy] = useState(false);
  const [waybillNotice, setWaybillNotice] = useState("");
  const [waybillError, setWaybillError] = useState("");
  const [waybillId, setWaybillId] = useState("");
  const titleId = useId();
  const action = markOrderShipped.bind(null, orderId);
  const isUnpaidBalance = balanceRmb > 0;

  useEffect(() => {
    if (!open || ocrConfigured !== null) return;
    fetch("/api/ai/ocr-waybill")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => setOcrConfigured(Boolean(json?.configured)))
      .catch(() => setOcrConfigured(false));
  }, [open, ocrConfigured]);

  async function handleWaybillUpload(file: File) {
    setWaybillBusy(true);
    setWaybillError("");
    setWaybillNotice("");
    setWaybillId("");
    try {
      const attachment = await uploadOrderAttachment(orderId, file, "物流底单", "标记发货时上传的物流底单");
      setWaybillId(attachment.id);
      setWaybillNotice("底单已留档到订单附件。");
    } catch (e) {
      setWaybillError(e instanceof Error ? e.message : "底单上传失败");
    } finally {
      setWaybillBusy(false);
    }
  }

  async function handleRecognize() {
    setWaybillBusy(true);
    setWaybillError("");
    try {
        const ocrRes = await fetch("/api/ai/ocr-waybill", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId, attachmentId: waybillId }),
        });
        const ocrJson = await ocrRes.json().catch(() => ({}));
        if (!ocrRes.ok) {
          throw new Error(ocrJson.error || "底单识别失败");
        }
        const r = ocrJson.result || {};
        if (r.shipping_company) setShippingCompany(r.shipping_company);
        if (r.tracking_no) setTrackingNo(r.tracking_no);
        if (r.shipping_date) setShippingDate(r.shipping_date);
        if (r.shipping_method && (SHIPPING_METHODS as readonly string[]).includes(r.shipping_method)) {
          setShippingMethod(r.shipping_method);
        }
        if (r.shipping_remark && !shippingRemark) setShippingRemark(r.shipping_remark);
        setWaybillNotice("底单已留档，已提取物流信息。请核对后保存。");
    } catch (e) {
      setWaybillError(e instanceof Error ? e.message : "识别失败，请手动填写物流信息");
    } finally {
      setWaybillBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex h-8 items-center rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 active:translate-y-px ${triggerClassName}`}
      >
        标记已发货
      </button>

      {open ? (
        <BusinessDialog titleId={titleId} onClose={() => setOpen(false)}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id={titleId} className="text-lg font-semibold tracking-tight text-slate-950">
                  标记订单为已发货
                </h2>
                <p className="mt-1 text-sm text-slate-500">本地物流没有标准单号时可以留空。</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-full px-2 py-1 text-sm font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              >
                关闭
              </button>
            </div>

            <OrderSummary orderNo={orderNo} customerName={customerName} country={country} quantity={quantity} salesAmountRmb={salesAmountRmb} />

            {isUnpaidBalance ? (
              <div
                role="alert"
                className="mt-4 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    尾款未结清（尚欠 {formatRmb(balanceRmb)}）
                  </span>
                  <Link
                    href={`/orders/${orderId}/edit`}
                    onClick={() => setOpen(false)}
                    className="text-xs font-semibold text-rose-700 underline underline-offset-4 hover:text-rose-950"
                  >
                    先去登记尾款 / 结清 →
                  </Link>
                </div>
                <p className="mt-1 text-xs leading-5 text-rose-800">
                  尾款结清后可以保存发货状态。
                </p>
              </div>
            ) : null}

            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-600">
                  <span className="font-semibold text-slate-900">物流底单拍照留档{ocrConfigured ? " / AI 识别单号" : ""}</span>
                  <span className="ml-2 text-slate-500">
                    {ocrConfigured
                      ? "先留档，之后可按需识别物流公司和单号"
                      : "保存到底单附件"}
                  </span>
                </div>
                <label className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100">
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
                {ocrConfigured && waybillId && (
                  <Button type="button" variant="secondary" disabled={waybillBusy} onClick={() => void handleRecognize()}>识别已留档底单</Button>
                )}
              </div>
              {waybillNotice ? <p className="mt-1.5 text-xs text-emerald-700">{waybillNotice}</p> : null}
              {waybillError ? <p className="mt-1.5 text-xs text-rose-700">{waybillError}</p> : null}
            </div>

            <form action={action} onSubmit={() => rememberOrderRows(orderId)} className="mt-4 space-y-4">
              <input type="hidden" name="expected" value={expected}/>
              <input type="hidden" name="attachment_id" value={waybillId}/>
              <input type="hidden" name="return_to" value={returnTo} />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <div className="min-w-0">
                  <label htmlFor={`shipping-method-${orderId}`} className="block text-sm font-medium text-slate-700">
                    物流方式
                  </label>
                  <select
                    id={`shipping-method-${orderId}`}
                    name="shipping_method"
                    value={shippingMethod}
                    onChange={(e) => setShippingMethod(e.target.value)}
                    className={`${inputClassName} min-w-0`}
                  >
                    <option value="">未填写</option>
                    {(shippingMethod && !(SHIPPING_METHOD_OPTIONS as readonly string[]).includes(shippingMethod)
                      ? [shippingMethod, ...SHIPPING_METHOD_OPTIONS]
                      : SHIPPING_METHOD_OPTIONS
                    ).map((method) => (
                      <option key={method} value={method}>
                        {method}
                      </option>
                    ))}
                  </select>
                </div>
                <SmallInput label="物流/快运公司" name="shipping_company" value={shippingCompany} onChange={setShippingCompany} />
                <SmallInput label="物流单号/货运单号" name="tracking_no" value={trackingNo} onChange={setTrackingNo} />
                <SmallInput label="发货日期" name="shipping_date" type="date" value={shippingDate} onChange={setShippingDate} />
              </div>
              <div className="min-w-0">
                <label htmlFor={`shipping-remark-${orderId}`} className="block text-sm font-medium text-slate-700">
                  发货备注
                </label>
                <textarea
                  id={`shipping-remark-${orderId}`}
                  name="shipping_remark"
                  value={shippingRemark}
                  onChange={(e) => setShippingRemark(e.target.value)}
                  rows={3}
                  className={`${textareaClassName} min-w-0`}
                />
              </div>
              <div className="sticky bottom-0 -mx-4 flex justify-end gap-3 border-t border-slate-100 bg-white px-4 py-3 sm:-mx-6 sm:px-6">
                <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                  取消
                </Button>
                <SubmitButton blocked={isUnpaidBalance || waybillBusy} />
              </div>
            </form>
        </BusinessDialog>
      ) : null}
    </>
  );
}

function OrderSummary({
  orderNo,
  customerName,
  country,
  quantity,
  salesAmountRmb,
}: Pick<MarkShippedFormProps, "orderNo" | "customerName" | "country" | "quantity" | "salesAmountRmb">) {
  return (
    <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3 text-sm sm:grid-cols-3">
      <SummaryLine label="订单编号" value={orderNo || "-"} />
      <SummaryLine label="客户名" value={customerName || "-"} />
      <SummaryLine label="国家/渠道" value={country || "-"} />
      <SummaryLine label="数量" value={quantity === null || quantity === undefined ? "-" : formatNumber(quantity)} />
      <SummaryLine label="销售额RMB" value={salesAmountRmb === null || salesAmountRmb === undefined ? "-" : formatRmb(salesAmountRmb)} />
    </div>
  );
}

function SummaryLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 truncate font-semibold text-slate-900" title={value}>
        {value}
      </div>
    </div>
  );
}

function SmallInput({
  label,
  name,
  type = "text",
  value,
  onChange,
}: {
  label: string;
  name: string;
  type?: string;
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={`${name}-${label}`} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      <input
        id={`${name}-${label}`}
        name={name}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClassName} min-w-0`}
      />
    </div>
  );
}

function SubmitButton({ blocked = false }: { blocked?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || blocked}>
      {pending ? "保存中..." : "保存为已发货"}
    </Button>
  );
}
