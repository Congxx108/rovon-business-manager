"use client";

import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useFormStatus } from "react-dom";
import { createProspectCustomer } from "@/app/(admin)/customers/actions";
import { Button, inputClassName, textareaClassName } from "@/components/ui";
import { detectCountryFromContact } from "@/lib/country-detection";
import { LEAD_SOURCE_OPTIONS, PROSPECT_PIPELINE_STAGES, WA_CHANNEL_OPTIONS } from "@/lib/crm";
import { FOLLOWUP_ACTION_TYPES, FOLLOWUP_CHANNELS } from "@/lib/followups";

export function NewProspectForm({ countries }: { countries: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const [contact, setContact] = useState("");
  const [country, setCountry] = useState("");
  const [countryTouched, setCountryTouched] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  function handleContactChange(next: string) {
    setContact(next);
    if (!countryTouched) {
      const detected = detectCountryFromContact(next);
      if (detected) setCountry(detected);
    }
  }

  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        新增意向客户
      </Button>

      {open
        ? createPortal(
            <div
              className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/30 px-4 py-6 backdrop-blur-[2px]"
              onMouseDown={() => setOpen(false)}
              role="presentation"
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl shadow-slate-900/20"
                onMouseDown={(event) => event.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 id={titleId} className="text-lg font-semibold tracking-tight text-slate-950">
                      新增意向客户（未成单建档）
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                      用于记录已发产品手册、已出 PI 或寄样的重点准客户；客户下首单时将按联系方式自动合并转正，不污染成交统计。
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

                <form action={createProspectCustomer} className="mt-5 space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block text-sm font-medium text-slate-700">
                      客户名 / 公司名<span className="ml-1 text-rose-600">*</span>
                      <input
                        name="name"
                        required
                        autoFocus
                        placeholder="例如：Lagos Ahmed / Al-Noor"
                        className={inputClassName}
                      />
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      联系方式（WhatsApp / 微信）
                      <input
                        name="contact"
                        value={contact}
                        onChange={(e) => handleContactChange(e.target.value)}
                        placeholder="+234 ... 或微信号（自动识别国家）"
                        className={inputClassName}
                      />
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      国家/渠道
                      <input
                        name="country"
                        list="prospect-country-list"
                        value={country}
                        onChange={(e) => {
                          setCountry(e.target.value);
                          setCountryTouched(true);
                        }}
                        placeholder="如 尼日利亚、加纳、阿联酋"
                        className={inputClassName}
                      />
                      <datalist id="prospect-country-list">
                        {countries.map((item) => (
                          <option key={item} value={item} />
                        ))}
                      </datalist>
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      下次联系提醒日期（选填）
                      <input name="next_follow_date" type="date" className={inputClassName} />
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      沟通渠道
                      <select name="channel" defaultValue="WhatsApp" className={inputClassName}>
                        {FOLLOWUP_CHANNELS.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      当前推进动作
                      <select name="action_type" defaultValue="发产品手册" className={inputClassName}>
                        {FOLLOWUP_ACTION_TYPES.map((a) => (
                          <option key={a} value={a}>{a}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      获客来源（选填）
                      <select name="lead_source" defaultValue="" className={inputClassName}>
                        <option value="">未填写</option>
                        {LEAD_SOURCE_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      主沟通号（选填）
                      <select name="wa_channel" defaultValue="" className={inputClassName}>
                        <option value="">未填写</option>
                        {WA_CHANNEL_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
                      初始商机阶段（留空按推进动作自动匹配）
                      <select name="pipeline_stage" defaultValue="" className={inputClassName}>
                        <option value="">自动匹配（如发产品手册 → 已发画册）</option>
                        {PROSPECT_PIPELINE_STAGES.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="block text-sm font-medium text-slate-700">
                    首条跟进摘要 / 客户需求（选填）
                    <textarea
                      name="first_summary"
                      rows={3}
                      placeholder="例如：已发 PU 旅行包手册链接，客户主要找 ¥25-40 价位跑量款，预计下周选款做 PI。"
                      className={textareaClassName}
                    />
                  </label>

                  <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                    <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                      取消
                    </Button>
                    <SubmitProspectButton />
                  </div>
                </form>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function SubmitProspectButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "保存中..." : "建档并查看客户"}
    </Button>
  );
}
