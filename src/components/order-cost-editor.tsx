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
      value={value ?? ""}
      onChange={(event) => change(event.target.value === "" ? null : event.target.valueAsNumber)}
    />
  );
}

export function OrderCostEditor({
  sheet,
  saveAction,
  defaultOpen = false,
}: {
  sheet: CostSheet;
  saveAction: (draft: CostDraft, verified: boolean) => Promise<string | null>;
  defaultOpen?: boolean;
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
  const fillableCount = draft.lines.filter((l) => l.cost == null && l.suggestedCost != null).length;

  function change(patch: Partial<CostDraft>) {
    setDraft({ ...draft, ...patch });
    setVerified(false);
    setNotice("");
    setError("");
  }

  function applyAllSuggested() {
    change({
      lines: draft.lines.map((l) =>
        l.cost == null && l.suggestedCost != null ? { ...l, cost: l.suggestedCost } : l,
      ),
    });
  }

  return (
    <details open={defaultOpen} className="my-4 rounded-2xl border border-slate-200 bg-white text-sm shadow-sm">
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-5 py-4 font-semibold">
        <span className="flex flex-wrap items-center gap-2">
          <span>成本与利润核算</span>
          <Badge tone={ready ? (verified ? "success" : "info") : "warning"}>
            {ready
              ? (verified ? "已核实" : "估算") + " · 直接贡献 " + money(result.contribution)
              : "待核算（已填 " + result.filled + "/" + draft.lines.length + " 款）"}
          </Badge>
        </span>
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
          {fillableCount > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2 text-xs text-blue-900">
              <span>检测到 {fillableCount} 款有历史成本或产品库参考成本，可一键带入后核对调整。</span>
              <button
                type="button"
                onClick={applyAllSuggested}
                className="inline-flex h-7 cursor-pointer items-center rounded-lg border border-blue-300 bg-white px-2.5 font-semibold text-blue-700 transition hover:bg-blue-100"
              >
                一键填入全部参考成本
              </button>
            </div>
          ) : null}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-right tabular-nums">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  {["款号 / 规格 / 生产来源", "数量", "成交单价", "成本单价 ¥", "单款毛利"].map((label) => (
                    <th className="whitespace-nowrap px-2 py-3 font-medium first:text-left" key={label}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {draft.lines.map((line, index) => (
                  <tr key={line.id} className="border-b border-slate-100">
                    <td className="max-w-64 break-words p-2 text-left">
                      <div className="font-medium text-slate-900">{line.style}</div>
                      {line.productionHint ? (
                        <div className="mt-0.5 text-[11px] text-indigo-700">{line.productionHint}</div>
                      ) : null}
                      {line.suggestedCost != null ? (
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                          <span>
                            {line.suggestedSource ?? "参考成本"}：¥{line.suggestedCost.toFixed(2)}
                          </span>
                          {line.cost !== line.suggestedCost ? (
                            <button
                              type="button"
                              onClick={() =>
                                change({
                                  lines: draft.lines.map((l) =>
                                    l.id === line.id ? { ...l, cost: line.suggestedCost! } : l,
                                  ),
                                })
                              }
                              className="cursor-pointer font-semibold text-blue-700 hover:underline"
                            >
                              带入
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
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
              <label key={key} className="block text-xs font-medium text-slate-700">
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

          {((sheet.waivedRmb ?? 0) > 0 || sheet.fxVarianceRmb != null) && result.contribution != null ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700 tabular-nums">
              <span className="font-semibold text-slate-900">实收口径补充：</span>
              {(sheet.waivedRmb ?? 0) > 0 ? (
                <span className="ml-2 text-amber-800">尾款减免 -{money(sheet.waivedRmb!)}</span>
              ) : null}
              {sheet.fxVarianceRmb != null ? (
                <span className={`ml-2 ${sheet.fxVarianceRmb < 0 ? "text-rose-700" : "text-emerald-700"}`}>
                  外币实收汇差 {sheet.fxVarianceRmb >= 0 ? "+" : ""}
                  {money(sheet.fxVarianceRmb)}
                </span>
              ) : null}
              <span className="ml-2 font-semibold text-slate-950">
                · 扣减后实际净贡献{" "}
                {money(result.contribution - (sheet.waivedRmb ?? 0) + (sheet.fxVarianceRmb ?? 0))}
              </span>
            </div>
          ) : null}

          {sheet.sample !== undefined ? (
            <p className="text-xs text-slate-600">
              {sheet.sample ? (
                <>
                  关联样品净收支 <strong>{money(sampleBalance(sheet.sample))}</strong>（净实收{" "}
                  {money(sheet.sample.net)} − 已抵扣/折价 {money(sheet.sample.used)} − 快递费{" "}
                  {money(sheet.sample.express)}），单独展示，不计入订单贡献。
                </>
              ) : (
                "关联样品收支暂不可用"
              )}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit">{pending ? "保存中…" : "保存成本"}</Button>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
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
            <span role="status" className={error ? "text-xs text-rose-700" : "text-xs text-emerald-700"}>
              {error || notice}
            </span>
          </div>
        </fieldset>
      </form>
    </details>
  );
}
