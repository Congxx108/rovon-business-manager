"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, PackagePlus, Trash2, Truck } from "lucide-react";
import { CopyInlineButton } from "@/components/order-row-controls";
import { Badge, Button, EmptyState, inputClassName, textareaClassName } from "@/components/ui";
import {
  SAMPLE_FEE_STATUSES,
  SAMPLE_STATUSES,
  SAMPLE_TYPES,
  sampleStatusTone,
} from "@/lib/crm-timeline";
import { hongKongToday } from "@/lib/followups";
import { formatDate, formatRmb } from "@/lib/format";
import type { CustomerSample } from "@/lib/types";

export function CustomerSamplesPanel({
  customerId,
  initialSamples,
  piOptions,
}: {
  customerId: string;
  initialSamples: CustomerSample[];
  piOptions: Array<{ id: string; document_no: string; document_date: string }>;
}) {
  const router = useRouter();
  const [samples, setSamples] = useState<CustomerSample[]>(initialSamples);
  const [showForm, setShowForm] = useState(initialSamples.length === 0);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Form states
  const [sampleType, setSampleType] = useState<string>("现货样");
  const [skuSummary, setSkuSummary] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [sampleFee, setSampleFee] = useState("0");
  const [feeStatus, setFeeStatus] = useState<string>("免费样");
  const [status, setStatus] = useState<string>("已寄出");
  const [courier, setCourier] = useState("");
  const [trackingNo, setTrackingNo] = useState("");
  const [shippedDate, setShippedDate] = useState(hongKongToday());
  const [linkedPiId, setLinkedPiId] = useState("");
  const [autoReminderDays, setAutoReminderDays] = useState("7");
  const [notes, setNotes] = useState("");

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!skuSummary.trim() || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const feeNum = Math.max(0, Number(sampleFee) || 0);
      const res = await fetch(`/api/customers/${encodeURIComponent(customerId)}/samples`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sample_type: sampleType,
          sku_summary: skuSummary.trim(),
          quantity: Math.max(1, Math.round(Number(quantity) || 1)),
          sample_fee_rmb: feeNum,
          fee_status: feeNum === 0 && feeStatus === "待收样费" ? "免费样" : feeStatus,
          status,
          courier: courier.trim() || null,
          tracking_no: trackingNo.trim() || null,
          shipped_date: status === "准备中" ? null : shippedDate || null,
          linked_pi_id: linkedPiId || null,
          notes: notes.trim() || null,
          auto_reminder_days: Number(autoReminderDays) || 0,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        sample?: CustomerSample;
        reminderApplied?: boolean;
        nextFollowDate?: string | null;
      };
      if (!res.ok) throw new Error(json.error || "保存样品记录失败");
      if (json.sample) {
        setSamples((prev) => [json.sample!, ...prev]);
      }
      setSkuSummary("");
      setQuantity("1");
      setSampleFee("0");
      setFeeStatus("免费样");
      setCourier("");
      setTrackingNo("");
      setNotes("");
      setShowForm(false);
      setNotice(
        json.reminderApplied && json.nextFollowDate
          ? `样品记录已保存，已自动设置下次跟进提醒：${formatDate(json.nextFollowDate)}。`
          : "样品记录已保存，商机阶段已同步更新。",
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存样品记录失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickStatus(sample: CustomerSample, nextStatus: CustomerSample["status"]) {
    if (busyId) return;
    setBusyId(sample.id);
    setError("");
    setNotice("");
    try {
      const res = await fetch(
        `/api/customers/${encodeURIComponent(customerId)}/samples/${encodeURIComponent(sample.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: nextStatus,
            auto_reminder_days: nextStatus === "已寄出" ? 7 : 0,
          }),
        },
      );
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        sample?: CustomerSample;
        reminderApplied?: boolean;
        nextFollowDate?: string | null;
      };
      if (!res.ok) throw new Error(json.error || "更新样品状态失败");
      if (json.sample) {
        setSamples((prev) => prev.map((item) => (item.id === sample.id ? json.sample! : item)));
      }
      setNotice(
        json.reminderApplied && json.nextFollowDate
          ? `已标记为「${nextStatus}」，并自动设定 ${formatDate(json.nextFollowDate)} 跟进提醒。`
          : `样品状态已更新为「${nextStatus}」。`,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新样品状态失败");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(sampleId: string) {
    if (busyId) return;
    setBusyId(sampleId);
    setError("");
    setNotice("");
    try {
      const res = await fetch(
        `/api/customers/${encodeURIComponent(customerId)}/samples/${encodeURIComponent(sampleId)}`,
        { method: "DELETE" },
      );
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "删除样品记录失败");
      setSamples((prev) => prev.filter((item) => item.id !== sampleId));
      setNotice("样品记录已删除。");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除样品记录失败");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-950">
            样品与 OEM 打样追踪（{samples.length}）
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            独立追踪现货样、OEM 打样与色卡，不污染大货订单营收统计；寄出时自动推进至「寄样/确认细节」并设 7–10 天回访提醒。
          </p>
        </div>
        <Button
          type="button"
          variant={showForm ? "secondary" : "primary"}
          onClick={() => setShowForm((v) => !v)}
          className="h-8 px-3 text-xs"
        >
          <PackagePlus className="mr-1.5 size-3.5" />
          {showForm ? "收起表单" : "登记寄样 / 打样"}
        </Button>
      </div>

      {error ? (
        <div role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div role="status" className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      ) : null}

      {showForm ? (
        <form
          onSubmit={handleCreate}
          className="mt-4 space-y-3 rounded-xl border border-slate-200/90 bg-slate-50/70 p-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-xs font-medium text-slate-700">
              样品类型
              <select
                value={sampleType}
                onChange={(e) => setSampleType(e.target.value)}
                className={`${inputClassName} h-9!`}
              >
                {SAMPLE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700 sm:col-span-2">
              款号 / 打样说明<span className="ml-1 text-rose-600">*</span>
              <input
                required
                value={skuSummary}
                onChange={(e) => setSkuSummary(e.target.value)}
                placeholder="例如：TR-1001 黑色 + SC-3005 改客户压印 Logo"
                className={`${inputClassName} h-9!`}
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              数量（件）
              <input
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className={`${inputClassName} h-9!`}
              />
            </label>

            <label className="block text-xs font-medium text-slate-700">
              当前状态
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className={`${inputClassName} h-9!`}
              >
                {SAMPLE_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700">
              样费（RMB，免费填 0）
              <input
                type="number"
                min={0}
                step="0.01"
                value={sampleFee}
                onChange={(e) => {
                  const val = e.target.value;
                  setSampleFee(val);
                  if (Number(val) > 0 && feeStatus === "免费样") {
                    setFeeStatus("待收样费");
                  }
                }}
                className={`${inputClassName} h-9!`}
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              样费状态
              <select
                value={feeStatus}
                onChange={(e) => setFeeStatus(e.target.value)}
                className={`${inputClassName} h-9!`}
              >
                {SAMPLE_FEE_STATUSES.map((fs) => (
                  <option key={fs} value={fs}>
                    {fs}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700">
              寄出后自动跟进提醒
              <select
                value={autoReminderDays}
                onChange={(e) => setAutoReminderDays(e.target.value)}
                className={`${inputClassName} h-9!`}
              >
                <option value="7">寄出后 7 天提醒（推荐）</option>
                <option value="10">寄出后 10 天提醒</option>
                <option value="5">寄出后 5 天提醒</option>
                <option value="0">不自动改提醒日期</option>
              </select>
            </label>

            <label className="block text-xs font-medium text-slate-700">
              快递 / 货代渠道
              <input
                value={courier}
                onChange={(e) => setCourier(e.target.value)}
                placeholder="DHL / FedEx / 顺丰 / 广州货代仓"
                className={`${inputClassName} h-9!`}
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              快递单号
              <input
                value={trackingNo}
                onChange={(e) => setTrackingNo(e.target.value)}
                placeholder="选填单号"
                className={`${inputClassName} h-9!`}
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              寄出日期
              <input
                type="date"
                value={shippedDate}
                onChange={(e) => setShippedDate(e.target.value)}
                className={`${inputClassName} h-9!`}
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              关联 PI（选填）
              <select
                value={linkedPiId}
                onChange={(e) => setLinkedPiId(e.target.value)}
                className={`${inputClassName} h-9!`}
              >
                <option value="">不关联</option>
                {piOptions.map((pi) => (
                  <option key={pi.id} value={pi.id}>
                    {pi.document_no} ({formatDate(pi.document_date)})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block text-xs font-medium text-slate-700">
            打样细节 / 备注（面料、颜色、Logo 工艺、客供修改点）
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="例如：面料用 1680D 尼龙，拉链头刻字；客户收到后确认是否按 500 件下大货。"
              className={`${textareaClassName} mt-1!`}
            />
          </label>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowForm(false)} className="h-8 px-3 text-xs">
              取消
            </Button>
            <Button type="submit" disabled={saving || !skuSummary.trim()} className="h-8 px-4 text-xs">
              {saving ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
              保存样品记录
            </Button>
          </div>
        </form>
      ) : null}

      <div className="mt-4 space-y-2.5">
        {samples.length > 0 ? (
          samples.map((sp) => {
            const isBusy = busyId === sp.id;
            const feeNum = Number(sp.sample_fee_rmb ?? 0);
            return (
              <div
                key={sp.id}
                className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-2xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={sampleStatusTone(sp.status)}>{sp.status}</Badge>
                      <Badge tone="neutral">{sp.sample_type}</Badge>
                      <strong className="text-sm text-slate-950">{sp.sku_summary}</strong>
                      <span className="text-xs text-slate-500 tabular-nums">× {sp.quantity} 件</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span>
                        样费：{feeNum > 0 ? formatRmb(feeNum) : "¥0"} · {sp.fee_status}
                      </span>
                      {sp.courier || sp.tracking_no ? (
                        <span className="group/copy inline-flex items-center gap-1">
                          物流：{[sp.courier, sp.tracking_no].filter(Boolean).join(" ")}
                          {sp.tracking_no ? <CopyInlineButton value={sp.tracking_no} label="复制样品单号" /> : null}
                        </span>
                      ) : null}
                      {sp.shipped_date ? <span className="tabular-nums">寄出：{formatDate(sp.shipped_date)}</span> : null}
                      {sp.received_date ? <span className="tabular-nums">签收：{formatDate(sp.received_date)}</span> : null}
                    </div>
                    {sp.notes ? (
                      <p className="mt-1.5 whitespace-pre-wrap text-xs leading-5 text-slate-600">{sp.notes}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {sp.status === "准备中" ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickStatus(sp, "已寄出")}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                      >
                        <Truck className="size-3" />
                        标记已寄出 (+7天提醒)
                      </button>
                    ) : null}
                    {sp.status === "已寄出" ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickStatus(sp, "客户已收")}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                      >
                        标记客户已收
                      </button>
                    ) : null}
                    {(sp.status === "已寄出" || sp.status === "客户已收" || sp.status === "需修改") ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickStatus(sp, "确认满意")}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                      >
                        <CheckCircle2 className="size-3" />
                        确认满意
                      </button>
                    ) : null}
                    {(sp.status === "已寄出" || sp.status === "客户已收") ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickStatus(sp, "需修改")}
                        className="inline-flex h-7 items-center rounded-lg border border-amber-200 bg-amber-50 px-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                      >
                        需修改
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDelete(sp.id)}
                      title="删除样品记录"
                      className="inline-flex h-7 items-center rounded-lg px-2 text-xs text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          <EmptyState message="暂无寄样或打样记录。点击右上角「登记寄样 / 打样」开始追踪。" />
        )}
      </div>
    </div>
  );
}
