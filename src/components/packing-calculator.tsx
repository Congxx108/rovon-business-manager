"use client";

import { useMemo, useRef, useState } from "react";
import { Copy, Plus, Trash2 } from "lucide-react";
import { Badge, Button, FormSection } from "@/components/ui";
import {
  CONTAINER_SPECS,
  encodePackingHandoff,
  estimatePackingLoad,
  formatPackingSummaryForWhatsApp,
  type PackingEstimatorLine,
} from "@/lib/packing-estimator";
import type { CartonTemplate } from "@/lib/trade-documents/model";

type DraftRow = {
  id: string;
  templateId: string;
  label: string;
  cartons: string;
  pcsPerCarton: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  grossKgPerCarton: string;
  netKgPerCarton: string;
};

function rowFromTemplate(tpl: CartonTemplate | undefined, index: number): DraftRow {
  return {
    id: `row-${index}-${tpl?.id ?? "custom"}`,
    templateId: tpl?.id ?? "",
    label: tpl?.name ?? `箱型 ${index + 1}`,
    cartons: "",
    pcsPerCarton: tpl?.pcs_per_carton || "30",
    lengthCm: tpl?.length || "60",
    widthCm: tpl?.width || "40",
    heightCm: tpl?.height || "50",
    grossKgPerCarton: tpl?.gross_weight || "14",
    netKgPerCarton: tpl?.net_weight || "12.5",
  };
}

const cellInput =
  "h-9 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-950 transition placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-3 focus:ring-blue-600/10";

export function PackingCalculator({ templates }: { templates: CartonTemplate[] }) {
  const [rows, setRows] = useState<DraftRow[]>(() => [rowFromTemplate(templates[0], 1)]);
  const [copied, setCopied] = useState(false);
  const nextRowId = useRef(2);

  const numericLines: PackingEstimatorLine[] = useMemo(
    () =>
      rows.map((r) => ({
        id: r.id,
        label: r.label,
        cartons: Number(r.cartons) || 0,
        pcsPerCarton: Number(r.pcsPerCarton) || 0,
        lengthCm: Number(r.lengthCm) || 0,
        widthCm: Number(r.widthCm) || 0,
        heightCm: Number(r.heightCm) || 0,
        grossKgPerCarton: Number(r.grossKgPerCarton) || 0,
        netKgPerCarton: Number(r.netKgPerCarton) || 0,
      })),
    [rows],
  );

  const result = useMemo(() => estimatePackingLoad(numericLines), [numericLines]);
  const summaryText = useMemo(
    () => formatPackingSummaryForWhatsApp(result, numericLines),
    [result, numericLines],
  );
  const packingHandoff = useMemo(() => encodePackingHandoff(numericLines), [numericLines]);
  const hasValidEstimate = result.totalCartons > 0 && result.issues.length === 0;

  function updateRow(index: number, patch: Partial<DraftRow>) {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  function applyTemplate(index: number, templateId: string) {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) {
      updateRow(index, { templateId: "" });
      return;
    }
    updateRow(index, {
      templateId: tpl.id,
      label: tpl.name,
      lengthCm: tpl.length,
      widthCm: tpl.width,
      heightCm: tpl.height,
      grossKgPerCarton: tpl.gross_weight || rows[index].grossKgPerCarton,
      netKgPerCarton: tpl.net_weight || rows[index].netKgPerCarton,
      pcsPerCarton: tpl.pcs_per_carton || rows[index].pcsPerCarton,
    });
  }

  function addRow() {
    const index = nextRowId.current++;
    setRows((prev) => [...prev, rowFromTemplate(templates[prev.length % templates.length], index)]);
  }

  function duplicateRow(index: number) {
    if (rows.length >= 20) return;
    const id = `row-${nextRowId.current++}`;
    setRows((prev) => {
      const next = [...prev];
      next.splice(index + 1, 0, { ...prev[index], id });
      return next;
    });
  }

  function removeRow(index: number) {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  }

  async function copySummary() {
    if (!hasValidEstimate) return;
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      /* Clipboard may be unavailable in restricted contexts */
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricBox
          label="总箱数 / 总件数"
          value={`${result.totalCartons} 箱`}
          sub={result.totalPcs > 0 ? `约 ${result.totalPcs.toLocaleString("en-US")} pcs` : "填写每箱件数可算总件数"}
        />
        <MetricBox
          label="总体积 (CBM)"
          value={`${result.totalCbm.toFixed(3)} m³`}
          sub="按外箱长×宽×高 cm 自动换算"
          emphasis
        />
        <MetricBox
          label="总毛重 / 总净重"
          value={`${result.totalGrossKg} kg`}
          sub={`净重 ${result.totalNetKg} kg`}
        />
        <MetricBox
          label="空运 / 快递泡重参考"
          value={`${result.airVolumetricKg167} kg`}
          sub={`空运(÷6000) · 快递(÷5000): ${result.expressVolumetricKg200} kg`}
        />
      </div>

      <section className="rounded-2xl border border-blue-200 bg-gradient-to-br from-white to-blue-50/70 p-4 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-blue-700">
              拼箱 / 整柜装载建议
            </div>
            <p className="mt-1 text-sm font-semibold text-slate-950">{result.recommendation}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!hasValidEstimate} onClick={() => void copySummary()}>
              {copied ? "已复制英文摘要" : "复制英文货代摘要（WhatsApp）"}
            </Button>
            <Button
              href={packingHandoff ? `/trade-documents/new?type=packing&calc=${encodeURIComponent(packingHandoff)}` : undefined}
              disabled={!packingHandoff}
              variant="secondary"
            >
              一键带入正式装箱单
            </Button>
          </div>
        </div>
        {result.issues.length > 0 && (
          <ul role="alert" className="mt-3 space-y-1 text-sm text-rose-700">
            {result.issues.map((issue, index) => (
              <li key={index}>{issue}</li>
            ))}
          </ul>
        )}
        {hasValidEstimate && !packingHandoff && (
          <p role="status" className="mt-2 text-sm text-amber-700">
            箱型说明太长，请缩短后再带入装箱单。
          </p>
        )}

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {result.containers.map((c) => {
            const spec = CONTAINER_SPECS.find((s) => s.code === c.code);
            const barWidth = Math.min(100, c.effectivePct);
            const barTone =
              c.containersNeeded > 1
                ? "bg-rose-500"
                : c.effectivePct >= 75
                  ? "bg-emerald-600"
                  : "bg-blue-600";
            return (
              <div
                key={c.code}
                className="rounded-xl border border-slate-200/80 bg-white/95 p-3.5 shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-950">{c.label}</div>
                    <div className="text-xs text-slate-500">
                      实装约 {c.usableCbm} CBM · 限重 {(c.maxPayloadKg / 1000).toFixed(1)}t
                    </div>
                  </div>
                  <Badge
                    tone={
                      c.effectivePct === 0
                        ? "neutral"
                        : c.fitsSingle
                          ? c.effectivePct >= 70
                            ? "success"
                            : "neutral"
                          : "danger"
                    }
                  >
                    {c.effectivePct}%
                  </Badge>
                </div>
                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className={`h-full rounded-full transition-all ${barTone}`} style={{ width: `${barWidth}%` }} />
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-slate-500 tabular-nums">
                  <span>
                    体积 {c.volumePct}% · 重量 {c.weightPct}%
                  </span>
                  <span>{c.containersNeeded > 1 ? `约需 ${c.containersNeeded} 柜` : spec?.internalSizeText}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-sm shadow-slate-200/70">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-950">箱型与箱数明细</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              可套用常用箱规或直接修改长宽高（cm）与单箱重量（kg），右侧实时核算每组体积与毛重。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" disabled={rows.length >= 20} onClick={addRow} className="h-8 gap-1 px-3 text-xs">
              <Plus className="size-3.5" />
              添加箱型
            </Button>
            <Button href="/trade-documents/settings" variant="ghost" className="h-8 px-2.5 text-xs">
              管理常用箱规
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200/90">
          <table className="w-full min-w-[980px] table-fixed text-left text-sm">
            <colgroup>
              <col className="w-[40px]" />
              <col className="w-[23%]" />
              <col className="w-[80px]" />
              <col className="w-[82px]" />
              <col className="w-[200px]" />
              <col className="w-[140px]" />
              <col className="w-[156px]" />
              <col className="w-[74px]" />
            </colgroup>
            <thead className="border-b border-slate-200 bg-slate-50/95 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-2 py-2.5 text-center">#</th>
                <th className="px-2.5 py-2.5">箱型说明 / 模板</th>
                <th className="px-2 py-2.5">箱数</th>
                <th className="px-2 py-2.5">件 / 箱</th>
                <th className="px-2 py-2.5">外箱长 × 宽 × 高 (cm)</th>
                <th className="px-2 py-2.5">毛重 / 净重 (kg)</th>
                <th className="px-2.5 py-2.5">小计 CBM / 毛重</th>
                <th className="px-2 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {rows.map((row, index) => {
                const lineSummary = result.lines[index];
                return (
                  <tr key={row.id} className="align-top transition-colors hover:bg-blue-50/25">
                    <td className="px-2 py-3 text-center text-xs font-semibold text-slate-400 tabular-nums">
                      {index + 1}
                    </td>
                    <td className="px-2.5 py-2">
                      <input
                        aria-label={`箱型 ${index + 1} 说明`}
                        className={cellInput}
                        value={row.label}
                        onChange={(e) => updateRow(index, { label: e.target.value })}
                      />
                      <select
                        aria-label={`箱型 ${index + 1} 套用模板`}
                        className="mt-1 h-7 w-full rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] text-slate-600 focus:border-blue-600 focus:outline-none"
                        value={row.templateId}
                        onChange={(e) => applyTemplate(index, e.target.value)}
                      >
                        <option value="">套用常用箱规…</option>
                        {templates.map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>
                            {tpl.name} ({tpl.length}×{tpl.width}×{tpl.height})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        aria-label={`箱型 ${index + 1} 箱数`}
                        className={`${cellInput} tabular-nums`}
                        type="number"
                        min="0"
                        step="1"
                        placeholder="0"
                        value={row.cartons}
                        onChange={(e) => updateRow(index, { cartons: e.target.value })}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        aria-label={`箱型 ${index + 1} 每箱件数`}
                        className={`${cellInput} tabular-nums`}
                        type="number"
                        min="0"
                        step="1"
                        placeholder="30"
                        value={row.pcsPerCarton}
                        onChange={(e) => updateRow(index, { pcsPerCarton: e.target.value })}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <div className="grid grid-cols-3 gap-1">
                        <input
                          aria-label={`箱型 ${index + 1} 长`}
                          className={`${cellInput} px-1.5 text-center tabular-nums`}
                          type="number"
                          min="0"
                          step="any"
                          placeholder="长"
                          value={row.lengthCm}
                          onChange={(e) => updateRow(index, { lengthCm: e.target.value })}
                        />
                        <input
                          aria-label={`箱型 ${index + 1} 宽`}
                          className={`${cellInput} px-1.5 text-center tabular-nums`}
                          type="number"
                          min="0"
                          step="any"
                          placeholder="宽"
                          value={row.widthCm}
                          onChange={(e) => updateRow(index, { widthCm: e.target.value })}
                        />
                        <input
                          aria-label={`箱型 ${index + 1} 高`}
                          className={`${cellInput} px-1.5 text-center tabular-nums`}
                          type="number"
                          min="0"
                          step="any"
                          placeholder="高"
                          value={row.heightCm}
                          onChange={(e) => updateRow(index, { heightCm: e.target.value })}
                        />
                      </div>
                      {lineSummary && lineSummary.unitCbm > 0 ? (
                        <div className="mt-1 text-[11px] text-slate-400 tabular-nums">单箱 {lineSummary.unitCbm} CBM</div>
                      ) : null}
                    </td>
                    <td className="px-2 py-2">
                      <div className="grid grid-cols-2 gap-1">
                        <input
                          aria-label={`箱型 ${index + 1} 单箱毛重`}
                          className={`${cellInput} px-1.5 tabular-nums`}
                          type="number"
                          min="0"
                          step="any"
                          placeholder="毛重"
                          value={row.grossKgPerCarton}
                          onChange={(e) => updateRow(index, { grossKgPerCarton: e.target.value })}
                        />
                        <input
                          aria-label={`箱型 ${index + 1} 单箱净重`}
                          className={`${cellInput} px-1.5 tabular-nums`}
                          type="number"
                          min="0"
                          max={row.grossKgPerCarton || undefined}
                          step="any"
                          placeholder="净重"
                          value={row.netKgPerCarton}
                          onChange={(e) => updateRow(index, { netKgPerCarton: e.target.value })}
                        />
                      </div>
                      <div className="mt-1 flex justify-between px-0.5 text-[10px] text-slate-400">
                        <span>毛重</span>
                        <span>净重</span>
                      </div>
                    </td>
                    <td className="px-2.5 py-2.5 tabular-nums">
                      {lineSummary && lineSummary.cartons > 0 ? (
                        <div className="leading-snug">
                          <div className="font-semibold text-slate-950">{lineSummary.totalCbm.toFixed(3)} CBM</div>
                          <div className="mt-0.5 text-xs text-slate-500">毛重 {lineSummary.totalGrossKg} kg</div>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-300">填入箱数即算</span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-0.5">
                        <button
                          type="button"
                          disabled={rows.length >= 20}
                          onClick={() => duplicateRow(index)}
                          title="复制本行"
                          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30"
                        >
                          <Copy className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={rows.length <= 1}
                          onClick={() => removeRow(index)}
                          title="移除"
                          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-30"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-slate-200 bg-slate-50/85 text-xs">
              <tr>
                <td colSpan={2} className="px-3 py-2.5 font-semibold text-slate-600">
                  合计（{rows.length} 组箱型）
                </td>
                <td className="px-2 py-2.5 font-semibold text-slate-950 tabular-nums">{result.totalCartons} 箱</td>
                <td className="px-2 py-2.5 font-medium text-slate-700 tabular-nums">
                  {result.totalPcs > 0 ? `${result.totalPcs} pcs` : "—"}
                </td>
                <td colSpan={2} className="px-2 py-2.5 text-slate-500 tabular-nums">
                  净重 {result.totalNetKg} kg
                </td>
                <td className="px-2.5 py-2.5 font-bold text-[#0f274a] tabular-nums">
                  {result.totalCbm.toFixed(3)} CBM · {result.totalGrossKg} kg
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <FormSection title="英文报价 / 货代摘要预览" description="可直接复制发送给客户或货代询运费。">
        <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-6 text-slate-800">
          {summaryText}
        </pre>
      </FormSection>
    </div>
  );
}

function MetricBox({
  label,
  value,
  sub,
  emphasis = false,
}: {
  label: string;
  value: string;
  sub: string;
  emphasis?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border p-4 shadow-sm ${
        emphasis
          ? "border-blue-200 bg-gradient-to-br from-white to-blue-50/70"
          : "border-slate-200/80 bg-white/95"
      }`}
    >
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`mt-1.5 text-2xl font-semibold tracking-tight tabular-nums ${emphasis ? "text-blue-950" : "text-slate-950"}`}>
        {value}
      </div>
      <div className="mt-1 text-xs text-slate-500">{sub}</div>
    </div>
  );
}
