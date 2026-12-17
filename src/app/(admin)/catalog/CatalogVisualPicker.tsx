"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { Check, ChevronLeft, ChevronRight, ZoomIn, X } from "lucide-react";
import { factoryImageSrc } from "@/lib/catalog/catalogAssetUrl";
import { isClearanceProduct, productTags } from "@/lib/catalog/factoryCatalog";
import { factoryProductLabel } from "@/lib/catalog/factorySku";
import { formatProductPriceRange } from "./shares/catalog-share-utils";
import type { PickerViewMode } from "./catalog-picker-utils";

const PAGE_SIZE = 24;

export function CatalogVisualPicker({
  items,
  selectedSet,
  registry,
  currencyPlan,
  viewMode,
  disabled = false,
  columns = 3,
  maxHeightClass = "max-h-[540px]",
  onToggleOne,
  onSelectBatch,
  onDeselectBatch,
  getItemDisabledReason,
}: {
  items: any[];
  selectedSet: Set<string>;
  registry: any;
  currencyPlan?: any;
  viewMode: PickerViewMode;
  disabled?: boolean;
  columns?: 3 | 4;
  maxHeightClass?: string;
  onToggleOne: (id: string, nextChecked: boolean) => void;
  onSelectBatch: (ids: string[]) => void;
  onDeselectBatch: (ids: string[]) => void;
  getItemDisabledReason?: (p: any) => string;
}) {
  const [page, setPage] = useState(1);
  const [zoomProduct, setZoomProduct] = useState<any | null>(null);

  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = items.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const selectableItems = getItemDisabledReason ? items.filter((p) => !getItemDisabledReason(p)) : items;
  const selectedInFiltered = items.filter((p) => selectedSet.has(p.id));
  const allFilteredSelected = selectableItems.length > 0 && selectableItems.every((p) => selectedSet.has(p.id));

  const categoryZh = (key: string) => registry?.categories?.find((c: any) => c.key === key)?.zh || key;
  const materialZh = (key: string) => {
    if (key === "pu") return "PU";
    return registry?.materials?.find((m: any) => m.key === key)?.zh || key;
  };

  const gridColsClass =
    columns === 4
      ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"
      : "grid-cols-2 sm:grid-cols-3";

  return (
    <div className="space-y-2.5">
      {/* Batch action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/90 bg-slate-50/80 px-3 py-1.5 text-xs">
        <span className="text-slate-600 tabular-nums">
          当前筛出 <strong className="text-slate-900">{items.length}</strong> 款
          {selectedInFiltered.length > 0 && (
            <>
              （其中已选 <strong className="text-[#0f274a]">{selectedInFiltered.length}</strong> 款）
            </>
          )}
        </span>
        <div className="flex items-center gap-2">
          {selectableItems.length > 0 && !allFilteredSelected && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onSelectBatch(selectableItems.map((p) => p.id))}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 transition hover:border-[#0f274a] hover:text-[#0f274a]"
            >
              全选这 {selectableItems.length} 款
            </button>
          )}
          {selectedInFiltered.length > 0 && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onDeselectBatch(selectedInFiltered.map((p) => p.id))}
              className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
            >
              取消当前筛出
            </button>
          )}
        </div>
      </div>

      {/* Items grid or compact list */}
      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/40 px-4 py-10 text-center text-xs text-slate-400">
          没有匹配的产品，试试放宽筛选条件或清空搜索词
        </div>
      ) : viewMode === "grid" ? (
        <div className={`${maxHeightClass} overflow-y-auto pr-1`}>
          <div className={`grid gap-2.5 ${gridColsClass}`}>
            {pageItems.map((p) => {
              const checked = selectedSet.has(p.id);
              const disabledReason = !checked && getItemDisabledReason ? getItemDisabledReason(p) : "";
              const label = isClearanceProduct(p) ? p.sku || p.title || "尾货" : factoryProductLabel(p, registry);
              const price = formatProductPriceRange(p, currencyPlan);
              const pTags = productTags(p);

              return (
                <div
                  key={p.id}
                  role="button"
                  tabIndex={disabled || Boolean(disabledReason) ? -1 : 0}
                  aria-pressed={checked}
                  title={disabledReason || undefined}
                  onClick={() => {
                    if (disabled || disabledReason) return;
                    onToggleOne(p.id, !checked);
                  }}
                  onKeyDown={(e) => {
                    if (disabled || disabledReason) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onToggleOne(p.id, !checked);
                    }
                  }}
                  className={`group relative flex flex-col overflow-hidden rounded-xl border text-left transition select-none ${
                    disabledReason
                      ? "cursor-not-allowed border-slate-200 bg-slate-50/70 opacity-60"
                      : checked
                        ? "cursor-pointer border-[#0f274a] bg-blue-50/30 ring-1 ring-[#0f274a]"
                        : "cursor-pointer border-slate-200 bg-white hover:border-slate-300 hover:shadow-xs"
                  }`}
                >
                  <div className="relative aspect-square w-full overflow-hidden bg-slate-100">
                    {p.mainImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={factoryImageSrc(p.mainImage, 0, "thumb")}
                        alt={label}
                        loading="lazy"
                        className="size-full object-contain bg-white p-1.5 transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center text-[11px] text-slate-400">
                        无主图
                      </div>
                    )}

                    {/* Selection check indicator */}
                    <span
                      className={`absolute top-2 right-2 flex size-5 items-center justify-center rounded-full border transition ${
                        checked
                          ? "border-[#0f274a] bg-[#0f274a] text-white shadow-xs"
                          : "border-slate-300/90 bg-white/90 text-transparent group-hover:border-[#0f274a]"
                      }`}
                    >
                      <Check className="size-3 stroke-[2.8]" />
                    </span>

                    {/* Top-left badges */}
                    <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                      {isClearanceProduct(p) && (
                        <span className="rounded bg-amber-600/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          尾货
                        </span>
                      )}
                      {p.isBestSeller && (
                        <span className="rounded bg-[#0f274a]/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          主推
                        </span>
                      )}
                    </div>

                    {/* Zoom preview trigger */}
                    {p.mainImage && (
                      <button
                        type="button"
                        aria-label={`放大查看 ${label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setZoomProduct(p);
                        }}
                        className="absolute right-2 bottom-2 flex size-6 items-center justify-center rounded-md bg-slate-900/65 text-white opacity-0 transition group-hover:opacity-100 hover:bg-slate-900"
                      >
                        <ZoomIn className="size-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-1 p-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-slate-900">{label}</div>
                      <div className="truncate text-[11px] text-slate-500">
                        {isClearanceProduct(p)
                          ? `库存 ${p.stockQty ?? 0}`
                          : `${categoryZh(p.category)} · ${materialZh(p.material)}`}
                      </div>
                      {pTags.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {pTags.slice(0, 2).map((t: string) => (
                            <span
                              key={t}
                              className="rounded bg-indigo-50 px-1 py-0 text-[10px] text-indigo-700"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-baseline justify-between gap-1 pt-0.5 tabular-nums">
                      <span className="text-xs font-semibold text-slate-900">{price.primary}</span>
                      {price.secondary && (
                        <span className="truncate text-[10px] text-slate-400">{price.secondary}</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className={`${maxHeightClass} space-y-1.5 overflow-y-auto pr-1`}>
          {pageItems.map((p) => {
            const checked = selectedSet.has(p.id);
            const disabledReason = !checked && getItemDisabledReason ? getItemDisabledReason(p) : "";
            const label = isClearanceProduct(p) ? p.sku || p.title || "尾货" : factoryProductLabel(p, registry);
            const price = formatProductPriceRange(p, currencyPlan);
            const pTags = productTags(p);

            return (
              <label
                key={p.id}
                title={disabledReason || undefined}
                className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-xs transition ${
                  disabledReason
                    ? "cursor-not-allowed border-slate-200 bg-slate-50/70 opacity-60"
                    : checked
                      ? "cursor-pointer border-[#0f274a] bg-blue-50/35"
                      : "cursor-pointer border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <input
                  type="checkbox"
                  disabled={disabled || Boolean(disabledReason)}
                  checked={checked}
                  onChange={(e) => onToggleOne(p.id, e.target.checked)}
                  className="size-3.5 shrink-0"
                />
                <div className="relative size-11 shrink-0 overflow-hidden rounded-md border border-slate-100 bg-white">
                  {p.mainImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={factoryImageSrc(p.mainImage, 0, "thumb")}
                      alt={label}
                      loading="lazy"
                      className="size-full object-contain p-0.5"
                    />
                  ) : (
                    <div className="flex size-full items-center justify-center text-[10px] text-slate-400">无图</div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-semibold text-slate-900">{label}</span>
                    {isClearanceProduct(p) && (
                      <span className="rounded bg-amber-100 px-1.5 py-0 text-[10px] font-medium text-amber-800">
                        尾货
                      </span>
                    )}
                    {p.isBestSeller && (
                      <span className="rounded bg-blue-50 px-1.5 py-0 text-[10px] font-medium text-[#0f274a]">
                        主推
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                    <span>
                      {isClearanceProduct(p)
                        ? `库存 ${p.stockQty ?? 0}`
                        : `${categoryZh(p.category)} · ${materialZh(p.material)}`}
                    </span>
                    {p.title && <span className="truncate text-slate-400">· {p.title}</span>}
                    {pTags.slice(0, 2).map((t: string) => (
                      <span key={t} className="rounded bg-indigo-50 px-1 text-[10px] text-indigo-700">
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <div className="font-semibold text-slate-900">{price.primary}</div>
                  {price.secondary && <div className="text-[10px] text-slate-400">{price.secondary}</div>}
                </div>
                {p.mainImage && (
                  <button
                    type="button"
                    aria-label={`放大查看 ${label}`}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setZoomProduct(p);
                    }}
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <ZoomIn className="size-3.5" />
                  </button>
                )}
              </label>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs text-slate-500">
          <span className="tabular-nums">
            第 {safePage} / {totalPages} 页（共 {items.length} 款）
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage(Math.max(1, safePage - 1))}
              className="inline-flex size-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="size-3.5" />
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage(Math.min(totalPages, safePage + 1))}
              className="inline-flex size-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronRight className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Lightbox modal for inspecting bag design clearly */}
      {zoomProduct && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/75 p-4"
          onClick={() => setZoomProduct(null)}
        >
          <div
            className="relative max-w-lg w-full overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  {isClearanceProduct(zoomProduct)
                    ? zoomProduct.sku || zoomProduct.title || "尾货"
                    : factoryProductLabel(zoomProduct, registry)}
                </div>
                <div className="text-xs text-slate-500">
                  {isClearanceProduct(zoomProduct)
                    ? `尾货专区 · 库存 ${zoomProduct.stockQty ?? 0}`
                    : `${categoryZh(zoomProduct.category)} · ${materialZh(zoomProduct.material)}`}
                  {" · "}
                  {formatProductPriceRange(zoomProduct, currencyPlan).primary}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setZoomProduct(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="flex max-h-[65vh] items-center justify-center bg-slate-50 p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={factoryImageSrc(zoomProduct.mainImage, 0, "full")}
                alt={zoomProduct.sku || "产品大图"}
                className="max-h-[58vh] w-auto object-contain"
              />
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-3">
              <button
                type="button"
                onClick={() => setZoomProduct(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                关闭
              </button>
              <button
                type="button"
                disabled={disabled || (!selectedSet.has(zoomProduct.id) && Boolean(getItemDisabledReason?.(zoomProduct)))}
                onClick={() => {
                  onToggleOne(zoomProduct.id, !selectedSet.has(zoomProduct.id));
                  setZoomProduct(null);
                }}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-medium text-white ${
                  selectedSet.has(zoomProduct.id)
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-[#0f274a] hover:bg-[#173a6b]"
                }`}
              >
                {selectedSet.has(zoomProduct.id) ? "从已选清单移除" : "勾选加入清单"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
