"use client";

import { useState, useTransition } from "react";
import { calculateCosts, money, sampleBalance, type CostDraft, type CostSheet } from "@/lib/order-costs";
import { Badge, Button, inputClassName } from "./ui";

function Amount({
  title,
  value,
  change,
}: {
  title: string;
  value: number | null;
  change: (value: number | null) => void;
}) {
  return (
    <input
      aria-label={title}
      className={inputClassName + " text-right tabular-nums"}
      type="number"
      min="0"
      max="999999999999.99"
      step="0.01"
      placeholder="未填"
      defaultValue={value ?? ""}
      onChange={(event) => change(event.target.value === "" ? null : event.target.valueAsNumber)}
    />
  );
}

export function OrderCostEditor({
  sheet,
  saveAction,
}: {
  sheet: CostSheet;
  saveAction: (draft: CostDraft, verified: boolean) => Promise<string | null>;
}) {
  const [draft, setDraft] = useState<CostDraft>(() => ({
    lines: sheet.lines,
    shipping: sheet.shipping,
    processing: sheet.processing,
    other: sheet.other,
  }));
  const [verified, setVerified] = useState(sheet.verified);
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const result = calculateCosts(draft, sheet.sales, sheet.quantity);
  const ready = result.contribution != null;
  function change(patch: Partial<CostDraft>) {
    setDraft({ ...draft, ...patch });
    setVerified(false);
    setNotice("");
    setError("");
  }
  return (
    <details className="my-5 rounded-2xl border border-slate-200 bg-white text-sm shadow-sm">
      <summary className="cursor-pointer px-5 py-4 font-semibold">
        成本与利润　
        <Badge tone={ready ? (verified ? "success" : "info") : "warning"}>
          {ready
            ? (verified ? "已核实" : "估算") + " · 直接贡献 " + money(result.contribution)
            : "待核算（已填 " + result.filled + "/" + draft.lines.length + " 款）"}
        </Badge>
      </summary>
      <form
        className="border-t border-slate-100 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          start(async () => {
            setNotice("");
            setError("");
            try {
              const message = await saveAction(draft, verified);
              if (message) setError(message);
              else setNotice("成本已保存");
            } catch {
              setError("保存失败，请刷新后重试");
            }
          });
        }}
      >
        <fieldset disabled={pending} className="min-w-0 space-y-5">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[500px] text-right tabular-nums">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  {["款号 / 规格", "数量", "成交单价", "成本单价 ¥", "单款毛利"].map((label) => (
                    <th className="whitespace-nowrap px-2 py-3 font-medium first:text-left" key={label}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {draft.lines.map((line, index) => (
                  <tr key={line.id} className="border-b border-slate-100">
                    <td className="max-w-56 break-words p-2 text-left font-medium">{line.style}</td>
                    <td className="p-2">{line.units}</td>
                    <td className="p-2">{line.units ? money(line.sales / line.units) : "—"}</td>
                    <td className="w-36 p-2">
                      <Amount
                        title={line.style + " 成本单价"}
                        value={line.cost}
                        change={(cost) =>
                          change({ lines: draft.lines.map((l) => (l.id === line.id ? { ...l, cost } : l)) })
                        }
                      />
                    </td>
                    <td className="p-2">{money(result.margins[index])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {(
              [
                ["shipping", "卖方运费"],
                ["processing", "额外加工 / 返工费"],
                ["other", "其他直接费用"],
              ] as const
            ).map(([key, title]) => (
              <label key={key}>
                {title} ¥
                <Amount title={title} value={draft[key]} change={(value) => change({ [key]: value })} />
              </label>
            ))}
          </div>
          <p className="text-xs text-slate-500">
            卖方不承担运费请填 0。加工和其他费用可留空，仅扣除已填费用。单款毛利按成交小计扣除货品成本计算。
          </p>
          <dl className="grid grid-cols-2 gap-4 rounded-xl bg-blue-50/70 p-4 sm:grid-cols-4">
            {(
              [
                ["有效成交额", sheet.sales],
                ["货品成本", result.goods],
                ["直接费用", result.fees],
                ["订单直接贡献", result.contribution],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-slate-600">{label}</dt>
                <dd
                  className={
                    "mt-1 text-lg font-semibold tabular-nums " +
                    (value != null && value < 0 ? "text-rose-700" : "text-blue-950")
                  }
                >
                  {money(value)}
                </dd>
              </div>
            ))}
          </dl>
          {sheet.sample !== undefined && (
            <p className="text-slate-600">
              {sheet.sample ? (
                <>
                  关联样品净收支 <strong>{money(sampleBalance(sheet.sample))}</strong>　净实收{" "}
                  {money(sheet.sample.net)} − 已抵扣 / 折价 {money(sheet.sample.used)} − 快递费{" "}
                  {money(sheet.sample.express)}。单独展示，不计入订单贡献。
                </>
              ) : (
                "关联样品收支暂不可用"
              )}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit">{pending ? "保存中…" : "保存成本"}</Button>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ready && verified}
                disabled={!ready}
                onChange={(event) => {
                  setVerified(event.target.checked);
                  setNotice("");
                }}
              />
              已核实全部成本与费用
            </label>
            <span role="status" className={error ? "text-rose-700" : "text-emerald-700"}>
              {error || notice}
            </span>
          </div>
        </fieldset>
      </form>
    </details>
  );
}
