"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  Button,
  FormSection,
  inputClassName,
  labelClassName,
  textareaClassName,
} from "@/components/ui";
import {
  DEFAULT_CARTON_TEMPLATES,
  EMPTY_BANK,
  resolveSellerProfiles,
  type BankProfile,
  type CartonTemplate,
  type SellerProfile,
  type TradeSettings,
} from "@/lib/trade-documents/model";

const cellInput =
  "h-9 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-950 transition placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-3 focus:ring-blue-600/10";

export function TradeSettingsEditor({
  initial,
  revision: initialRevision,
}: {
  initial: TradeSettings;
  revision: number;
}) {
  const [data, setData] = useState<TradeSettings>(() => ({
      ...initial,
      seller_profiles: resolveSellerProfiles(initial),
    })),
    [revision, setRevision] = useState(initialRevision),
    [selectedSellerId, setSelectedSellerId] = useState(
      () => resolveSellerProfiles(initial)[0]?.id ?? "seller-default",
    ),
    [selected, setSelected] = useState(initial.banks[0]?.id ?? ""),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");

  const sellerProfiles = data.seller_profiles ?? resolveSellerProfiles(data);
  const activeSeller = sellerProfiles.find((s) => s.id === selectedSellerId) ?? sellerProfiles[0];
  const bank = data.banks.find((b) => b.id === selected);
  const cartonTemplates = data.carton_templates ?? [];

  function change(next: TradeSettings) {
    setData(next);
    setDirty(true);
  }

  function updateSellerProfiles(nextProfiles: SellerProfile[]) {
    const primary = nextProfiles[0];
    change({
      ...data,
      seller_profiles: nextProfiles,
      seller: primary
        ? {
            name: primary.name,
            address: primary.address,
            contact: primary.contact,
            phone: primary.phone,
          }
        : data.seller,
    });
  }

  function updateActiveSeller<K extends keyof SellerProfile>(key: K, value: SellerProfile[K]) {
    if (!activeSeller) return;
    updateSellerProfiles(
      sellerProfiles.map((p) => (p.id === activeSeller.id ? { ...p, [key]: value } : p)),
    );
  }

  function addSellerProfile() {
    const id = `seller-${crypto.randomUUID().slice(0, 8)}`;
    const next: SellerProfile = {
      id,
      label: `卖方抬头 ${sellerProfiles.length + 1}`,
      name: "",
      contact: activeSeller?.contact ?? "",
      phone: activeSeller?.phone ?? "",
      address: "",
    };
    updateSellerProfiles([...sellerProfiles, next]);
    setSelectedSellerId(id);
  }

  function setPrimarySellerProfile(id: string) {
    const target = sellerProfiles.find((p) => p.id === id);
    if (!target) return;
    updateSellerProfiles([target, ...sellerProfiles.filter((p) => p.id !== id)]);
  }

  function removeActiveSeller() {
    if (!activeSeller || sellerProfiles.length <= 1) return;
    if (!window.confirm(`移除卖方抬头「${activeSeller.label}」？历史单据不受影响。`)) return;
    const nextProfiles = sellerProfiles.filter((p) => p.id !== activeSeller.id);
    updateSellerProfiles(nextProfiles);
    setSelectedSellerId(nextProfiles[0]?.id ?? "");
  }

  function updateCarton(index: number, key: keyof CartonTemplate, value: string) {
    change({
      ...data,
      carton_templates: cartonTemplates.map((item, idx) =>
        idx === index ? { ...item, [key]: value } : item,
      ),
    });
  }

  function addCarton() {
    change({
      ...data,
      carton_templates: [
        ...cartonTemplates,
        {
          id: `ctn-${crypto.randomUUID().slice(0, 8)}`,
          name: `常用箱规 ${cartonTemplates.length + 1}`,
          length: "60",
          width: "40",
          height: "50",
          gross_weight: "",
          net_weight: "",
          pcs_per_carton: "",
        },
      ],
    });
  }

  function removeCarton(index: number) {
    const target = cartonTemplates[index];
    if (!window.confirm(`移除箱规模板「${target?.name || index + 1}」？`)) return;
    change({
      ...data,
      carton_templates: cartonTemplates.filter((_, idx) => idx !== index),
    });
  }

  function loadDefaultCartons() {
    change({
      ...data,
      carton_templates: DEFAULT_CARTON_TEMPLATES.map((t) => ({ ...t })),
    });
  }

  function updateBank<K extends keyof BankProfile>(key: K, value: BankProfile[K]) {
    change({
      ...data,
      banks: data.banks.map((b) => (b.id === selected ? { ...b, [key]: value } : b)),
    });
  }

  function addBank() {
    const id = crypto.randomUUID();
    change({
      ...data,
      banks: [
        ...data.banks,
        {
          id,
          name: "新收款账户",
          currency: "USD",
          ...EMPTY_BANK,
        },
      ],
    });
    setSelected(id);
  }

  function removeSelectedBank() {
    if (!bank) return;
    if (!window.confirm(`移除收款账户「${bank.name}（${bank.currency}）」？历史单据不受影响。`)) return;
    const nextBanks = data.banks.filter((b) => b.id !== selected);
    change({ ...data, banks: nextBanks });
    setSelected(nextBanks[0]?.id ?? "");
  }

  async function save() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const r = await fetch("/api/trade-documents/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ revision, data }),
        }),
        json = await r.json();
      if (!r.ok) throw new Error(json.error);
      setRevision(json.revision);
      setDirty(false);
      setMessage("设置已保存。已有单据及历史 PDF 保持原资料。");
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      <fieldset disabled={busy} className="space-y-5">
        <FormSection
          title="卖方公司抬头档案"
          description="可维护多套出口抬头（如工厂主体、义乌主体、离岸抬头）。第一套作为新单据默认卖方资料；已有单据保存独立副本，不受后续修改影响。"
        >
          <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
            <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 p-2">
              <div className="mb-2 flex items-center justify-between px-1.5">
                <span className="text-xs font-semibold text-slate-600">
                  已配置抬头（{sellerProfiles.length}）
                </span>
                <button
                  type="button"
                  disabled={sellerProfiles.length >= 20}
                  onClick={addSellerProfile}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-blue-200 bg-white px-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-40"
                >
                  <Plus className="size-3" />
                  添加
                </button>
              </div>
              <div className="space-y-1">
                {sellerProfiles.map((profile, idx) => {
                  const active = profile.id === activeSeller?.id;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => setSelectedSellerId(profile.id)}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                        active
                          ? "bg-[#0f274a] font-semibold text-white shadow-xs"
                          : "bg-white/80 text-slate-700 hover:bg-white hover:text-slate-950"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate">{profile.label || "未命名抬头"}</div>
                        <div
                          className={`mt-0.5 truncate text-[10px] ${
                            active ? "text-blue-200" : "text-slate-400"
                          }`}
                        >
                          {profile.name || "未填公司名"}
                        </div>
                      </div>
                      {idx === 0 ? (
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            active ? "bg-white/20 text-white" : "bg-blue-50 text-blue-700"
                          }`}
                        >
                          默认
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {activeSeller ? (
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="text-sm font-semibold text-slate-900">
                    {activeSeller.label || "编辑抬头"}
                  </div>
                  <div className="flex items-center gap-2">
                    {sellerProfiles[0]?.id !== activeSeller.id ? (
                      <button
                        type="button"
                        onClick={() => setPrimarySellerProfile(activeSeller.id)}
                        className="inline-flex h-7 cursor-pointer items-center rounded-md border border-blue-200 bg-blue-50 px-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        设为默认抬头
                      </button>
                    ) : null}
                    {sellerProfiles.length > 1 ? (
                      <button
                        type="button"
                        onClick={removeActiveSeller}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="size-3.5" />
                        移除
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <label className={labelClassName}>
                    档案简称（下拉菜单显示）
                    <input
                      className={inputClassName}
                      value={activeSeller.label}
                      placeholder="如：白沟工厂抬头 / 义乌公司抬头"
                      onChange={(e) => updateActiveSeller("label", e.target.value)}
                    />
                  </label>
                  <label className={labelClassName}>
                    单据公司全称
                    <input
                      className={inputClassName}
                      value={activeSeller.name}
                      onChange={(e) => updateActiveSeller("name", e.target.value)}
                    />
                  </label>
                  <label className={labelClassName}>
                    联系人
                    <input
                      className={inputClassName}
                      value={activeSeller.contact}
                      onChange={(e) => updateActiveSeller("contact", e.target.value)}
                    />
                  </label>
                  <label className={labelClassName}>
                    联系电话
                    <input
                      className={inputClassName}
                      value={activeSeller.phone}
                      onChange={(e) => updateActiveSeller("phone", e.target.value)}
                    />
                  </label>
                  <label className={`${labelClassName} md:col-span-2`}>
                    详细地址
                    <input
                      className={inputClassName}
                      value={activeSeller.address}
                      onChange={(e) => updateActiveSeller("address", e.target.value)}
                    />
                  </label>
                </div>
              </div>
            ) : null}
          </div>
        </FormSection>

        <FormSection
          title="币种与共用收款银行账户"
          description="PI、CI 共用同一套按币种配置的银行账户。单据币种与订单收款币种独立。"
        >
          <label className={labelClassName}>
            可选币种（英文 3 字母，逗号分隔）
            <input
              className={inputClassName}
              value={data.currencies.join(", ")}
              onChange={(e) =>
                change({
                  ...data,
                  currencies: e.target.value.split(/[,，]/).map((x) => x.trim()),
                })
              }
            />
          </label>

          <div className="mt-4 grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
            {/* Left Account List */}
            <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 p-2">
              <div className="mb-2 flex items-center justify-between px-1.5">
                <span className="text-xs font-semibold text-slate-600">已配置账户（{data.banks.length}）</span>
                <button
                  type="button"
                  disabled={data.banks.length >= 60}
                  onClick={addBank}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-blue-200 bg-white px-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-40"
                >
                  <Plus className="size-3" />
                  添加
                </button>
              </div>
              <div className="max-h-[360px] space-y-1 overflow-y-auto">
                {data.banks.length ? (
                  data.banks.map((b) => {
                    const active = b.id === selected;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setSelected(b.id)}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                          active
                            ? "bg-[#0f274a] font-semibold text-white shadow-xs"
                            : "bg-white/80 text-slate-700 hover:bg-white hover:text-slate-950"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate">{b.name || "未命名账户"}</div>
                          <div className={`mt-0.5 truncate font-mono text-[10px] ${active ? "text-blue-200" : "text-slate-400"}`}>
                            {b.account_no ? `···${b.account_no.slice(-6)}` : "未填账号"}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                            active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {b.currency || "---"}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <p className="px-2 py-6 text-center text-xs text-slate-400">暂无银行配置，请点击右上角添加。</p>
                )}
              </div>
            </div>

            {/* Right Account Detail Form */}
            {bank ? (
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="text-sm font-semibold text-slate-900">
                    {bank.name || "编辑账户"} <span className="ml-1 font-mono text-xs text-blue-700">{bank.currency}</span>
                  </div>
                  <button
                    type="button"
                    onClick={removeSelectedBank}
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="size-3.5" />
                    移除此账户
                  </button>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <label className={labelClassName}>
                    配置名称
                    <input
                      className={inputClassName}
                      value={bank.name}
                      onChange={(e) => updateBank("name", e.target.value)}
                    />
                  </label>
                  <label className={labelClassName}>
                    币种代码
                    <input
                      className={`${inputClassName} font-mono uppercase`}
                      value={bank.currency}
                      onChange={(e) => updateBank("currency", e.target.value.toUpperCase())}
                    />
                  </label>
                  <label className={labelClassName}>
                    银行名称
                    <input
                      className={inputClassName}
                      value={bank.bank_name}
                      onChange={(e) => updateBank("bank_name", e.target.value)}
                    />
                  </label>
                  <label className={labelClassName}>
                    账号
                    <input
                      className={`${inputClassName} font-mono`}
                      value={bank.account_no}
                      onChange={(e) => updateBank("account_no", e.target.value)}
                    />
                  </label>
                  <label className={labelClassName}>
                    SWIFT / 本地代码
                    <input
                      className={`${inputClassName} font-mono`}
                      value={bank.swift}
                      onChange={(e) => updateBank("swift", e.target.value)}
                    />
                  </label>
                  <label className={labelClassName}>
                    账户名称
                    <input
                      className={inputClassName}
                      value={bank.account_name}
                      onChange={(e) => updateBank("account_name", e.target.value)}
                    />
                  </label>
                  <label className={`${labelClassName} md:col-span-2`}>
                    银行地址
                    <textarea
                      rows={2}
                      className={textareaClassName}
                      value={bank.address}
                      onChange={(e) => updateBank("address", e.target.value)}
                    />
                  </label>
                  <label className={`${labelClassName} md:col-span-2`}>
                    银行备注
                    <textarea
                      rows={2}
                      className={textareaClassName}
                      value={bank.remark}
                      onChange={(e) => updateBank("remark", e.target.value)}
                    />
                  </label>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/50 p-8 text-sm text-slate-400">
                请在左侧选择或添加一个收款银行账户
              </div>
            )}
          </div>
        </FormSection>

        <section className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm shadow-slate-200/70">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-slate-950">常用外箱规格模板</h2>
              <p className="mt-1 text-xs text-slate-500">
                供装箱单快速套用和售前「装柜 / CBM 估算」使用，输入尺寸实时预览单箱 CBM。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {cartonTemplates.length === 0 ? (
                <Button type="button" variant="ghost" onClick={loadDefaultCartons} className="h-8 px-2.5 text-xs">
                  载入包包厂默认箱规
                </Button>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                disabled={cartonTemplates.length >= 40}
                onClick={addCarton}
                className="h-8 gap-1 px-3 text-xs"
              >
                <Plus className="size-3.5" />
                添加箱规模板
              </Button>
            </div>
          </div>

          {cartonTemplates.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-6 text-center text-sm text-slate-500">
              尚未自定义箱规模板（未配置时，装箱单和估算器会自动提供 3 套包包厂默认箱规作为快捷参考）。
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200/90">
              <table className="w-full min-w-[820px] table-fixed text-left text-sm">
                <colgroup>
                  <col className="w-[24%]" />
                  <col className="w-[82px]" />
                  <col className="w-[82px]" />
                  <col className="w-[82px]" />
                  <col className="w-[90px]" />
                  <col className="w-[90px]" />
                  <col className="w-[86px]" />
                  <col className="w-[96px]" />
                  <col className="w-[56px]" />
                </colgroup>
                <thead className="border-b border-slate-200 bg-slate-50/95 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-2.5 py-2.5">模板名称</th>
                    <th className="px-2 py-2.5">长 cm</th>
                    <th className="px-2 py-2.5">宽 cm</th>
                    <th className="px-2 py-2.5">高 cm</th>
                    <th className="px-2 py-2.5">毛重 kg</th>
                    <th className="px-2 py-2.5">净重 kg</th>
                    <th className="px-2 py-2.5">件 / 箱</th>
                    <th className="px-2.5 py-2.5">单箱 CBM</th>
                    <th className="px-2 py-2.5 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {cartonTemplates.map((tpl, idx) => {
                    const l = Number(tpl.length) || 0;
                    const w = Number(tpl.width) || 0;
                    const h = Number(tpl.height) || 0;
                    const cbm = l > 0 && w > 0 && h > 0 ? ((l * w * h) / 1_000_000).toFixed(3) : "—";
                    return (
                      <tr key={tpl.id} className="hover:bg-blue-50/25">
                        <td className="px-2.5 py-2">
                          <input
                            aria-label={`箱规模板 ${idx + 1} 名称`}
                            className={cellInput}
                            value={tpl.name}
                            onChange={(e) => updateCarton(idx, "name", e.target.value)}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            aria-label={`箱规模板 ${idx + 1} 长`}
                            className={`${cellInput} tabular-nums`}
                            type="number"
                            step="any"
                            min="0"
                            value={tpl.length}
                            onChange={(e) => updateCarton(idx, "length", e.target.value)}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            aria-label={`箱规模板 ${idx + 1} 宽`}
                            className={`${cellInput} tabular-nums`}
                            type="number"
                            step="any"
                            min="0"
                            value={tpl.width}
                            onChange={(e) => updateCarton(idx, "width", e.target.value)}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            aria-label={`箱规模板 ${idx + 1} 高`}
                            className={`${cellInput} tabular-nums`}
                            type="number"
                            step="any"
                            min="0"
                            value={tpl.height}
                            onChange={(e) => updateCarton(idx, "height", e.target.value)}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            aria-label={`箱规模板 ${idx + 1} 毛重`}
                            className={`${cellInput} tabular-nums`}
                            type="number"
                            step="any"
                            min="0"
                            value={tpl.gross_weight}
                            onChange={(e) => updateCarton(idx, "gross_weight", e.target.value)}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            aria-label={`箱规模板 ${idx + 1} 净重`}
                            className={`${cellInput} tabular-nums`}
                            type="number"
                            step="any"
                            min="0"
                            value={tpl.net_weight}
                            onChange={(e) => updateCarton(idx, "net_weight", e.target.value)}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            aria-label={`箱规模板 ${idx + 1} 装箱数`}
                            className={`${cellInput} tabular-nums`}
                            type="number"
                            step="1"
                            min="0"
                            value={tpl.pcs_per_carton}
                            onChange={(e) => updateCarton(idx, "pcs_per_carton", e.target.value)}
                          />
                        </td>
                        <td className="px-2.5 py-2 font-medium text-slate-700 tabular-nums">{cbm}</td>
                        <td className="px-2 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => removeCarton(idx)}
                            title="移除此箱规"
                            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <FormSection title="常用条款">
          <label className={labelClassName}>
            每行一条，最多四条
            <textarea
              rows={5}
              className={textareaClassName}
              value={data.terms.join("\n")}
              onChange={(e) => change({ ...data, terms: e.target.value.split("\n") })}
            />
          </label>
        </FormSection>
      </fieldset>

      <div className="sticky bottom-2 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white/95 px-4 py-3 shadow-lg shadow-slate-900/10 backdrop-blur">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          {dirty ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 ring-1 ring-amber-200">
              <span className="size-1.5 rounded-full bg-amber-500" />
              有未保存更改
            </span>
          ) : (
            <span>已与服务端同步</span>
          )}
        </div>
        <div className="flex items-center gap-2.5">
          <Button href="/trade-documents" variant="secondary">
            返回单据
          </Button>
          <Button disabled={busy || !dirty} onClick={() => void save()}>
            {busy ? "保存中…" : "保存设置"}
          </Button>
        </div>
      </div>
    </div>
  );
}
