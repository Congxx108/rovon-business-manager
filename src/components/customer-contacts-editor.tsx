"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, inputClassName, labelClassName } from "@/components/ui";
import { detectCountryFromContact } from "@/lib/country-detection";
import {
  normalizeSecondaryContacts,
  SECONDARY_CONTACT_CHANNELS,
  SECONDARY_CONTACT_ROLES,
} from "@/lib/followups";
import type { CustomerSecondaryContact } from "@/lib/types";

export function CustomerPrimaryIdentityFields({
  initialName,
  initialContact,
  initialCountry,
  countryOptions,
}: {
  initialName: string;
  initialContact: string;
  initialCountry: string;
  countryOptions: readonly string[];
}) {
  const [contact, setContact] = useState(initialContact);
  const [country, setCountry] = useState(initialCountry);
  const [countryTouched, setCountryTouched] = useState(Boolean(initialCountry));

  const detected = detectCountryFromContact(contact);
  const showSuggest = Boolean(detected && detected !== country);

  function handleContactChange(next: string) {
    setContact(next);
    if (!countryTouched) {
      const auto = detectCountryFromContact(next);
      if (auto) setCountry(auto);
    }
  }

  return (
    <div className="customer-identity-grid">
      <label className={labelClassName}>
        客户名<span className="ml-1 text-rose-600">*</span>
        <input name="name" required defaultValue={initialName} className={inputClassName} />
      </label>
      <label className={labelClassName}>
        主联系方式（WhatsApp / 微信 / 电话）
        <input
          name="contact"
          value={contact}
          onChange={(e) => handleContactChange(e.target.value)}
          placeholder="+234 ... 或微信号"
          className={inputClassName}
        />
        <span className="mt-1 block text-[11px] font-normal text-slate-400">
          修改主联系方式时系统会自动锁定历史订单与单据归属，不会丢失记录。
        </span>
      </label>
      <label className={labelClassName}>
        国家/渠道
        <select
          name="country"
          value={country}
          onChange={(e) => {
            setCountry(e.target.value);
            setCountryTouched(true);
          }}
          className={inputClassName}
        >
          <option value="">未填写</option>
          {countryOptions.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
        {showSuggest ? (
          <button
            type="button"
            onClick={() => {
              if (detected) {
                setCountry(detected);
                setCountryTouched(true);
              }
            }}
            className="mt-1 cursor-pointer text-[11px] font-medium text-blue-700 hover:underline"
          >
            识别区号对应「{detected}」，点击采用
          </button>
        ) : null}
      </label>
    </div>
  );
}

export function CustomerSecondaryContactsEditor({
  initialContacts,
}: {
  initialContacts?: CustomerSecondaryContact[] | null;
}) {
  const [contacts, setContacts] = useState<CustomerSecondaryContact[]>(() =>
    normalizeSecondaryContacts(initialContacts ?? []),
  );

  function addRow() {
    if (contacts.length >= 15) return;
    setContacts((prev) => [
      ...prev,
      {
        id: `sc-${Date.now()}-${prev.length + 1}`,
        role: "采购",
        channel: "WhatsApp",
        value: "",
        note: "",
      },
    ]);
  }

  function updateRow(idx: number, patch: Partial<CustomerSecondaryContact>) {
    setContacts((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  }

  function removeRow(idx: number) {
    setContacts((prev) => prev.filter((_, i) => i !== idx));
  }

  return (
    <div className="space-y-3">
      <input type="hidden" name="secondary_contacts_json" value={JSON.stringify(contacts)} />

      {contacts.length > 0 ? (
        <div className="space-y-2.5">
          {contacts.map((row, idx) => (
            <div
              key={row.id || idx}
              className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 sm:grid-cols-12 sm:items-end"
            >
              <label className="block text-xs font-medium text-slate-600 sm:col-span-2">
                角色
                <select
                  value={row.role}
                  onChange={(e) => updateRow(idx, { role: e.target.value })}
                  className={`${inputClassName} mt-1! h-9! px-2! text-xs`}
                >
                  {!SECONDARY_CONTACT_ROLES.includes(row.role as (typeof SECONDARY_CONTACT_ROLES)[number]) ? (
                    <option value={row.role}>{row.role}</option>
                  ) : null}
                  {SECONDARY_CONTACT_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-medium text-slate-600 sm:col-span-2">
                渠道
                <select
                  value={row.channel}
                  onChange={(e) => updateRow(idx, { channel: e.target.value })}
                  className={`${inputClassName} mt-1! h-9! px-2! text-xs`}
                >
                  {SECONDARY_CONTACT_CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-medium text-slate-600 sm:col-span-4">
                号码 / 账号
                <input
                  value={row.value}
                  onChange={(e) => updateRow(idx, { value: e.target.value })}
                  placeholder="+234 ... / 微信号 / 邮箱"
                  className={`${inputClassName} mt-1! h-9! text-xs`}
                />
              </label>

              <label className="block text-xs font-medium text-slate-600 sm:col-span-3">
                备注（姓名 / 用途）
                <input
                  value={row.note ?? ""}
                  onChange={(e) => updateRow(idx, { note: e.target.value })}
                  placeholder="如：财务付款号 / 广州仓张生"
                  className={`${inputClassName} mt-1! h-9! text-xs`}
                />
              </label>

              <div className="flex justify-end sm:col-span-1">
                <button
                  type="button"
                  onClick={() => removeRow(idx)}
                  aria-label="删除此副联系方式"
                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-3.5 py-3 text-xs text-slate-500">
          暂无副联系方式。可添加客户备用 WhatsApp、采购/财务账号或国内货代对接电话，均支持客户列表全文搜索。
        </p>
      )}

      <div>
        <Button
          type="button"
          variant="secondary"
          disabled={contacts.length >= 15}
          onClick={addRow}
          className="h-8 px-3 text-xs"
        >
          <Plus className="mr-1 size-3.5" />
          添加副联系方式{contacts.length > 0 ? `（${contacts.length}/15）` : ""}
        </Button>
      </div>
    </div>
  );
}
