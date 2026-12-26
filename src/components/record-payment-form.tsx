"use client";

import { useId, useState } from "react";
import { useFormStatus } from "react-dom";
import { recordOrderPayment } from "@/app/(admin)/orders/actions";
import { rememberOrderRows } from "@/components/order-action-notice";
import { BusinessDialog } from "@/components/business-dialog";
import { Button, inputClassName, textareaClassName } from "@/components/ui";
import { todayString } from "@/lib/csv";
import { formatRmb } from "@/lib/format";
import {
  PAYMENT_CURRENCIES,
  PAYMENT_TYPES,
  RMB_PAYMENT_METHODS,
  formatPaymentCurrency,
  remainingRmb,
  roundRmb,
} from "@/lib/payment";

type RecordPaymentFormProps = {
  contract?: import("@/lib/payment").Contract | null;
  orderId: string;
  orderNo?: string | null;
  customerName?: string | null;
  country?: string | null;
  salesAmountRmb: number;
  paidAmountRmb: number;
  creditRmb?: number;
  waivedAmountRmb?: number;
  defaultCurrency?: string | null;
  defaultRmbMethod?: string | null;
  shippingStatus?: string | null;
  returnTo?: string;
  triggerLabel?: string;
  triggerClassName?: string;
};

export function RecordPaymentForm({
  contract,
  orderId,
  orderNo,
  customerName,
  country,
  salesAmountRmb,
  paidAmountRmb,
  creditRmb = 0,
  waivedAmountRmb = 0,
  defaultCurrency,
  defaultRmbMethod,
  shippingStatus,
  returnTo = "/dashboard",
  triggerLabel = "登记收款 / 结清",
  triggerClassName = "",
}: RecordPaymentFormProps) {
  const [open, setOpen] = useState(false);
  const [foreign, setForeign] = useState("");
  const [applied, setApplied] = useState("");
  const initialCurrency = contract?.currency || defaultCurrency || "RMB";
  const due = contract?.due ?? remainingRmb(salesAmountRmb, paidAmountRmb, waivedAmountRmb, creditRmb);
  const [paymentType, setPaymentType] = useState<string>(due > 0 ? "尾款" : "补款");
  const [currency, setCurrency] = useState<string>(initialCurrency);
  const [amountRmb, setAmountRmb] = useState("");
  const [waivedRmb, setWaivedRmb] = useState("");
  const [contractWaived, setContractWaived] = useState("");
  const [paymentId, setPaymentId] = useState("");
  const titleId = useId();
  const action = recordOrderPayment.bind(null, orderId);
  const isShippedUnpaid = (shippingStatus === "已发货" || shippingStatus === "部分发货") && due > 0;
  const close = () => setOpen(false);
  const amount = Number(amountRmb) || 0;
  const waived = Number(waivedRmb) || 0;
  const fxWaived = Number(contractWaived) || 0;
  const cross = contract && formatPaymentCurrency(currency) !== contract.currency;
  const received = contract ? Number(cross ? applied : foreign) || 0 : amount;
  const formatDue = (v: number) => contract ? contract.currency + " " + v.toFixed(2) : formatRmb(v);
  const remaining = Math.max(0, roundRmb(due - received));
  const afterSave = Math.max(0, roundRmb(remaining - (contract ? fxWaived : waived)));
  const isPureFxWaiver = Boolean(contract && fxWaived > 0 && amount === 0 && received === 0);

  function openModal() {
    setPaymentType(contract && paidAmountRmb === 0 ? "定金" : due > 0 ? "尾款" : "补款");
    setCurrency(initialCurrency);
    setForeign("");
    setApplied("");
    setAmountRmb("");
    setWaivedRmb("");
    setContractWaived("");
    setPaymentId(crypto.randomUUID());
    setOpen(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className={`inline-flex h-8 items-center rounded-lg border border-blue-300 bg-blue-50 px-3 text-xs font-semibold text-blue-800 transition hover:bg-blue-100 active:translate-y-px ${triggerClassName}`}
      >
        {triggerLabel}
      </button>

      {open ? (
        <BusinessDialog titleId={titleId} onClose={close}>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 id={titleId} className="text-lg font-semibold tracking-tight text-slate-950">
                      登记收款 / 结清尾款
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                      支持与定金使用不同币种结算（如定金外币、尾款 RMB），保存后自动更新订单付款状态。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-sm font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                  >
                    关闭
                  </button>
                </div>

                {isShippedUnpaid ? (
                  <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800">
                    高危提醒：该订单发货状态已是「已发货」，但尾款尚未结清，请尽快核对收款。
                  </div>
                ) : null}

                <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3 text-sm sm:grid-cols-3">
                  <SummaryItem label="订单编号" value={orderNo || "-"} />
                  <SummaryItem label="客户名" value={customerName || "-"} />
                  <SummaryItem label="国家/渠道" value={country || "-"} />
                  <SummaryItem label="订单总额" value={contract ? formatDue(contract.amount) : formatRmb(salesAmountRmb)} />
                  <SummaryItem label="累计实收" value={formatRmb(paidAmountRmb)} />
                  <SummaryItem label="当前应收尾款" value={formatDue(due)} highlight />
                  {creditRmb > 0 && <SummaryItem label="样费抵扣" value={formatRmb(creditRmb)} />}
                  {waivedAmountRmb > 0 ? <SummaryItem label="历史已减免" value={formatRmb(waivedAmountRmb)} /> : null}
                </div>

                <form action={action} onSubmit={() => rememberOrderRows(orderId)} className="mt-5 space-y-4">
                  <input type="hidden" name="return_to" value={returnTo} />
                  <input type="hidden" name="payment_id" value={paymentId} />
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label htmlFor={`pay-type-${orderId}`} className="block text-sm font-medium text-slate-700">
                        本次收款类型
                      </label>
                      <select
                        id={`pay-type-${orderId}`}
                        name="payment_type"
                        value={paymentType}
                        onChange={(e) => setPaymentType(e.target.value)}
                        className={`${inputClassName} min-w-0`}
                      >
                        {PAYMENT_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="min-w-0">
                      <label htmlFor={`pay-date-${orderId}`} className="block text-sm font-medium text-slate-700">
                        收款日期
                      </label>
                      <input
                        id={`pay-date-${orderId}`}
                        name="payment_date"
                        type="date"
                        required
                        defaultValue={todayString()}
                        className={`${inputClassName} min-w-0`}
                      />
                    </div>

                    <div className="min-w-0">
                      <label htmlFor={`pay-currency-${orderId}`} className="block text-sm font-medium text-slate-700">
                        本次实际收款币种
                      </label>
                      <select
                        id={`pay-currency-${orderId}`}
                        name="payment_currency"
                        value={currency}
                        onChange={(e) => {setCurrency(e.target.value); setForeign(""); setApplied("");}}
                        className={`${inputClassName} min-w-0`}
                      >
                        {contract && !PAYMENT_CURRENCIES.some(c=>c===contract.currency) && <option value={contract.currency}>{contract.currency}</option>}
                        {PAYMENT_CURRENCIES.filter(c=>!contract || c===contract.currency || formatPaymentCurrency(c)!==contract.currency).map((item) => (
                          <option key={item} value={item}>
                            {formatPaymentCurrency(item)}
                          </option>
                        ))}
                      </select>
                    </div>

                    {currency === "RMB" ? (
                      <div className="min-w-0">
                        <label htmlFor={`pay-rmb-method-${orderId}`} className="block text-sm font-medium text-slate-700">
                          人民币收款方式
                        </label>
                        <select
                          id={`pay-rmb-method-${orderId}`}
                          name="rmb_payment_method"
                          defaultValue={defaultRmbMethod ?? "微信"}
                          className={`${inputClassName} min-w-0`}
                        >
                          <option value="">未填写</option>
                          {RMB_PAYMENT_METHODS.map((method) => (
                            <option key={method} value={method}>
                              {method}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div className="min-w-0">
                        <label htmlFor={`pay-foreign-${orderId}`} className="block text-sm font-medium text-slate-700">
                          外币实收金额（{formatPaymentCurrency(currency)}{contract && !isPureFxWaiver ? "，必填" : "，纯核销扣费可留空"}）
                        </label>
                        <input
                          id={`pay-foreign-${orderId}`}
                          name="foreign_amount"
                          required={Boolean(contract && !isPureFxWaiver)}
                          value={foreign}
                          onChange={e=>setForeign(e.target.value)}
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder={`例如实收 ${formatPaymentCurrency(currency)} 金额`}
                          className={`${inputClassName} min-w-0`}
                        />
                      </div>
                    )}

                    {cross && !isPureFxWaiver && <label className="text-sm">本次折抵合同原币 {contract.currency}
                      <input type="number" min="0.01" step="0.01" required className={inputClassName} name="contract_applied" value={applied} onChange={e=>setApplied(e.target.value)}/>
                    </label>}
                    <div className="min-w-0 sm:col-span-2">
                      <label htmlFor={`pay-rmb-${orderId}`} className="block text-sm font-medium text-slate-700">
                        折合人民币实收金额（RMB）
                      </label>
                      <input
                        id={`pay-rmb-${orderId}`}
                        name="amount_rmb"
                        type="number"
                        min="0"
                        step="0.01"
                        value={amountRmb}
                        onChange={(e) => setAmountRmb(e.target.value)}
                        className={`${inputClassName} min-w-0`}
                      />
                      {!contract && due > 0 ? (
                        <button type="button" onClick={() => setAmountRmb(String(due))} className="mt-1 text-xs font-medium text-blue-700 underline">
                          填入应收尾款 {formatRmb(due)}
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {!contract && due > 0 && (
                    <details className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
                      <summary className="cursor-pointer font-medium">登记尾款减免（选填）</summary>
                      <div className="mt-2 grid gap-3 sm:grid-cols-2">
                        <label>减免金额（RMB）
                          <input name="waived_rmb" type="number" min="0" max={remaining} step="0.01" value={waivedRmb} onChange={e => setWaivedRmb(e.target.value)} className={inputClassName} />
                        </label>
                        <label>减免原因
                          <input name="waiver_reason" required={waived > 0} maxLength={300} className={inputClassName} />
                        </label>
                      </div>
                    </details>
                  )}

                  {contract && due > 0 && (
                    <details className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-sm">
                      <summary className="cursor-pointer font-medium text-amber-950">
                        登记原币减免 / 银行手续费核销（{contract.currency}，选填）
                      </summary>
                      <p className="mt-1 text-xs text-amber-800">
                        用于中转行扣费（如扣 $25）或尾款让利，可直接单独核销（实收填 0），也可与本次收款合并提交。
                      </p>
                      <div className="mt-2 grid gap-3 sm:grid-cols-2">
                        <label>
                          原币减免 / 扣费（{contract.currency}）
                          <input
                            name="contract_waived"
                            type="number"
                            min="0"
                            max={remaining}
                            step="0.01"
                            value={contractWaived}
                            onChange={(e) => setContractWaived(e.target.value)}
                            className={inputClassName}
                          />
                          {remaining > 0 ? (
                            <button
                              type="button"
                              onClick={() => setContractWaived(String(remaining))}
                              className="mt-1 text-xs font-medium text-blue-700 underline"
                            >
                              核销全部余款 {contract.currency} {remaining.toFixed(2)}
                            </button>
                          ) : null}
                        </label>
                        <label>
                          核销原因（必填）
                          <input
                            name="waiver_reason"
                            required={fxWaived > 0}
                            maxLength={300}
                            placeholder="例如：中转行电汇手续费"
                            className={inputClassName}
                          />
                        </label>
                      </div>
                    </details>
                  )}

                  <div className="min-w-0">
                    <label htmlFor={`pay-remark-${orderId}`} className="block text-sm font-medium text-slate-700">
                      收款备注（选填）
                    </label>
                    <textarea
                      id={`pay-remark-${orderId}`}
                      name="remark"
                      rows={2}
                      placeholder="例如：尾款已到账微信，可安排发货"
                      className={`${textareaClassName} min-w-0`}
                    />
                  </div>

                  <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 bg-white px-4 py-3 sm:-mx-6 sm:px-6">
                    <span className="mr-auto text-xs text-slate-600" aria-live="polite">保存后应收 {formatDue(afterSave)}</span>
                    <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                      取消
                    </Button>
                    <SubmitPaymentButton
                      settled={due > 0 && afterSave === 0}
                      blocked={
                        contract
                          ? (received + fxWaived <= 0) || (received > 0 && amount <= 0) || fxWaived > remaining
                          : (amount + waived <= 0) || waived > remaining
                      }
                    />
                  </div>
                </form>
        </BusinessDialog>
      ) : null}
    </>
  );
}

function SummaryItem({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-slate-500">{label}</div>
      <div
        className={`mt-1 truncate font-semibold ${highlight ? "text-rose-700" : "text-slate-900"}`}
        title={value}
      >
        {value}
      </div>
    </div>
  );
}

function SubmitPaymentButton({ settled, blocked }: { settled: boolean; blocked: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || blocked}>
      {pending ? "保存中..." : settled ? "确认结清尾款" : "保存收款记录"}
    </Button>
  );
}
