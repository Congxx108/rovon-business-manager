"use client";

import { useState } from "react";
import { ArrowUpRight, ShieldCheck, Truck, Video, X } from "lucide-react";
import { WhatsAppIcon } from "./ShowroomIcons";

const BRAND_SITE_URL = "https://rovonglobal.com";

export function FactoryProofModal({
  open,
  onClose,
  t,
  brand,
  factoryPhotoSrc,
  whatsapp,
  onWhatsAppClick,
}) {
  const [factoryImgError, setFactoryImgError] = useState(false);

  if (!open) return null;

  const metrics = [
    { value: "50", label: t.metricLines },
    { value: "6,000 m²", label: t.metricWarehouse },
    { value: "400+", label: t.metricWorkers },
    { value: "~5,000", label: t.metricShipments },
  ];

  const videoCallHref = whatsapp
    ? `${whatsapp}?text=${encodeURIComponent(
        "Hi Cason, I am viewing your ROVON wholesale catalog and would like a quick live video walk-through of the factory and ready stock."
      )}`
    : "";

  return (
    <div
      className="showroom-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-[#0B0D10]/82 backdrop-blur-[2px] sm:items-center sm:p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.factoryModalTitle}
        className="showroom-drawer-enter relative max-h-[92dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-2xl border border-white/15 bg-[#12151B] text-[#F5F7FA] shadow-[0_24px_64px_rgba(0,0,0,0.65)] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-white/[0.08] bg-[#12151B]/95 px-5 py-4 backdrop-blur-md">
          <div className="flex items-center gap-2 text-[#E8D6B0]">
            <ShieldCheck className="size-4 shrink-0" strokeWidth={1.75} />
            <span className="showroom-mono text-[11px] tracking-[0.14em] uppercase">
              {t.factoryModalEyebrow}
            </span>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="showroom-press inline-flex size-9 items-center justify-center rounded-lg border border-white/25 text-[#F5F7FA] hover:border-[#E8D6B0] hover:text-[#E8D6B0]"
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-7">
          <h2 className="showroom-serif text-[1.95rem] leading-[1.06] tracking-[-0.008em] text-[#F5F7FA] sm:text-[2.4rem]">
            {t.factoryModalTitle}
          </h2>
          <p className="mt-2.5 text-sm leading-6 text-[#A7B0BC]">{t.factoryModalBody}</p>

          {/* Verified Factory & Owner Documentary Photos */}
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <figure className="overflow-hidden rounded-xl border border-white/10 bg-[#0B0D10]">
              <img
                src="/showroom/rovon-wholesale-catalog-v1.jpg"
                alt="Cason inspecting bags on the ROVON factory floor in Baigou, China"
                className="showroom-factory-grade aspect-[1200/630] w-full object-cover"
              />
              <figcaption className="showroom-mono border-t border-white/[0.07] px-3 py-2 text-[10px] tracking-[0.06em] text-[#A7B0BC] uppercase">
                Cason · Baigou Workshop Floor
              </figcaption>
            </figure>

            {brand.hasFactoryPhoto && !factoryImgError ? (
              <figure className="overflow-hidden rounded-xl border border-white/10 bg-[#0B0D10]">
                <img
                  src={factoryPhotoSrc}
                  alt="Inside the ROVON bag factory"
                  onError={() => setFactoryImgError(true)}
                  className="showroom-factory-grade aspect-[16/10] w-full object-cover"
                />
                <figcaption className="showroom-mono border-t border-white/[0.07] px-3 py-2 text-[10px] tracking-[0.06em] text-[#A7B0BC] uppercase">
                  ROVON Production &amp; Stock Floor
                </figcaption>
              </figure>
            ) : (
              <div className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#0B0D10] p-4">
                <div>
                  <p className="showroom-mono text-[10px] tracking-[0.14em] text-[#B9A682] uppercase">
                    Factory Address
                  </p>
                  <p className="mt-2 text-sm leading-6 text-[#F5F7FA]">
                    No. 376, Wuyi East Road, Baigou Town, Gaobeidian City, Hebei, China
                  </p>
                </div>
                <div className="mt-4 flex items-center gap-2 border-t border-white/[0.08] pt-3 text-xs text-[#A7B0BC]">
                  <Video className="size-4 shrink-0 text-[#E8D6B0]" strokeWidth={1.6} />
                  <span>Live video inspection available any working day</span>
                </div>
              </div>
            )}
          </div>

          {/* 4 Verified Factory Metrics */}
          <dl className="mt-5 grid grid-cols-2 gap-4 border-y border-white/10 py-4 sm:grid-cols-4">
            {metrics.map((m) => (
              <div key={m.label}>
                <dt className="text-[11px] text-[#7A8391]">{m.label}</dt>
                <dd className="showroom-mono mt-1 text-lg font-medium text-[#E8D6B0] tabular-nums">
                  {m.value}
                </dd>
              </div>
            ))}
          </dl>

          {/* Honest Freight / Cargo Agent Assurance */}
          <div className="mt-5 flex items-start gap-3 rounded-xl border border-white/10 bg-[#0B0D10] p-3.5 text-xs leading-5 text-[#A7B0BC]">
            <Truck className="mt-0.5 size-4 shrink-0 text-[#E8D6B0]" strokeWidth={1.6} />
            <div>
              <p className="font-medium text-[#F5F7FA]">{t.cargoNote}</p>
              <p className="mt-1 text-[#7A8391]">
                No. 376, Wuyi East Road, Baigou Town, Hebei, China · cason@rovonglobal.com
              </p>
            </div>
          </div>

          {/* Actions */}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {videoCallHref && (
              <a
                href={videoCallHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onWhatsAppClick}
                className="showroom-press showroom-lift inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#E8D6B0] px-5 text-xs font-semibold text-[#0B0D10] hover:bg-[#F2E5C9] sm:text-sm"
              >
                <WhatsAppIcon className="size-4 shrink-0" />
                <span>{t.liveVideoCta}</span>
              </a>
            )}
            <a
              href={BRAND_SITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="showroom-press inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/25 px-4 text-xs font-medium text-[#F5F7FA] hover:border-[#E8D6B0] hover:text-[#E8D6B0]"
            >
              <span>{t.visitSite}</span>
              <ArrowUpRight className="size-3.5" strokeWidth={1.75} />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
