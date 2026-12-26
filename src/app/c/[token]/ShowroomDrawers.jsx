"use client";

import { useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ImageDown,
  Package,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import { WhatsAppIcon } from "./ShowroomIcons";
import { fmtTemplate } from "./showroomI18n";
import { ColorPreferencePills } from "./ShowroomShared";
import {
  formatTotalAmount,
  imgSrc,
  parseFormattedPrice,
  QUICK_QTYS,
  variantKey,
} from "./showroomUtils";

export function ProductDetailDrawer({
  detail,
  share,
  mediaBaseUrl = "",
  currency,
  t,
  detailImgIndex,
  setDetailImgIndex,
  detailColors,
  swipeOffset,
  cart,
  cartEntriesCount,
  starterQty,
  whatsapp,
  onClose,
  onOpenCart,
  onStepImage,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onClearColors,
  onToggleColor,
  onSetCartQty,
  buildSingleStyleWhatsAppHref,
  onTrackWhatsApp,
}) {
  if (!detail) return null;

  return (
    <div
      className="showroom-backdrop-enter showroom-stone fixed inset-0 z-50 flex items-end justify-end bg-[#0B0D10]/75 backdrop-blur-[2px] sm:items-stretch"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={detail.label}
        className="showroom-drawer-enter flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-black/12 bg-[#F4F2ED] text-[#0B0D10] sm:h-full sm:max-h-none sm:max-w-xl sm:rounded-t-none sm:rounded-s-2xl sm:border-t-0 sm:border-s"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-black/10 bg-[#F4F2ED] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <span className="truncate font-medium text-[#525A66]">
              {detail.categoryEn} · {detail.materialEn}
            </span>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="showroom-press inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-black/20 bg-white/70 text-[#0B0D10] hover:border-[#0B0D10] hover:bg-[#0B0D10] hover:text-[#F5F7FA]"
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain">
          <div
            className="relative touch-pan-y overflow-hidden border-b border-black/10 bg-white select-none"
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
            onTouchCancel={onTouchEnd}
          >
            <div
              className="flex min-h-[250px] items-center justify-center p-3 transition-transform duration-150 ease-out sm:min-h-[330px]"
              style={
                swipeOffset !== 0
                  ? { transform: `translateX(${swipeOffset}px)`, transition: "none" }
                  : undefined
              }
            >
              <img
                src={imgSrc(share.token, detail, detailImgIndex, "full", mediaBaseUrl)}
                alt={`${detail.label} (${detailImgIndex + 1}/${detail.imageCount})`}
                draggable={false}
                className="mx-auto max-h-[42dvh] w-full object-contain select-none"
              />
            </div>

            {share.watermarkEnabled && share.watermarkText && (
              <div
                aria-hidden="true"
                className="showroom-mono pointer-events-none absolute inset-0 flex items-center justify-center -rotate-24 text-xs tracking-[0.2em] text-[#0B0D10]/[0.06] select-none sm:text-sm"
              >
                {share.watermarkText}
              </div>
            )}

            {detail.imageCount > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous photo"
                  onClick={() => onStepImage(-1)}
                  className="showroom-press absolute top-1/2 start-3 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-black/15 bg-white/92 text-[#0B0D10] shadow-xs hover:border-[#0B0D10] hover:bg-[#0B0D10] hover:text-[#F5F7FA]"
                >
                  <ChevronLeft className="size-4 rtl:rotate-180" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  aria-label="Next photo"
                  onClick={() => onStepImage(1)}
                  className="showroom-press absolute top-1/2 end-3 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-black/15 bg-white/92 text-[#0B0D10] shadow-xs hover:border-[#0B0D10] hover:bg-[#0B0D10] hover:text-[#F5F7FA]"
                >
                  <ChevronRight className="size-4 rtl:rotate-180" strokeWidth={1.75} />
                </button>
                <span className="showroom-mono absolute end-3 bottom-3 rounded-full bg-[#0B0D10]/85 px-2.5 py-0.5 text-[11px] font-medium text-[#F5F7FA] tabular-nums">
                  {detailImgIndex + 1} / {detail.imageCount}
                </span>
              </>
            )}
          </div>

          {detail.imageCount > 1 && (
            <div className="border-b border-black/10 bg-[#EAE6DE]/60 px-5 py-3">
              <div className="showroom-no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
                {Array.from({ length: detail.imageCount }, (_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setDetailImgIndex(idx)}
                    className={`size-14 shrink-0 overflow-hidden rounded-lg border bg-white p-1 transition-all ${
                      detailImgIndex === idx
                        ? "border-[#0B0D10] ring-1 ring-[#0B0D10]"
                        : "border-black/15 opacity-70 hover:opacity-100"
                    }`}
                  >
                    <img
                      src={imgSrc(share.token, detail, idx, "thumb", mediaBaseUrl)}
                      alt={`${detail.label} #${idx + 1}`}
                      draggable={false}
                      className="h-full w-full object-contain"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-5 p-5 sm:p-6">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="showroom-mono text-[1.65rem] leading-[1.1] font-semibold tracking-[-0.02em] text-[#0B0D10] sm:text-[1.9rem]">
                  {detail.label}
                </h2>
                {detail.isBestSeller && (
                  <span className="showroom-mono rounded-full bg-[#0B0D10] px-2.5 py-0.5 text-[10px] font-medium tracking-[0.08em] text-[#E8D6B0] uppercase">
                    {t.bestSeller}
                  </span>
                )}
              </div>
              {detail.featureText && (
                <p className="mt-2 text-sm leading-6 text-[#525A66]">{detail.featureText}</p>
              )}
            </div>

            <dl className="divide-y divide-black/10 border-y border-black/10 text-sm">
              <div className="grid grid-cols-[118px_minmax(0,1fr)] gap-3 py-2.5">
                <dt className="showroom-mono text-xs text-[#525A66]">{t.specCategory}</dt>
                <dd className="font-medium text-[#0B0D10]">{detail.categoryEn}</dd>
              </div>
              <div className="grid grid-cols-[118px_minmax(0,1fr)] gap-3 py-2.5">
                <dt className="showroom-mono text-xs text-[#525A66]">{t.specMaterial}</dt>
                <dd className="font-medium text-[#0B0D10]">{detail.materialEn}</dd>
              </div>
              {detail.variants.some((v) => v.weightKg) && (
                <div className="grid grid-cols-[118px_minmax(0,1fr)] gap-3 py-2.5">
                  <dt className="showroom-mono text-xs text-[#525A66]">{t.specWeight}</dt>
                  <dd className="showroom-mono text-xs font-medium text-[#0B0D10] tabular-nums">
                    {detail.variants.length > 1 ? (
                      <div className="flex flex-col gap-1">
                        {detail.variants
                          .filter((v) => v.weightKg)
                          .map((v) => (
                            <div key={v.index} className="whitespace-nowrap">
                              <span className="font-sans text-[#525A66]">{v.label}:</span>{" "}
                              <span>{v.weightKg} kg</span>
                            </div>
                          ))}
                      </div>
                    ) : (
                      `${detail.variants.find((v) => v.weightKg)?.weightKg} kg / pc`
                    )}
                  </dd>
                </div>
              )}
            </dl>

            {detail.colors.length > 0 && (
              <div>
                <p className="showroom-mono text-[11px] tracking-[0.12em] text-[#525A66] uppercase">
                  {t.specColors}
                </p>
                <ColorPreferencePills
                  colors={detail.colors}
                  selectedKeys={detailColors}
                  mixLabel={t.mixAllColors}
                  onClear={onClearColors}
                  onToggle={onToggleColor}
                />
              </div>
            )}

            <div className="space-y-2.5">
              <p className="showroom-mono text-[11px] tracking-[0.12em] text-[#525A66] uppercase">
                {t.wholesaleOptions}
              </p>
              {detail.variants.map((v) => {
                const qty = Number(cart[variantKey(detail, v)]?.qty || 0);
                return (
                  <div key={v.index} className="space-y-3 rounded-xl border border-black/10 bg-white p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="showroom-mono text-sm font-medium text-[#0B0D10] tabular-nums">
                          #{v.orderCode}
                          {detail.variants.length > 1 ? ` · ${v.label}` : ""}
                        </div>
                        {v.l && v.h && v.w ? (
                          <div className="showroom-mono mt-0.5 text-xs text-[#525A66] tabular-nums">
                            L {v.l} × H {v.h} × W {v.w} cm
                            {v.weightKg ? ` · ${v.weightKg} kg` : ""}
                          </div>
                        ) : null}
                      </div>
                      <div className="text-end tabular-nums">
                        <div className="text-base font-semibold text-[#0B0D10]">
                          {v.primaryPrice ? `${currency.primary.code} ${v.primaryPrice}` : t.askPrice}
                        </div>
                        {currency.secondary && v.secondaryPrice ? (
                          <div className="showroom-mono text-xs text-[#666B73]">
                            {currency.secondary.code} {v.secondaryPrice}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/8 pt-2.5">
                      <div className="flex items-center gap-1">
                        {QUICK_QTYS.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => onSetCartQty(detail, v, q, true, detailColors)}
                            className={`showroom-press showroom-mono h-8 rounded-lg border px-2.5 text-xs font-medium tabular-nums ${
                              qty === q
                                ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                                : "border-black/20 bg-[#F4F2ED] text-[#0B0D10] hover:border-[#0B0D10]"
                            }`}
                          >
                            {q}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {qty > 0 ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onSetCartQty(detail, v, -10, false, detailColors)}
                              className="showroom-press h-9 rounded-lg border border-black/25 bg-[#F4F2ED] px-2.5 text-xs font-medium text-[#0B0D10] hover:border-[#0B0D10] hover:bg-white"
                            >
                              -10
                            </button>
                            <input
                              type="number"
                              min={0}
                              step={10}
                              aria-label="Quantity"
                              value={qty}
                              onChange={(e) =>
                                onSetCartQty(detail, v, Number(e.target.value), true, detailColors)
                              }
                              className="showroom-mono h-9 w-18 rounded-lg border border-black/25 bg-white px-2 text-center text-sm font-medium text-[#0B0D10] tabular-nums outline-none focus:border-[#0B0D10]"
                            />
                            <button
                              type="button"
                              onClick={() => onSetCartQty(detail, v, 10, false, detailColors)}
                              className="showroom-press h-9 rounded-lg bg-[#0B0D10] px-2.5 text-xs font-medium text-[#E8D6B0] hover:bg-[#191E27]"
                            >
                              +10
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSetCartQty(detail, v, starterQty, true, detailColors)}
                            className="showroom-press showroom-lift h-9 rounded-lg bg-[#0B0D10] px-4 text-xs font-medium text-[#E8D6B0] hover:bg-[#191E27]"
                          >
                            {t.addBtn} ({starterQty} {t.pcs})
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-black/10 bg-[#EAE6DE]/85 px-5 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          {whatsapp && (
            <a
              href={buildSingleStyleWhatsAppHref(detail)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onTrackWhatsApp([`${detail.label}:detail_direct`])}
              className="showroom-press showroom-lift inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#0B0D10] px-4 text-xs font-semibold text-[#E8D6B0] hover:bg-[#191E27] sm:text-sm"
            >
              <WhatsAppIcon className="size-4 shrink-0" />
              <span>{t.askCasonStyle}</span>
            </a>
          )}
          {cartEntriesCount > 0 && (
            <button
              type="button"
              onClick={onOpenCart}
              className="showroom-press inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-black/25 bg-white px-4 text-xs font-semibold text-[#0B0D10] hover:border-[#0B0D10]"
            >
              <ShoppingBag className="size-3.5" strokeWidth={1.75} />
              <span>
                {t.reviewList} ({cartEntriesCount})
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function SelectionCartDrawer({
  open,
  share,
  mediaBaseUrl = "",
  currency,
  t,
  cartEntries,
  totalPcs,
  moqTarget,
  moqReached,
  moqRemaining,
  moqProgressPct,
  primaryFractionDigits,
  cartTotals,
  packingEstimate,
  inquiryMeta,
  inquiryHref,
  inquiryText,
  pngStatus,
  copied,
  copyManually,
  onClose,
  onClearCart,
  onSetCart,
  onToggleItemColor,
  onUpdateMeta,
  onTrackWhatsApp,
  onExportPng,
  onCopyInquiry,
}) {
  const [destOpen, setDestOpen] = useState(false);

  if (!open) return null;

  const showDestInput = destOpen || inquiryMeta.destination.trim().length > 0;

  return (
    <div
      className="showroom-backdrop-enter showroom-stone fixed inset-0 z-50 flex items-end justify-end bg-[#0B0D10]/75 backdrop-blur-[2px] sm:items-stretch"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.inquiryList}
        className="showroom-drawer-enter flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-black/12 bg-[#F4F2ED] text-[#0B0D10] sm:h-full sm:max-h-none sm:max-w-lg sm:rounded-t-none sm:rounded-s-2xl sm:border-t-0 sm:border-s"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 border-b border-black/10 bg-[#F4F2ED] px-4 pt-3.5 pb-3 sm:px-5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-baseline gap-2.5">
                <h2 className="showroom-serif text-xl leading-none text-[#0B0D10] sm:text-2xl">
                  {t.inquiryList}
                </h2>
                <span className="showroom-mono text-[11px] text-[#525A66] tabular-nums">
                  {cartEntries.length}{" "}
                  {cartEntries.length === 1 ? t.styleSingular : t.stylePlural} ·{" "}
                  {totalPcs.toLocaleString("en-US")} {t.pcs}
                </span>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={onClearCart}
                className="showroom-press rounded-lg px-2 py-1.5 text-xs font-medium text-[#525A66] hover:bg-black/5 hover:text-rose-700"
              >
                {t.clear}
              </button>
              <button
                type="button"
                aria-label="Close inquiry list"
                onClick={onClose}
                className="showroom-press inline-flex size-8 items-center justify-center rounded-lg border border-black/20 bg-white/75 text-[#0B0D10] hover:border-[#0B0D10] hover:bg-[#0B0D10] hover:text-[#F5F7FA]"
              >
                <X className="size-4" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <div className="mt-2.5">
            <div className="showroom-mono flex items-center justify-between text-[10.5px] tabular-nums">
              <span className="text-[#525A66]">
                {fmtTemplate(t.moqProgress, { cur: totalPcs, target: moqTarget })}
              </span>
              <span className={moqReached ? "font-semibold text-[#0B0D10]" : "text-[#666B73]"}>
                {moqReached ? t.moqReached : fmtTemplate(t.moqRemaining, { rem: moqRemaining })}
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-black/10">
              <div
                className="h-full rounded-full bg-[#0B0D10] transition-[width] duration-300"
                style={{ width: `${moqProgressPct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-4 py-3 sm:px-5 sm:py-3.5">
          {cartEntries.map((item) => {
            const pUnit = parseFormattedPrice(item.primaryPrice);
            const linePrimary =
              pUnit !== null ? formatTotalAmount(pUnit * item.qty, primaryFractionDigits) : "";
            return (
              <div key={item.key} className="space-y-2 rounded-xl border border-black/10 bg-white p-3">
                <div className="flex items-center gap-3">
                  <img
                    src={imgSrc(share.token, item, 0, "thumb", mediaBaseUrl)}
                    alt={item.label}
                    draggable={false}
                    className="size-14 shrink-0 rounded-lg border border-black/8 bg-[#FAF9F7] object-contain"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="showroom-mono truncate text-sm font-semibold text-[#0B0D10]">
                        #{item.orderCode}
                        {item.variantLabel && item.variantLabel !== "Standard" ? (
                          <span className="font-sans text-xs font-medium text-[#525A66]">
                            {" "}
                            · {item.variantLabel}
                          </span>
                        ) : null}
                      </div>
                      {linePrimary ? (
                        <div className="showroom-mono shrink-0 text-sm font-semibold text-[#0B0D10] tabular-nums">
                          {currency.primary.code} {linePrimary}
                        </div>
                      ) : null}
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="showroom-mono truncate text-[11px] text-[#666B73] tabular-nums">
                        {item.primaryPrice
                          ? `${currency.primary.code} ${item.primaryPrice} / pc`
                          : t.askPrice}
                      </span>

                      <div className="flex shrink-0 items-center gap-1">
                        <input
                          type="number"
                          min={1}
                          aria-label={`Quantity for ${item.orderCode}`}
                          value={item.qty}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            onSetCart((prev) => {
                              if (!Number.isFinite(val) || val <= 0) {
                                const copy = { ...prev };
                                delete copy[item.key];
                                return copy;
                              }
                              return {
                                ...prev,
                                [item.key]: {
                                  ...prev[item.key],
                                  qty: Math.min(999999, Math.round(val)),
                                },
                              };
                            });
                          }}
                          className="showroom-mono h-8 w-16 rounded-lg border border-black/20 bg-[#F4F2ED] px-2 text-center text-xs font-semibold text-[#0B0D10] tabular-nums outline-none focus:border-[#0B0D10] focus:bg-white"
                        />
                        <button
                          type="button"
                          aria-label="Remove item"
                          onClick={() =>
                            onSetCart((prev) => {
                              const copy = { ...prev };
                              delete copy[item.key];
                              return copy;
                            })
                          }
                          className="showroom-press rounded-lg p-1.5 text-[#666B73] hover:bg-black/5 hover:text-rose-700"
                        >
                          <Trash2 className="size-3.5" strokeWidth={1.6} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {item.availableColors && item.availableColors.length > 1 && (
                  <ColorPreferencePills
                    colors={item.availableColors}
                    selectedKeys={item.colors || []}
                    mixLabel={t.mixAllColors}
                    onClear={() => onToggleItemColor(item.key, "__mix__")}
                    onToggle={(colorKey) => onToggleItemColor(item.key, colorKey)}
                    compact
                  />
                )}
              </div>
            );
          })}

          <div className="space-y-2 rounded-xl border border-black/8 bg-white/80 p-2.5">
            <div
              role="group"
              aria-label={t.orderTypeLabel}
              className="grid grid-cols-2 gap-1 rounded-full border border-black/10 bg-[#F4F2ED] p-0.5"
            >
              {[
                ["ready_stock", t.modeReadyStock],
                ["oem", t.modeOem],
              ].map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={inquiryMeta.orderMode === mode}
                  onClick={() => onUpdateMeta({ orderMode: mode })}
                  className={`showroom-press h-8 rounded-full px-2.5 text-xs font-medium transition-colors ${
                    inquiryMeta.orderMode === mode
                      ? "bg-[#0B0D10] text-[#E8D6B0] shadow-xs"
                      : "text-[#525A66] hover:text-[#0B0D10]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {showDestInput ? (
              <div className="space-y-1.5">
                <input
                  type="text"
                  aria-label={t.destinationLabel}
                  value={inquiryMeta.destination}
                  onChange={(e) => onUpdateMeta({ destination: e.target.value })}
                  placeholder={t.destinationPlaceholder}
                  className="h-9 w-full rounded-lg border border-black/18 bg-white px-2.5 text-xs text-[#0B0D10] placeholder:text-[#666B73] outline-none focus:border-[#0B0D10]"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    aria-label="Your Name"
                    value={inquiryMeta.buyerName || ""}
                    onChange={(e) => onUpdateMeta({ buyerName: e.target.value })}
                    placeholder="Your name (optional)"
                    className="h-8 w-full rounded-lg border border-black/15 bg-white px-2 text-xs text-[#0B0D10] placeholder:text-[#666B73] outline-none focus:border-[#0B0D10]"
                  />
                  <input
                    type="text"
                    aria-label="Your WhatsApp"
                    value={inquiryMeta.buyerContact || ""}
                    onChange={(e) => onUpdateMeta({ buyerContact: e.target.value })}
                    placeholder="WhatsApp / Phone (opt.)"
                    className="h-8 w-full rounded-lg border border-black/15 bg-white px-2 text-xs text-[#0B0D10] placeholder:text-[#666B73] outline-none focus:border-[#0B0D10]"
                  />
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setDestOpen(true)}
                className="showroom-press inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium text-[#525A66] hover:text-[#0B0D10]"
              >
                <Plus className="size-3" strokeWidth={1.75} />
                <span>{t.destinationLabel} / Contact (Optional)</span>
              </button>
            )}
          </div>
        </div>

        <div className="shrink-0 border-t border-black/10 bg-[#EAE6DE]/90 px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#0B0D10]">{t.estTotalValue}</div>
              <p className="mt-0.5 text-[10.5px] text-[#666B73]">
                {t.wholesaleDisclaimer}
                {cartTotals.unpricedCount > 0 ? ` · +${cartTotals.unpricedCount} unpriced` : ""}
              </p>
            </div>
            <div className="shrink-0 text-end tabular-nums">
              {cartTotals.hasPrimary && (
                <div className="showroom-mono text-lg leading-tight font-semibold text-[#0B0D10]">
                  {currency.primary.code} {cartTotals.primaryFormatted}
                </div>
              )}
              {currency.secondary && cartTotals.hasSecondary ? (
                <div className="showroom-mono mt-0.5 text-[11px] text-[#525A66]">
                  ≈ {currency.secondary.code} {cartTotals.secondaryFormatted}
                </div>
              ) : null}
            </div>
          </div>

          {packingEstimate.hasAny && (
            <div className="mt-2 flex items-center gap-1.5 border-t border-black/8 pt-1.5 text-[11px] text-[#525A66]">
              <Package className="size-3 shrink-0 text-[#666B73]" strokeWidth={1.75} />
              <span className="showroom-mono tabular-nums">
                {packingEstimate.weightKg > 0 ? `~${packingEstimate.weightKg.toFixed(1)} kg` : ""}
                {packingEstimate.weightKg > 0 && packingEstimate.cbm > 0 ? " · " : ""}
                {packingEstimate.cbm > 0 ? `~${packingEstimate.cbm.toFixed(2)} CBM` : ""}
              </span>
            </div>
          )}

          <div className="mt-3 space-y-2">
            {inquiryHref ? (
              <>
                <a
                  href={inquiryHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onTrackWhatsApp()}
                  className="showroom-press showroom-lift flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0B0D10] px-4 text-sm font-semibold text-[#E8D6B0] hover:bg-[#191E27]"
                >
                  <WhatsAppIcon className="size-4 shrink-0" />
                  <span>{t.sendWhatsApp}</span>
                </a>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={pngStatus === "exporting"}
                    onClick={onExportPng}
                    className="showroom-press inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-black/20 bg-white/90 px-3 text-xs font-medium text-[#0B0D10] hover:border-[#0B0D10] hover:bg-white disabled:opacity-60"
                  >
                    {pngStatus === "done" ? (
                      <Check className="size-3.5 text-emerald-700" />
                    ) : (
                      <ImageDown className="size-3.5" strokeWidth={1.75} />
                    )}
                    <span>
                      {pngStatus === "exporting"
                        ? t.savingImage
                        : pngStatus === "done"
                          ? t.savedImage
                          : t.saveImage}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={onCopyInquiry}
                    className="showroom-press inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-black/20 bg-white/90 px-3 text-xs font-medium text-[#0B0D10] hover:border-[#0B0D10] hover:bg-white"
                  >
                    {copied ? (
                      <Check className="size-3.5 text-emerald-700" />
                    ) : (
                      <Copy className="size-3.5" strokeWidth={1.75} />
                    )}
                    <span aria-live="polite">{copied ? t.copied : t.copyList}</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={pngStatus === "exporting"}
                  onClick={onExportPng}
                  className="showroom-press inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-black/20 bg-white px-3 text-xs font-semibold text-[#0B0D10] hover:border-[#0B0D10] disabled:opacity-60"
                >
                  {pngStatus === "done" ? (
                    <Check className="size-3.5 text-emerald-700" />
                  ) : (
                    <ImageDown className="size-3.5" strokeWidth={1.75} />
                  )}
                  <span>
                    {pngStatus === "exporting"
                      ? t.savingImage
                      : pngStatus === "done"
                        ? t.savedImage
                        : t.saveImage}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onCopyInquiry}
                  className="showroom-press showroom-lift inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#0B0D10] px-3 text-xs font-semibold text-[#E8D6B0] hover:bg-[#191E27]"
                >
                  {copied ? (
                    <Check className="size-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="size-3.5" strokeWidth={1.75} />
                  )}
                  <span aria-live="polite">{copied ? t.copied : t.copyList}</span>
                </button>
              </div>
            )}
          </div>

          {copyManually && (
            <label className="mt-3 block text-xs font-medium text-[#525A66]" role="status">
              Select and copy the list below.
              <textarea
                readOnly
                value={inquiryText}
                onFocus={(event) => event.currentTarget.select()}
                className="showroom-mono mt-1.5 min-h-24 w-full rounded-lg border border-black/25 bg-white p-2 text-xs text-[#0B0D10]"
              />
            </label>
          )}
        </div>
      </div>
    </div>
  );
}
