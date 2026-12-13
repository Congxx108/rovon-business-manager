"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { TextParseHelper } from "@/components/text-parse-helper";
import {
  Button,
  inputClassName as baseInputClassName,
  textareaClassName as baseTextareaClassName,
} from "@/components/ui";
import type { estimatePackingLoad } from "@/lib/packing-estimator";
import {
  emptyGroup,
  type CartonTemplate,
  type Seller,
  type TradeData,
  type TradeSettings,
} from "@/lib/trade-documents/model";

export const tradeInputClassName = `${baseInputClassName} mt-1! h-9! min-w-0`;
export const tradeTextareaClassName = `${baseTextareaClassName} mt-1! min-w-0 py-1.5!`;
export const tradeLabelClassName = "block min-w-0 text-xs font-medium text-slate-700";

export function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-xl border border-slate-200/80 bg-white/95 p-3 shadow-sm sm:p-4">
      <div className="mb-2 border-b border-slate-100 pb-2">
        <h2 className="text-sm font-semibold text-slate-950">{title}</h2>
        {description && (
          <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>
        )}
      </div>
      {children}
    </section>
  );
}

export function Field({
  label,
  value,
  onChange,
  type = "text",
  wide = false,
  readOnly = false,
  className = "",
  rows = 2,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  wide?: boolean;
  readOnly?: boolean;
  className?: string;
  rows?: number;
}) {
  return (
    <label className={`${tradeLabelClassName} ${className}`}>
      {label}
      {wide ? (
        <textarea
          aria-label={label}
          className={tradeTextareaClassName}
          rows={rows}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          readOnly={readOnly}
        />
      ) : (
        <input
          aria-label={label}
          className={tradeInputClassName}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          readOnly={readOnly}
          step={type === "number" ? "any" : undefined}
          min={type === "number" ? "0" : undefined}
        />
      )}
    </label>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly string[];
}) {
  const [custom, setCustom] = useState(!!value && !options.includes(value));
  return (
    <label className={tradeLabelClassName}>
      {label}
      <select
        aria-label={label}
        className={tradeInputClassName}
        value={custom ? "__custom__" : value}
        onChange={(e) => {
          const next = e.target.value;
          setCustom(next === "__custom__");
          onChange(next === "__custom__" ? "" : next);
        }}
      >
        <option value="">请选择</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
        <option value="__custom__">其他（手动填写）</option>
      </select>
      {custom && (
        <input
          aria-label={`自定义${label}`}
          className={tradeInputClassName}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  );
}

export function PartyFieldsSection({
  data,
  locked,
  onPartyChange,
  onBuyerReplace,
}: {
  data: TradeData;
  locked: boolean;
  onPartyChange: (key: "buyer" | "seller", field: keyof Seller, value: string) => void;
  onBuyerReplace: (next: Seller) => void;
}) {
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      {(["buyer", "seller"] as const).map((key) => (
        <FormSection
          key={key}
          title={key === "buyer" ? "买方资料" : "卖方资料"}
          description={
            key === "seller"
              ? "本单保存独立副本，设置更新不会修改历史单据。"
              : undefined
          }
        >
          {key === "buyer" && !locked ? (
            <div className="mb-2.5">
              <TextParseHelper
                mode="trade"
                onApply={(parsed) => {
                  const nextName = parsed.companyName || parsed.customerName || data.buyer.name;
                  const nextContact = parsed.customerName || data.buyer.contact;
                  const nextPhone = parsed.contact || data.buyer.phone;
                  const nextAddress = parsed.address
                    ? parsed.country && !parsed.address.toLowerCase().includes(parsed.country.toLowerCase())
                      ? `${parsed.address}, ${parsed.country}`
                      : parsed.address
                    : data.buyer.address;
                  onBuyerReplace({
                    name: nextName,
                    contact: nextContact,
                    phone: nextPhone,
                    address: nextAddress,
                  });
                }}
              />
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <Field
              className="col-span-2"
              label="公司 / 名称"
              value={data[key].name}
              onChange={(v) => onPartyChange(key, "name", v)}
            />
            <Field
              label="联系人"
              value={data[key].contact}
              onChange={(v) => onPartyChange(key, "contact", v)}
            />
            <Field
              label="联系方式"
              value={data[key].phone}
              onChange={(v) => onPartyChange(key, "phone", v)}
            />
            <Field
              label="详细地址（含国家）"
              value={data[key].address}
              onChange={(v) => onPartyChange(key, "address", v)}
              className="col-span-2"
              wide
            />
          </div>
        </FormSection>
      ))}
    </div>
  );
}

export function PackingGroupsSection({
  data,
  cartonTemplates,
  packingEstimate,
  onApplyTemplate,
  onUpdateGroup,
  onChangeData,
  onAddGroup,
}: {
  data: TradeData;
  cartonTemplates: CartonTemplate[];
  packingEstimate: ReturnType<typeof estimatePackingLoad> | null;
  onApplyTemplate: (index: number, templateId: string) => void;
  onUpdateGroup: (index: number, key: keyof TradeData["packing_groups"][number], value: string) => void;
  onChangeData: (next: TradeData) => void;
  onAddGroup: () => void;
}) {
  return (
    <FormSection
      title="实际装箱资料"
      description="重量填单箱 kg，外箱长宽高填 cm。可一键套用常用箱规模板，自动实时核算 CBM 与整柜装载率。"
    >
      {packingEstimate && packingEstimate.totalCartons > 0 ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200/80 bg-blue-50/70 px-3.5 py-2 text-xs text-slate-700">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold text-blue-950">
              合计 {packingEstimate.totalCartons} 箱 · {packingEstimate.totalCbm.toFixed(3)} CBM · 毛重 {packingEstimate.totalGrossKg} kg
            </span>
            {packingEstimate.containers.map((c) => (
              <span key={c.code} className="rounded-full bg-white px-2 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200">
                {c.code}: {c.effectivePct}%
              </span>
            ))}
          </div>
          <Link href="/trade-documents/calculator" className="font-semibold text-blue-700 hover:underline">
            打开装柜估算器 →
          </Link>
        </div>
      ) : null}
      <div className="space-y-4">
        {data.packing_groups.map((g, i) => {
          const lineSummary = packingEstimate?.lines[i];
          return (
            <div key={g.id} className="rounded-lg border border-slate-200 p-3">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">装箱组 {i + 1}</span>
                  {lineSummary && lineSummary.totalCbm > 0 ? (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                      小计 {lineSummary.totalCbm.toFixed(3)} CBM · 毛重 {lineSummary.totalGrossKg} kg
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`装箱组 ${i + 1} 套用箱规`}
                    className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-700"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        onApplyTemplate(i, e.target.value);
                        e.target.value = "";
                      }
                    }}
                  >
                    <option value="">套用常用箱规…</option>
                    {cartonTemplates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name} ({tpl.length}×{tpl.width}×{tpl.height})
                      </option>
                    ))}
                  </select>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      onChangeData({
                        ...data,
                        packing_groups: data.packing_groups.filter((_, j) => i !== j),
                        items: data.items.map((x) =>
                          x.packing_group === g.id ? { ...x, packing_group: "" } : x,
                        ),
                      })
                    }
                  >
                    移除
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
                {(
                  [
                    ["label", "组名称 / 箱号"],
                    ["cartons", "箱数"],
                    ["gross_weight", "单箱毛重 kg"],
                    ["net_weight", "单箱净重 kg"],
                    ["length", "外箱长 cm"],
                    ["width", "外箱宽 cm"],
                    ["height", "外箱高 cm"],
                  ] as const
                ).map(([key, label]) => (
                  <Field
                    key={key}
                    className={key === "label" ? "col-span-2" : ""}
                    label={label}
                    type={key === "label" ? "text" : "number"}
                    value={g[key]}
                    onChange={(v) => onUpdateGroup(i, key, v)}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={onAddGroup}>
          添加装箱组
        </Button>
        <Button href="/trade-documents/settings" variant="ghost">
          管理常用箱规
        </Button>
      </div>
    </FormSection>
  );
}

export function BankAndTermsSection({
  data,
  settings,
  bankOpen,
  onToggleBank,
  onSelectBank,
  onPatch,
}: {
  data: TradeData;
  settings: TradeSettings;
  bankOpen: boolean;
  onToggleBank: (open: boolean) => void;
  onSelectBank: (id: string) => void;
  onPatch: <K extends keyof TradeData>(key: K, value: TradeData[K]) => void;
}) {
  return (
    <>
      <FormSection
        title="收款账户"
        description="PI、CI 共用币种账户；已保存单据保留本单资料，可编辑或手动覆盖。"
      >
        <label className={`${tradeLabelClassName} max-w-md`}>
          银行配置
          <select
            aria-label="银行配置"
            className={tradeInputClassName}
            value={data.bank_profile_id}
            onChange={(e) => onSelectBank(e.target.value)}
          >
            <option value="">本单手动填写</option>
            {data.bank_profile_id &&
              !settings.banks.some((b) => b.id === data.bank_profile_id) && (
                <option value={data.bank_profile_id}>
                  本单已保存账户（{data.currency}）
                </option>
              )}
            {settings.banks
              .filter((b) => b.currency === data.currency)
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
          </select>
        </label>
        <details
          className="mt-2"
          open={bankOpen}
          onToggle={(e) => onToggleBank(e.currentTarget.open)}
        >
          <summary className="cursor-pointer text-xs font-medium text-blue-700">
            编辑本单账户 / 手动覆盖
          </summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {(
              [
                ["bank_name", "银行名称"],
                ["account_name", "账户名称"],
                ["account_no", "账号"],
                ["swift", "SWIFT / 本地代码"],
                ["address", "银行地址"],
                ["remark", "银行备注"],
              ] as const
            ).map(([key, label]) => (
              <Field
                key={key}
                label={label}
                value={data.bank[key]}
                onChange={(v) => onPatch("bank", { ...data.bank, [key]: v })}
                className="sm:col-span-2"
                rows={key === "account_name" ? 1 : 2}
                wide={key === "address" || key === "account_name"}
              />
            ))}
            <Field
              label="手动覆盖完整银行信息（可选）"
              value={data.bank_override}
              onChange={(v) => onPatch("bank_override", v)}
              className="sm:col-span-2 xl:col-span-4"
              wide
            />
          </div>
        </details>
      </FormSection>
      <details className="rounded-xl border border-slate-200 bg-white/95 p-3 sm:p-4">
        <summary className="cursor-pointer text-sm font-semibold text-slate-950">
          条款{" "}
          <span className="ml-2 text-xs font-normal text-slate-500">
            {data.terms.filter(Boolean).length} 条 · 点击编辑
          </span>
        </summary>
        <div className="mt-2">
          <label className={tradeLabelClassName}>
            每行一条，最多四条
            <textarea
              aria-label="每行一条，最多四条"
              rows={5}
              className={tradeTextareaClassName}
              value={data.terms.join("\n")}
              onChange={(e) => onPatch("terms", e.target.value.split("\n"))}
            />
          </label>
        </div>
      </details>
    </>
  );
}

export { emptyGroup };
