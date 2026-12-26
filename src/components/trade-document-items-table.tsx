"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  ImagePlus,
  PackageSearch,
  Plus,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from "lucide-react";
import { Button } from "@/components/ui";
import {
  lineAmount,
  type DocumentType,
  type PackingGroup,
  type TradeData,
  type TradeItem,
} from "@/lib/trade-documents/model";

const PACKING_ACCENT_BARS = [
  "border-l-blue-500",
  "border-l-emerald-500",
  "border-l-amber-500",
  "border-l-violet-500",
  "border-l-rose-500",
  "border-l-cyan-500",
];

function formatMoney(raw: string) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function safeLineAmount(item: TradeItem): string | null {
  if (!item.quantity && !item.unit_price) return null;
  try {
    return lineAmount(item);
  } catch {
    return null;
  }
}

function AutoGrowInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "36px";
    if (el.scrollHeight > 36) {
      el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
    }
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={1}
      disabled={disabled}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="block min-h-[36px] w-full resize-none overflow-hidden rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm leading-5 text-slate-950 transition placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-3 focus:ring-blue-600/10 disabled:bg-slate-50"
    />
  );
}

function ItemImageSlot({
  item,
  index,
  disabled,
  uploading,
  onUpload,
  onClear,
}: {
  item: TradeItem;
  index: number;
  disabled?: boolean;
  uploading?: boolean;
  onUpload: (file: File) => void;
  onClear: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const imageUrl = item.image_path
    ? `/api/trade-documents/assets?path=${encodeURIComponent(item.image_path)}`
    : "";

  function pickFile() {
    if (disabled) return;
    inputRef.current?.click();
  }

  function handleDrop(event: React.DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    const file = event.dataTransfer.files?.[0];
    if (file) onUpload(file);
  }

  return (
    <div
      onDragOver={(e) => {
        if (!disabled) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className="relative"
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png"
        aria-label={`商品 ${index + 1} 图片`}
        disabled={disabled}
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onUpload(file);
          e.target.value = "";
        }}
      />

      {imageUrl ? (
        <div className="group/img relative size-12 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl}
            alt={item.description || `商品 ${index + 1}`}
            className="size-full object-contain"
          />
          {!disabled ? (
            <div className="absolute inset-0 flex items-center justify-center gap-0.5 bg-slate-950/65 opacity-0 transition group-hover/img:opacity-100 focus-within:opacity-100">
              <a
                href={imageUrl}
                target="_blank"
                rel="noreferrer"
                title="查看原图"
                aria-label="查看原图"
                className="inline-flex size-5 items-center justify-center rounded text-white hover:bg-white/20"
              >
                <ZoomIn className="size-3" />
              </a>
              <button
                type="button"
                onClick={pickFile}
                title="替换图片"
                aria-label="替换图片"
                className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-white hover:bg-white/20"
              >
                <Upload className="size-3" />
              </button>
              <button
                type="button"
                onClick={onClear}
                title="清除图片"
                aria-label="清除图片"
                className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-rose-200 hover:bg-rose-500/40"
              >
                <X className="size-3" />
              </button>
            </div>
          ) : (
            <a
              href={imageUrl}
              target="_blank"
              rel="noreferrer"
              title="查看原图"
              className="absolute inset-0"
            />
          )}
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled || uploading}
          onClick={pickFile}
          title="点击或拖入商品图片（PNG/JPG）"
          className={`flex size-12 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed transition disabled:cursor-not-allowed disabled:opacity-50 ${
            dragging
              ? "border-blue-500 bg-blue-50 text-blue-600"
              : "border-slate-300 bg-slate-50/70 text-slate-400 hover:border-blue-400 hover:bg-blue-50/60 hover:text-blue-600"
          }`}
        >
          <ImagePlus className="size-4" />
          <span className="mt-0.5 text-[9px] font-medium leading-none">{uploading ? "上传中" : "传图"}</span>
        </button>
      )}
    </div>
  );
}

const cellInputClass =
  "h-9 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-950 transition placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-3 focus:ring-blue-600/10 disabled:bg-slate-50";

export function TradeDocumentItemsTable({
  type,
  data,
  disabled,
  compact = false,
  highlighted = false,
  uploadingIndex,
  catalogAvailable,
  onUpdateItem,
  onUploadImage,
  onUnlinkCatalog,
  onOpenCatalogForRow,
  onOpenCatalogBatch,
  onAddEmptyRow,
  onDuplicateRow,
  onMoveRow,
  onRemoveRow,
  totalsSummary,
}: {
  type: DocumentType;
  data: TradeData;
  disabled: boolean;
  compact?: boolean;
  highlighted?: boolean;
  uploadingIndex: number | null;
  catalogAvailable: boolean;
  onUpdateItem: (
    index: number,
    key: Exclude<keyof TradeItem, "catalog_snapshot">,
    value: string,
  ) => void;
  onUploadImage: (file: File, index: number) => void;
  onUnlinkCatalog: (index: number) => void;
  onOpenCatalogForRow: (index: number) => void;
  onOpenCatalogBatch: () => void;
  onAddEmptyRow: () => void;
  onDuplicateRow: (index: number) => void;
  onMoveRow: (index: number, direction: -1 | 1) => void;
  onRemoveRow: (index: number) => void;
  totalsSummary: { quantity: number; amount: string; cartons: number; cbm: string } | null;
}) {
  const canAddMore = !data.shipment_id && data.items.length < 100;
  const feeNum = Number(data.fee || 0);
  const goodsSubtotal =
    totalsSummary && type !== "packing"
      ? Math.max(0, Number(totalsSummary.amount) - (Number.isFinite(feeNum) ? feeNum : 0))
      : null;

  const groupIndexById = new Map<string, number>();
  data.packing_groups.forEach((g: PackingGroup, idx: number) => {
    groupIndexById.set(g.id, idx);
  });

  return (
    <section
      data-editor-section="items"
      className={`min-w-0 rounded-2xl border bg-white/95 p-3 shadow-sm transition sm:p-4 ${
        highlighted
          ? "border-blue-500 ring-2 ring-blue-500/20"
          : "border-slate-200/80"
      }`}
    >
      {/* Toolbar Header */}
      <div className="mb-3 flex flex-col gap-2.5 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-950">商品明细</h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 tabular-nums">
              {data.items.length} 款 · {totalsSummary ? `${totalsSummary.quantity} 件` : "—"}
            </span>
            {type !== "packing" && totalsSummary ? (
              <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-800 tabular-nums">
                合计 {data.currency} {formatMoney(totalsSummary.amount)}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {type === "packing"
              ? "混箱商品可选择同一装箱组，箱数、重量和体积只计算一次。图片支持点击或拖拽上传。"
              : "支持行内直接编辑、拖入商品图片与实时核算行小计；点击「从产品库选款」可一次多选批量加入。"}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {catalogAvailable && !data.shipment_id ? (
            <Button
              type="button"
              variant="primary"
              disabled={disabled || !canAddMore}
              onClick={onOpenCatalogBatch}
              className="h-8 gap-1.5 px-3 text-xs"
            >
              <PackageSearch className="size-3.5" />
              <span>从产品库批量选款</span>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            disabled={disabled || !canAddMore}
            onClick={onAddEmptyRow}
            className="h-8 gap-1 px-3 text-xs"
          >
            <Plus className="size-3.5" />
            <span>添加空行</span>
          </Button>
        </div>
      </div>

      {/* PI / CI: Split-Pane Compact Cards (Zero Horizontal Scroll) OR Full-Width High-Density Table */}
      {type !== "packing" && compact ? (
        <div className="space-y-2">
          {data.items.map((item, i) => {
            const sub = safeLineAmount(item);
            const snap = item.catalog_snapshot;
            return (
              <div
                key={item.id}
                className="group overflow-hidden rounded-xl border border-slate-200/90 bg-white transition hover:border-blue-300/80"
              >
                <div className="flex items-start gap-2.5 p-2.5">
                  <div className="flex shrink-0 flex-col items-center gap-1">
                    <span className="text-[11px] font-bold text-slate-400 tabular-nums">#{i + 1}</span>
                    <ItemImageSlot
                      item={item}
                      index={i}
                      disabled={disabled}
                      uploading={uploadingIndex === i}
                      onUpload={(file) => onUploadImage(file, i)}
                      onClear={() => onUpdateItem(i, "image_path", "")}
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start gap-1.5">
                      <div className="min-w-0 flex-1">
                        <AutoGrowInput
                          value={item.description}
                          onChange={(v) => onUpdateItem(i, "description", v)}
                          placeholder="英文品名描述，如 Women PU Handbag"
                          ariaLabel={`第 ${i + 1} 行英文描述`}
                          disabled={disabled}
                        />
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5 pt-1">
                        {!disabled && data.items.length > 1 ? (
                          <>
                            <button
                              type="button"
                              disabled={i === 0}
                              onClick={() => onMoveRow(i, -1)}
                              title="上移"
                              aria-label={`上移第 ${i + 1} 行`}
                              className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                            >
                              <ArrowUp className="size-3" />
                            </button>
                            <button
                              type="button"
                              disabled={i === data.items.length - 1}
                              onClick={() => onMoveRow(i, 1)}
                              title="下移"
                              aria-label={`下移第 ${i + 1} 行`}
                              className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                            >
                              <ArrowDown className="size-3" />
                            </button>
                          </>
                        ) : null}
                        {catalogAvailable && !data.shipment_id ? (
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => onOpenCatalogForRow(i)}
                            title={snap ? "从产品库换款" : "从产品库选款填入此行"}
                            aria-label={snap ? `第 ${i + 1} 行换款` : `第 ${i + 1} 行选款`}
                            className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-slate-500 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-40"
                          >
                            <PackageSearch className="size-3.5" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={disabled || !canAddMore}
                          onClick={() => onDuplicateRow(i)}
                          title="复制本行"
                          aria-label={`复制第 ${i + 1} 行`}
                          className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40"
                        >
                          <Copy className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={disabled || !!data.shipment_id || data.items.length === 1}
                          onClick={() => onRemoveRow(i)}
                          title="移除此行"
                          aria-label={`移除第 ${i + 1} 行`}
                          className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>

                    {snap ? (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                          #{snap.orderCode}
                        </span>
                        {snap.specification ? <span className="truncate">{snap.specification}</span> : null}
                        {snap.referenceCny !== null ? (
                          <span className="text-slate-400 tabular-nums">参考 ¥{snap.referenceCny}</span>
                        ) : null}
                        {!disabled ? (
                          <button
                            type="button"
                            onClick={() => onUnlinkCatalog(i)}
                            className="cursor-pointer text-slate-400 hover:text-rose-600 hover:underline"
                          >
                            解绑
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-[minmax(120px,1.7fr)_62px_82px_94px_88px]">
                      <label className="col-span-2 block min-w-0 text-[10px] font-medium text-slate-500 sm:col-span-1">
                        规格 / 款号
                        <input
                          type="text"
                          disabled={disabled}
                          aria-label={`第 ${i + 1} 行规格型号`}
                          placeholder="色号 / 尺寸"
                          value={item.model}
                          onChange={(e) => onUpdateItem(i, "model", e.target.value)}
                          className="mt-0.5 h-8 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-950 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                        />
                      </label>
                      <label className="block min-w-0 text-[10px] font-medium text-slate-500">
                        单位
                        <input
                          type="text"
                          disabled={disabled}
                          aria-label={`第 ${i + 1} 行单位`}
                          value={item.unit}
                          onChange={(e) => onUpdateItem(i, "unit", e.target.value)}
                          className="mt-0.5 h-8 w-full min-w-0 rounded-md border border-slate-200 bg-white px-1.5 text-center text-xs text-slate-950 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                        />
                      </label>
                      <label className="block min-w-0 text-[10px] font-medium text-slate-500">
                        数量
                        <input
                          type="number"
                          min="0"
                          step="1"
                          disabled={disabled}
                          aria-label={`第 ${i + 1} 行数量`}
                          placeholder="0"
                          readOnly={!!data.shipment_id} value={item.quantity}
                          onChange={(e) => onUpdateItem(i, "quantity", e.target.value)}
                          className="mt-0.5 h-8 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2 text-right text-xs text-slate-950 tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                        />
                      </label>
                      <label className="block min-w-0 text-[10px] font-medium text-slate-500">
                        单价
                        <input
                          type="number"
                          min="0"
                          step="any"
                          disabled={disabled}
                          aria-label={`第 ${i + 1} 行单价`}
                          placeholder="0.00"
                          value={item.unit_price}
                          onChange={(e) => onUpdateItem(i, "unit_price", e.target.value)}
                          className="mt-0.5 h-8 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2 text-right text-xs text-slate-950 tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                        />
                      </label>
                      <div className="col-span-2 flex flex-col justify-between text-right sm:col-span-1">
                        <span className="text-[10px] font-medium text-slate-400">小计</span>
                        <div className="flex h-8 items-center justify-end truncate text-xs font-bold text-[#0f274a] tabular-nums">
                          {sub !== null ? formatMoney(sub) : <span className="font-normal text-slate-300">—</span>}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={disabled || !canAddMore}
                onClick={onAddEmptyRow}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Plus className="size-3.5" />
                添加一行
              </button>
              {catalogAvailable && !data.shipment_id ? (
                <button
                  type="button"
                  disabled={disabled || !canAddMore}
                  onClick={onOpenCatalogBatch}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-40"
                >
                  <PackageSearch className="size-3.5" />
                  批量选款
                </button>
              ) : null}
            </div>
            <div className="flex items-center gap-3 tabular-nums">
              <span className="text-slate-600">{totalsSummary ? `${totalsSummary.quantity} 件` : "—"}</span>
              {feeNum > 0 && goodsSubtotal !== null ? (
                <span className="text-slate-500">
                  含{data.fee_label || "费用"} {formatMoney(String(feeNum))}
                </span>
              ) : null}
              <span className="text-sm font-bold text-[#0f274a]">
                {totalsSummary ? `${data.currency} ${formatMoney(totalsSummary.amount)}` : "—"}
              </span>
            </div>
          </div>
        </div>
      ) : type !== "packing" ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200/90">
          <table className="w-full min-w-[820px] table-fixed text-left text-sm">
            <colgroup>
              <col className="w-[42px]" />
              <col className="w-[64px]" />
              <col />
              <col className="w-[164px]" />
              <col className="w-[68px]" />
              <col className="w-[84px]" />
              <col className="w-[108px]" />
              <col className="w-[112px]" />
              <col className="w-[96px]" />
            </colgroup>
            <thead className="border-b border-slate-200 bg-slate-50/95 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-2 py-2.5 text-center">#</th>
                <th className="px-2 py-2.5 text-center">图片</th>
                <th className="px-2 py-2.5">英文描述 / 货号</th>
                <th className="px-2 py-2.5">规格 / 型号</th>
                <th className="px-2 py-2.5 text-center">单位</th>
                <th className="px-2 py-2.5 text-right">数量</th>
                <th className="px-2 py-2.5 text-right">单价 ({data.currency})</th>
                <th className="px-2.5 py-2.5 text-right">行小计</th>
                <th className="px-2 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {data.items.map((item, i) => {
                const sub = safeLineAmount(item);
                const snap = item.catalog_snapshot;
                return (
                  <tr key={item.id} className="group align-top transition-colors hover:bg-blue-50/25">
                    <td className="px-1.5 py-2.5 text-center">
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="text-xs font-semibold text-slate-400 tabular-nums">{i + 1}</span>
                        {!disabled && data.items.length > 1 ? (
                          <div className="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                            <button
                              type="button"
                              disabled={i === 0}
                              onClick={() => onMoveRow(i, -1)}
                              title="上移"
                              aria-label={`上移第 ${i + 1} 行`}
                              className="inline-flex size-4 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30"
                            >
                              <ArrowUp className="size-2.5" />
                            </button>
                            <button
                              type="button"
                              disabled={i === data.items.length - 1}
                              onClick={() => onMoveRow(i, 1)}
                              title="下移"
                              aria-label={`下移第 ${i + 1} 行`}
                              className="inline-flex size-4 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30"
                            >
                              <ArrowDown className="size-2.5" />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </td>

                    <td className="px-2 py-2">
                      <div className="flex justify-center">
                        <ItemImageSlot
                          item={item}
                          index={i}
                          disabled={disabled}
                          uploading={uploadingIndex === i}
                          onUpload={(file) => onUploadImage(file, i)}
                          onClear={() => onUpdateItem(i, "image_path", "")}
                        />
                      </div>
                    </td>

                    <td className="px-2 py-2">
                      <AutoGrowInput
                        value={item.description}
                        onChange={(v) => onUpdateItem(i, "description", v)}
                        placeholder="英文品名描述，如 Women PU Handbag"
                        ariaLabel={`第 ${i + 1} 行英文描述`}
                        disabled={disabled}
                      />
                      {snap ? (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                            #{snap.orderCode}
                          </span>
                          {snap.specification ? <span className="truncate">{snap.specification}</span> : null}
                          {snap.referenceCny !== null ? (
                            <span className="text-slate-400 tabular-nums">参考 ¥{snap.referenceCny}</span>
                          ) : null}
                          {!disabled ? (
                            <button
                              type="button"
                              onClick={() => onUnlinkCatalog(i)}
                              title="取消产品库关联"
                              className="ml-0.5 cursor-pointer text-slate-400 hover:text-rose-600 hover:underline"
                            >
                              解绑
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </td>

                    <td className="px-2 py-2">
                      <input
                        type="text"
                        disabled={disabled}
                        aria-label={`第 ${i + 1} 行规格型号`}
                        placeholder="色号 / 尺寸 / 款号"
                        value={item.model}
                        onChange={(e) => onUpdateItem(i, "model", e.target.value)}
                        className={cellInputClass}
                      />
                    </td>

                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        disabled={disabled}
                        aria-label={`第 ${i + 1} 行单位`}
                        value={item.unit}
                        onChange={(e) => onUpdateItem(i, "unit", e.target.value)}
                        className={`${cellInputClass} px-1.5 text-center`}
                      />
                    </td>

                    <td className="px-1.5 py-2">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        disabled={disabled}
                        aria-label={`第 ${i + 1} 行数量`}
                        placeholder="0"
                        readOnly={!!data.shipment_id} value={item.quantity}
                        onChange={(e) => onUpdateItem(i, "quantity", e.target.value)}
                        className={`${cellInputClass} text-right tabular-nums`}
                      />
                    </td>

                    <td className="px-1.5 py-2">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        disabled={disabled}
                        aria-label={`第 ${i + 1} 行单价`}
                        placeholder="0.00"
                        value={item.unit_price}
                        onChange={(e) => onUpdateItem(i, "unit_price", e.target.value)}
                        className={`${cellInputClass} text-right tabular-nums`}
                      />
                    </td>

                    <td className="px-2.5 py-2.5 text-right tabular-nums">
                      <div className="pt-1 font-semibold text-slate-950">
                        {sub !== null ? formatMoney(sub) : <span className="font-normal text-slate-300">—</span>}
                      </div>
                    </td>

                    <td className="px-2 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-0.5 pt-0.5">
                        {catalogAvailable && !data.shipment_id ? (
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => onOpenCatalogForRow(i)}
                            title={snap ? "从产品库换款" : "从产品库选款填入此行"}
                            aria-label={snap ? `第 ${i + 1} 行换款` : `第 ${i + 1} 行选款`}
                            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition hover:bg-blue-50 hover:text-blue-700 disabled:opacity-40"
                          >
                            <PackageSearch className="size-3.5" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={disabled || !canAddMore}
                          onClick={() => onDuplicateRow(i)}
                          title="复制本行"
                          aria-label={`复制第 ${i + 1} 行`}
                          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40"
                        >
                          <Copy className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={disabled || !!data.shipment_id || data.items.length === 1}
                          onClick={() => onRemoveRow(i)}
                          title="移除此行"
                          aria-label={`移除第 ${i + 1} 行`}
                          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-30"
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
                <td colSpan={5} className="px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={disabled || !canAddMore}
                      onClick={onAddEmptyRow}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 font-semibold text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <Plus className="size-3.5" />
                      添加一行
                    </button>
                    {catalogAvailable && !data.shipment_id ? (
                      <button
                        type="button"
                        disabled={disabled || !canAddMore}
                        onClick={onOpenCatalogBatch}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-40"
                      >
                        <PackageSearch className="size-3.5" />
                        批量选款
                      </button>
                    ) : null}
                  </div>
                </td>
                <td className="px-2 py-2.5 text-right font-semibold text-slate-700 tabular-nums">
                  {totalsSummary ? `${totalsSummary.quantity} 件` : "—"}
                </td>
                <td className="px-2 py-2.5 text-right text-slate-500">
                  {feeNum > 0 ? (
                    <div className="space-y-1">
                      <div>商品小计</div>
                      <div className="truncate" title={data.fee_label || "附加费用"}>
                        {data.fee_label || "附加费用"}
                      </div>
                      <div className="font-semibold text-slate-900">单据总额</div>
                    </div>
                  ) : (
                    <span className="font-semibold text-slate-900">单据总额</span>
                  )}
                </td>
                <td className="px-2.5 py-2.5 text-right tabular-nums">
                  {feeNum > 0 && goodsSubtotal !== null && totalsSummary ? (
                    <div className="space-y-1">
                      <div className="font-medium text-slate-700">{formatMoney(goodsSubtotal.toFixed(2))}</div>
                      <div className="font-medium text-slate-700">{formatMoney(String(feeNum))}</div>
                      <div className="text-sm font-bold text-[#0f274a]">
                        {data.currency} {formatMoney(totalsSummary.amount)}
                      </div>
                    </div>
                  ) : (
                    <div className="text-sm font-bold text-[#0f274a]">
                      {totalsSummary ? `${data.currency} ${formatMoney(totalsSummary.amount)}` : "—"}
                    </div>
                  )}
                </td>
                <td className="px-2 py-2.5 text-right" />
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        /* Packing List Mode: Compact Two-Tier Structured Rows */
        <div className="space-y-2">
          {data.items.map((item, i) => {
            const snap = item.catalog_snapshot;
            const groupIdx = item.packing_group ? groupIndexById.get(item.packing_group) : undefined;
            const accentClass =
              groupIdx !== undefined
                ? `border-l-4 ${PACKING_ACCENT_BARS[groupIdx % PACKING_ACCENT_BARS.length]}`
                : "border-l-4 border-l-amber-400";
            return (
              <div
                key={item.id}
                className={`overflow-hidden rounded-xl border border-slate-200 bg-white transition hover:border-slate-300 ${accentClass}`}
              >
                {/* Tier 1: Core Identification + Qty + Packing Group */}
                <div className="grid grid-cols-1 gap-2 p-2.5 lg:grid-cols-[32px_52px_minmax(0,1.5fr)_104px_minmax(0,1fr)_96px] lg:items-start">
                  <div className="flex items-center gap-1 lg:flex-col lg:pt-2">
                    <span className="text-xs font-semibold text-slate-400 tabular-nums">#{i + 1}</span>
                    {!disabled && data.items.length > 1 ? (
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={i === 0}
                          onClick={() => onMoveRow(i, -1)}
                          title="上移"
                          className="inline-flex size-4 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                        >
                          <ArrowUp className="size-2.5" />
                        </button>
                        <button
                          type="button"
                          disabled={i === data.items.length - 1}
                          onClick={() => onMoveRow(i, 1)}
                          title="下移"
                          className="inline-flex size-4 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                        >
                          <ArrowDown className="size-2.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>

                  <ItemImageSlot
                    item={item}
                    index={i}
                    disabled={disabled}
                    uploading={uploadingIndex === i}
                    onUpload={(file) => onUploadImage(file, i)}
                    onClear={() => onUpdateItem(i, "image_path", "")}
                  />

                  <div className="min-w-0">
                    <AutoGrowInput
                      value={item.description}
                      onChange={(v) => onUpdateItem(i, "description", v)}
                      placeholder="英文商品描述（必填）"
                      ariaLabel={`第 ${i + 1} 行英文描述`}
                      disabled={disabled}
                    />
                    {snap ? (
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                          #{snap.orderCode}
                        </span>
                        {snap.specification ? <span>{snap.specification}</span> : null}
                        {!disabled ? (
                          <button
                            type="button"
                            onClick={() => onUnlinkCatalog(i)}
                            className="cursor-pointer text-slate-400 hover:text-rose-600 hover:underline"
                          >
                            解绑
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  <div>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      disabled={disabled}
                      aria-label={`第 ${i + 1} 行数量`}
                      placeholder="数量(件)"
                      readOnly={!!data.shipment_id} value={item.quantity}
                      onChange={(e) => onUpdateItem(i, "quantity", e.target.value)}
                      className={`${cellInputClass} text-right tabular-nums`}
                    />
                  </div>

                  <div>
                    <select
                      aria-label={`第 ${i + 1} 行装箱组`}
                      disabled={disabled}
                      value={item.packing_group}
                      onChange={(e) => onUpdateItem(i, "packing_group", e.target.value)}
                      className={`${cellInputClass} ${
                        !item.packing_group
                          ? "border-amber-300 bg-amber-50/50 text-amber-900"
                          : ""
                      }`}
                    >
                      <option value="">选择所属装箱组（必填）</option>
                      {data.packing_groups.map((g, j) => (
                        <option key={g.id} value={g.id}>
                          {g.label || `装箱组 ${j + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-end gap-0.5 lg:pt-1">
                    {catalogAvailable && !data.shipment_id ? (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onOpenCatalogForRow(i)}
                        title={snap ? "换款" : "选款"}
                        className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition hover:bg-blue-50 hover:text-blue-700 disabled:opacity-40"
                      >
                        <PackageSearch className="size-3.5" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={disabled || !canAddMore}
                      onClick={() => onDuplicateRow(i)}
                      title="复制本行"
                      className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40"
                    >
                      <Copy className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={disabled || !!data.shipment_id || data.items.length === 1}
                      onClick={() => onRemoveRow(i)}
                      title="移除"
                      className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-700 disabled:opacity-30"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>

                {/* Tier 2: Compact Customs / Packing Metadata Strip */}
                <div className="grid grid-cols-2 gap-2 border-t border-slate-100 bg-slate-50/75 px-3 py-2 sm:grid-cols-5">
                  <label className="block min-w-0 text-[11px] font-medium text-slate-500">
                    中文品名
                    <input
                      type="text"
                      disabled={disabled}
                      value={item.chinese_name}
                      onChange={(e) => onUpdateItem(i, "chinese_name", e.target.value)}
                      placeholder="女包"
                      className="mt-0.5 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </label>
                  <label className="block min-w-0 text-[11px] font-medium text-slate-500">
                    材质
                    <input
                      type="text"
                      disabled={disabled}
                      value={item.material}
                      onChange={(e) => onUpdateItem(i, "material", e.target.value)}
                      placeholder="PU / Nylon"
                      className="mt-0.5 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </label>
                  <label className="block min-w-0 text-[11px] font-medium text-slate-500">
                    HS Code
                    <input
                      type="text"
                      disabled={disabled}
                      value={item.hs_code}
                      onChange={(e) => onUpdateItem(i, "hs_code", e.target.value)}
                      placeholder="4202220000"
                      className="mt-0.5 h-8 w-full rounded-md border border-slate-200 bg-white px-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </label>
                  <label className="block min-w-0 text-[11px] font-medium text-slate-500">
                    品牌信息
                    <input
                      type="text"
                      disabled={disabled}
                      value={item.brand}
                      onChange={(e) => onUpdateItem(i, "brand", e.target.value)}
                      className="mt-0.5 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </label>
                  <label className="block min-w-0 text-[11px] font-medium text-slate-500">
                    电池信息
                    <input
                      type="text"
                      disabled={disabled}
                      value={item.battery}
                      onChange={(e) => onUpdateItem(i, "battery", e.target.value)}
                      className="mt-0.5 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </label>
                </div>
              </div>
            );
          })}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              disabled={disabled || !canAddMore}
              onClick={onAddEmptyRow}
              className="h-8 gap-1 px-3 text-xs"
            >
              <Plus className="size-3.5" />
              添加商品行
            </Button>
            {catalogAvailable && !data.shipment_id ? (
              <Button
                type="button"
                variant="ghost"
                disabled={disabled || !canAddMore}
                onClick={onOpenCatalogBatch}
                className="h-8 gap-1 px-3 text-xs text-blue-700 hover:bg-blue-50"
              >
                <PackageSearch className="size-3.5" />
                从产品库批量选款
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
