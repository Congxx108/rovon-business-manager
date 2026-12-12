"use client";
import { useState } from "react";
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
  type BankProfile,
  type CartonTemplate,
  type TradeSettings,
} from "@/lib/trade-documents/model";
export function TradeSettingsEditor({
  initial,
  revision: initialRevision,
}: {
  initial: TradeSettings;
  revision: number;
}) {
  const [data, setData] = useState(initial),
    [revision, setRevision] = useState(initialRevision),
    [selected, setSelected] = useState(initial.banks[0]?.id ?? ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const bank = data.banks.find((b) => b.id === selected);
  const cartonTemplates = data.carton_templates ?? [];
  function updateCarton(index: number, key: keyof CartonTemplate, value: string) {
    setData({
      ...data,
      carton_templates: cartonTemplates.map((item, idx) =>
        idx === index ? { ...item, [key]: value } : item,
      ),
    });
  }
  function addCarton() {
    setData({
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
    setData({
      ...data,
      carton_templates: cartonTemplates.filter((_, idx) => idx !== index),
    });
  }
  function loadDefaultCartons() {
    setData({
      ...data,
      carton_templates: DEFAULT_CARTON_TEMPLATES.map((t) => ({ ...t })),
    });
  }
  function updateBank<K extends keyof BankProfile>(
    key: K,
    value: BankProfile[K],
  ) {
    setData({
      ...data,
      banks: data.banks.map((b) =>
        b.id === selected ? { ...b, [key]: value } : b,
      ),
    });
  }
  function addBank() {
    const id = crypto.randomUUID();
    setData({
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
        <div
          role="alert"
          className="rounded-lg bg-rose-50 p-4 text-sm text-rose-800"
        >
          {error}
        </div>
      )}
      {message && (
        <div
          role="status"
          className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800"
        >
          {message}
        </div>
      )}
      <fieldset disabled={busy} className="space-y-5">
        <FormSection
          title="公司信息"
          description="作为新单据的默认卖方资料；已有单据保存自己的副本。"
        >
          <div className="grid gap-3 md:grid-cols-2">
            {(
              [
                ["name", "公司名称"],
                ["contact", "联系人"],
                ["phone", "联系电话"],
                ["address", "详细地址"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className={labelClassName}>
                {label}
                <input
                  className={inputClassName}
                  value={data.seller[key]}
                  onChange={(e) =>
                    setData({
                      ...data,
                      seller: { ...data.seller, [key]: e.target.value },
                    })
                  }
                />
              </label>
            ))}
          </div>
        </FormSection>
        <FormSection
          title="币种与银行账户"
          description="PI、CI 共用同一套按币种配置的银行账户。单据币种与订单收款币种独立。"
        >
          <label className={labelClassName}>
            可选币种（逗号分隔）
            <input
              className={inputClassName}
              value={data.currencies.join(",")}
              onChange={(e) =>
                setData({
                  ...data,
                  currencies: e.target.value
                    .split(/[,，]/)
                    .map((x) => x.trim()),
                })
              }
            />
          </label>
          <div className="mt-4 flex flex-wrap gap-3">
            <select
              aria-label="选择银行配置"
              className={`${inputClassName} mt-0 max-w-lg`}
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">选择账户</option>
              {data.banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} · {b.currency}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              disabled={data.banks.length >= 60}
              onClick={addBank}
            >
              添加账户
            </Button>
          </div>
          {bank && (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {(
                [
                  ["name", "配置名称"],
                  ["currency", "币种代码"],
                  ["bank_name", "银行名称"],
                  ["account_name", "账户名称"],
                  ["account_no", "账号"],
                  ["swift", "SWIFT / 本地代码"],
                  ["address", "银行地址"],
                  ["remark", "备注"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className={labelClassName}>
                  {label}
                  <textarea
                    aria-label={label}
                    className={textareaClassName}
                    rows={key === "address" || key === "account_name" ? 3 : 1}
                    value={bank[key]}
                    onChange={(e) => updateBank(key, e.target.value)}
                  />
                </label>
              ))}
              <Button
                variant="ghost"
                onClick={() => {
                  setData({
                    ...data,
                    banks: data.banks.filter((b) => b.id !== selected),
                  });
                  setSelected("");
                }}
              >
                移除此配置
              </Button>
            </div>
          )}
        </FormSection>
        <FormSection
          title="常用外箱规格模板"
          description="供装箱单快速套用和售前「装柜 / CBM 估算」使用，输入箱数即可自动计算总毛重和体积。"
        >
          <div className="mb-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={cartonTemplates.length >= 40}
              onClick={addCarton}
            >
              添加箱规模板
            </Button>
            {cartonTemplates.length === 0 ? (
              <Button
                type="button"
                variant="ghost"
                onClick={loadDefaultCartons}
              >
                载入包包厂常用默认箱规
              </Button>
            ) : null}
          </div>
          {cartonTemplates.length === 0 ? (
            <p className="text-sm text-slate-500">
              尚未自定义箱规模板（未配置时，装箱单和估算器会自动提供 3 套包包厂默认箱规作为快捷参考）。
            </p>
          ) : (
            <div className="space-y-3">
              {cartonTemplates.map((tpl, idx) => (
                <div
                  key={tpl.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600">
                      箱规模板 {idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeCarton(idx)}
                      className="text-xs font-semibold text-rose-700 hover:underline"
                    >
                      移除
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                    <label className={`${labelClassName} col-span-2 sm:col-span-2 lg:col-span-1`}>
                      模板名称
                      <input
                        className={inputClassName}
                        value={tpl.name}
                        onChange={(e) => updateCarton(idx, "name", e.target.value)}
                      />
                    </label>
                    <label className={labelClassName}>
                      长 cm
                      <input
                        className={inputClassName}
                        type="number"
                        step="any"
                        min="0"
                        value={tpl.length}
                        onChange={(e) => updateCarton(idx, "length", e.target.value)}
                      />
                    </label>
                    <label className={labelClassName}>
                      宽 cm
                      <input
                        className={inputClassName}
                        type="number"
                        step="any"
                        min="0"
                        value={tpl.width}
                        onChange={(e) => updateCarton(idx, "width", e.target.value)}
                      />
                    </label>
                    <label className={labelClassName}>
                      高 cm
                      <input
                        className={inputClassName}
                        type="number"
                        step="any"
                        min="0"
                        value={tpl.height}
                        onChange={(e) => updateCarton(idx, "height", e.target.value)}
                      />
                    </label>
                    <label className={labelClassName}>
                      参考毛重 kg
                      <input
                        className={inputClassName}
                        type="number"
                        step="any"
                        min="0"
                        value={tpl.gross_weight}
                        onChange={(e) => updateCarton(idx, "gross_weight", e.target.value)}
                      />
                    </label>
                    <label className={labelClassName}>
                      参考净重 kg
                      <input
                        className={inputClassName}
                        type="number"
                        step="any"
                        min="0"
                        value={tpl.net_weight}
                        onChange={(e) => updateCarton(idx, "net_weight", e.target.value)}
                      />
                    </label>
                    <label className={labelClassName}>
                      参考装箱数 pcs
                      <input
                        className={inputClassName}
                        type="number"
                        step="1"
                        min="0"
                        value={tpl.pcs_per_carton}
                        onChange={(e) => updateCarton(idx, "pcs_per_carton", e.target.value)}
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </FormSection>
        <FormSection title="常用条款">
          <label className={labelClassName}>
            每行一条，最多四条
            <textarea
              rows={6}
              className={textareaClassName}
              value={data.terms.join("\n")}
              onChange={(e) =>
                setData({ ...data, terms: e.target.value.split("\n") })
              }
            />
          </label>
        </FormSection>
      </fieldset>
      <div className="sticky bottom-3 flex gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-lg">
        <Button disabled={busy} onClick={() => void save()}>
          {busy ? "保存中…" : "保存设置"}
        </Button>
        <Button href="/trade-documents" variant="secondary">
          返回单据
        </Button>
      </div>
    </div>
  );
}
