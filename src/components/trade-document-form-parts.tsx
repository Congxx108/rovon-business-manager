"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { TextParseHelper } from "@/components/text-parse-helper";
import { TradeCustomerCombobox } from "@/components/trade-document-customer-picker";
import {
  Button,
  inputClassName as baseInputClassName,
  textareaClassName as baseTextareaClassName,
} from "@/components/ui";
import type { TradeCustomerOption } from "@/lib/data";
import type { estimatePackingLoad } from "@/lib/packing-estimator";
import {
  emptyGroup,
  resolveSellerProfiles,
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
  sectionId,
  highlighted = false,
  action,
  children,
}: {
  title: string;
  description?: string;
  sectionId?: string;
  highlighted?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      data-editor-section={sectionId}
      className={`min-w-0 rounded-xl border bg-white/95 p-3 shadow-sm transition sm:p-4 ${
        highlighted
          ? "border-blue-500 ring-2 ring-blue-500/20"
          : "border-slate-200/80"
      }`}
    >
      <div className="mb-2.5 flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-950">{title}</h2>
          {description && (
            <p className="mt-0.5 text-xs leading-5 text-slate-500">{description}</p>
          )}
        </div>
        {action}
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
  settings,
  customers,
  selectedCustomerId,
  locked,
  sellerOpen,
  highlightedSection,
  onToggleSeller,
  onSelectSellerProfile,
  onSelectCustomer,
  onClearCustomer,
  onPartyChange,
  onBuyerReplace,
}: {
  data: TradeData;
  settings: TradeSettings;
  customers: TradeCustomerOption[];
  selectedCustomerId: string | null;
  locked: boolean;
  sellerOpen: boolean;
  highlightedSection?: string | null;
  onToggleSeller: (open: boolean) => void;
  onSelectSellerProfile: (profileId: string) => void;
  onSelectCustomer: (customer: TradeCustomerOption) => void;
  onClearCustomer: () => void;
  onPartyChange: (key: "buyer" | "seller", field: keyof Seller, value: string) => void;
  onBuyerReplace: (next: Seller) => void;
}) {
  const sellerProfiles = resolveSellerProfiles(settings);
  const currentSellerProfileId =
    data.seller_profile_id && sellerProfiles.some((p) => p.id === data.seller_profile_id)
      ? data.seller_profile_id
      : sellerProfiles.find((p) => p.name === data.seller.name)?.id ?? "";

  return (
    <div className="space-y-3">
      {/* Buyer Card — High-Frequency Primary Input */}
      <FormSection
        title="买方资料"
        sectionId="buyer"
        highlighted={highlightedSection === "buyer"}
        description="支持选老客户一键带入抬头与默认条款，或粘贴客户名片由 AI 自动拆分。"
      >
        {!locked ? (
          <div className="mb-2.5 grid gap-2 sm:grid-cols-2">
            {customers.length > 0 ? (
              <div className={tradeLabelClassName}>
                <span>关联客户（一键带入）</span>
                <TradeCustomerCombobox
                  customers={customers}
                  value={selectedCustomerId}
                  onSelect={onSelectCustomer}
                  onClear={onClearCustomer}
                  disabled={locked}
                />
              </div>
            ) : null}
            <div className={customers.length > 0 ? "flex items-end" : ""}>
              <div className="w-full">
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
            </div>
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Field
            className="col-span-2"
            label="公司 / 名称"
            value={data.buyer.name}
            onChange={(v) => onPartyChange("buyer", "name", v)}
          />
          <Field
            label="联系人"
            value={data.buyer.contact}
            onChange={(v) => onPartyChange("buyer", "contact", v)}
          />
          <Field
            label="联系方式"
            value={data.buyer.phone}
            onChange={(v) => onPartyChange("buyer", "phone", v)}
          />
          <Field
            label="详细地址（含国家）"
            value={data.buyer.address}
            onChange={(v) => onPartyChange("buyer", "address", v)}
            className="col-span-2 sm:col-span-4"
            wide
          />
        </div>
      </FormSection>

      {/* Seller Profile Selector — Compact by Default, Expandable to Fine-Tune */}
      <section
        data-editor-section="seller"
        className={`min-w-0 rounded-xl border bg-white/95 p-3 shadow-sm transition sm:px-4 sm:py-3 ${
          highlightedSection === "seller"
            ? "border-blue-500 ring-2 ring-blue-500/20"
            : "border-slate-200/80"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-950">卖方抬头档案</h2>
              <span className="truncate text-xs text-slate-500">
                {data.seller.name || "未填写卖方名称"}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {sellerProfiles.length > 1 ? (
              <select
                aria-label="切换卖方公司档案"
                disabled={locked}
                value={currentSellerProfileId}
                onChange={(e) => {
                  if (e.target.value) onSelectSellerProfile(e.target.value);
                }}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
              >
                {!currentSellerProfileId ? <option value="">本单自定义抬头</option> : null}
                {sellerProfiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.label}
                  </option>
                ))}
              </select>
            ) : null}
            <Link
              href="/trade-documents/settings"
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              管理抬头
            </Link>
          </div>
        </div>
        <details
          className="mt-2"
          open={sellerOpen}
          onToggle={(e) => onToggleSeller(e.currentTarget.open)}
        >
          <summary className="cursor-pointer text-xs font-medium text-slate-600 hover:text-blue-700">
            {sellerOpen ? "收起本单卖方详情" : "展开微调本单卖方地址 / 联系人 / 电话"}
          </summary>
          <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5">
            <Field
              className="col-span-2"
              label="卖方公司名称"
              value={data.seller.name}
              onChange={(v) => onPartyChange("seller", "name", v)}
            />
            <Field
              label="联系人"
              value={data.seller.contact}
              onChange={(v) => onPartyChange("seller", "contact", v)}
            />
            <Field
              label="联系方式"
              value={data.seller.phone}
              onChange={(v) => onPartyChange("seller", "phone", v)}
            />
            <Field
              label="详细地址"
              value={data.seller.address}
              onChange={(v) => onPartyChange("seller", "address", v)}
              className="col-span-2"
              wide
            />
          </div>
        </details>
      </section>
    </div>
  );
}

export function PackingGroupsSection({
  data,
  cartonTemplates,
  packingEstimate,
  highlighted = false,
  onApplyTemplate,
  onUpdateGroup,
  onChangeData,
  onAddGroup,
}: {
  data: TradeData;
  cartonTemplates: CartonTemplate[];
  packingEstimate: ReturnType<typeof estimatePackingLoad> | null;
  highlighted?: boolean;
  onApplyTemplate: (index: number, templateId: string) => void;
  onUpdateGroup: (index: number, key: keyof TradeData["packing_groups"][number], value: string) => void;
  onChangeData: (next: TradeData) => void;
  onAddGroup: () => void;
}) {
  return (
    <FormSection
      title="实际装箱资料"
      sectionId="packing"
      highlighted={highlighted}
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
  clausesOpen,
  highlightedSection,
  onToggleBank,
  onToggleClauses,
  onSelectBank,
  onPatch,
}: {
  data: TradeData;
  settings: TradeSettings;
  bankOpen: boolean;
  clausesOpen: boolean;
  highlightedSection?: string | null;
  onToggleBank: (open: boolean) => void;
  onToggleClauses: (open: boolean) => void;
  onSelectBank: (id: string) => void;
  onPatch: <K extends keyof TradeData>(key: K, value: TradeData[K]) => void;
}) {
  return (
    <>
      <FormSection
        title="收款账户"
        sectionId="bank"
        highlighted={highlightedSection === "bank"}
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
      <details
        data-editor-section="clauses"
        open={clausesOpen}
        onToggle={(e) => onToggleClauses(e.currentTarget.open)}
        className={`rounded-xl border bg-white/95 p-3 transition sm:p-4 ${
          highlightedSection === "clauses"
            ? "border-blue-500 ring-2 ring-blue-500/20"
            : "border-slate-200"
        }`}
      >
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
