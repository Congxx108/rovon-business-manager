"use client";

import { useRef, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Lock, Minus, Plus } from "lucide-react";
import { BRAND_SITE_URL, imgSrc, WATERMARK_TILES } from "./showroomUtils";

export function BrandWordmark({ linked = true }) {
  const inner = (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[#F5F7FA]">
      <span className="text-[0.8125rem] font-semibold tracking-[0.12em] uppercase sm:text-sm sm:tracking-[0.14em]">
        CASON
      </span>
      <span className="font-normal text-[#B9A682]" aria-hidden="true">
        /
      </span>
      <span className="text-[0.8125rem] font-normal tracking-[0.14em] text-[#F5F7FA]/80 uppercase sm:text-sm sm:tracking-[0.18em]">
        ROVON
      </span>
    </span>
  );

  if (!linked) return inner;
  return (
    <a
      href={BRAND_SITE_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="CASON / ROVON — Visit rovonglobal.com"
      className="showroom-press inline-flex items-center hover:opacity-90"
    >
      {inner}
    </a>
  );
}

export function CatalogCardPhotos({ product, token, mediaBaseUrl = "", selected, onOpen, bestSellerLabel, large = false }) {
  const [index, setIndex] = useState(0);
  const touchStart = useRef(null);
  const suppressClick = useRef(false);
  const count = Math.min(product.imageCount, 5);
  const canSwipe = count > 1;

  function step(delta) {
    setIndex((current) => (current + delta + count) % count);
  }

  return (
    <div className="relative bg-[#FAF9F7]">
      <button
        type="button"
        aria-label={`Open ${product.label} details`}
        className={`relative block w-full touch-pan-y overflow-hidden bg-[#FAF9F7] text-left ${
          large ? "aspect-[4/3] sm:aspect-square" : "aspect-square"
        }`}
        onPointerDown={(event) => {
          suppressClick.current = false;
          if (canSwipe && event.isPrimary && event.pointerType !== "mouse") {
            touchStart.current = { x: event.clientX, y: event.clientY };
          }
        }}
        onPointerCancel={() => {
          touchStart.current = null;
        }}
        onPointerUp={(event) => {
          const start = touchStart.current;
          touchStart.current = null;
          if (!start) return;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (Math.abs(dx) >= 32 && Math.abs(dx) > Math.abs(dy) * 1.25) {
            suppressClick.current = true;
            step(dx < 0 ? 1 : -1);
          }
        }}
        onKeyDown={(event) => {
          if (!canSwipe || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
          event.preventDefault();
          step(event.key === "ArrowLeft" ? -1 : 1);
        }}
        onClick={(event) => {
          const dragged = event.detail !== 0 && suppressClick.current;
          suppressClick.current = false;
          if (!dragged) onOpen(product, index);
        }}
      >
        <img
          src={imgSrc(token, product, index, large ? "full" : "thumb", mediaBaseUrl)}
          alt={product.label}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="h-full w-full object-contain select-none motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)] motion-safe:group-hover:scale-[1.03]"
        />
        {product.isBestSeller && (
          <span className="showroom-mono absolute top-2 start-2 rounded-full bg-[#0B0D10]/88 px-2.5 py-0.5 text-[9.5px] font-medium tracking-[0.06em] text-[#E8D6B0] uppercase backdrop-blur-xs">
            {bestSellerLabel}
          </span>
        )}
        {selected > 0 && (
          <span className="showroom-mono absolute top-2 end-2 rounded-full bg-[#0B0D10] px-2 py-0.5 text-[10px] font-medium tracking-[0.04em] text-[#E8D6B0] tabular-nums shadow-xs">
            {selected}
          </span>
        )}
      </button>
      {canSwipe && (
        <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-white/15 bg-[#0B0D10]/78 px-1 py-0.5 backdrop-blur-xs">
          <button
            type="button"
            aria-label={`Previous photo for ${product.label}`}
            onClick={() => step(-1)}
            className="showroom-press grid size-6 place-items-center rounded-full text-[#F5F7FA]/85 hover:text-[#E8D6B0]"
          >
            <ChevronLeft className="size-3.5 rtl:rotate-180" strokeWidth={1.75} />
          </button>
          <span
            aria-live="polite"
            className="showroom-mono px-1 text-[10px] font-medium tracking-[0.06em] text-[#F5F7FA] tabular-nums"
          >
            {index + 1} / {count}
          </span>
          <button
            type="button"
            aria-label={`Next photo for ${product.label}`}
            onClick={() => step(1)}
            className="showroom-press grid size-6 place-items-center rounded-full text-[#F5F7FA]/85 hover:text-[#E8D6B0]"
          >
            <ChevronRight className="size-3.5 rtl:rotate-180" strokeWidth={1.75} />
          </button>
        </div>
      )}
    </div>
  );
}

export function QtyStepper({ label, qty, pcsLabel, onStep, fullWidth = false }) {
  return (
    <div
      className={`inline-flex h-9 items-center overflow-hidden rounded-lg border border-[#0B0D10] bg-[#0B0D10] text-[#F5F7FA] ${
        fullWidth ? "w-full justify-between" : ""
      }`}
    >
      <button
        type="button"
        aria-label={`Decrease quantity for ${label}`}
        onClick={() => onStep(-10)}
        className="showroom-press grid h-full w-9 place-items-center text-[#E8D6B0] hover:bg-[#191E27]"
      >
        <Minus className="size-3.5" strokeWidth={2} />
      </button>
      <span
        className={`showroom-mono text-[11.5px] font-medium tabular-nums ${
          fullWidth ? "text-[#F5F7FA]" : "min-w-14 px-2 text-center"
        }`}
      >
        {qty} {pcsLabel}
      </span>
      <button
        type="button"
        aria-label={`Increase quantity for ${label}`}
        onClick={() => onStep(10)}
        className="showroom-press grid h-full w-9 place-items-center text-[#E8D6B0] hover:bg-[#191E27]"
      >
        <Plus className="size-3.5" strokeWidth={2} />
      </button>
    </div>
  );
}

export function ColorPreferencePills({
  colors,
  selectedKeys,
  mixLabel,
  onClear,
  onToggle,
  compact = false,
}) {
  const pillClass = compact ? "px-2.5 py-0.5 text-[10px]" : "px-3 py-1 text-xs";
  return (
    <div className={`flex flex-wrap items-center ${compact ? "gap-1.5 border-t border-black/8 pt-2" : "mt-2 gap-1.5"}`}>
      <button
        type="button"
        aria-pressed={selectedKeys.length === 0}
        onClick={onClear}
        className={`showroom-press rounded-full border font-medium transition-colors ${pillClass} ${
          selectedKeys.length === 0
            ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
            : compact
              ? "border-black/15 bg-[#F4F2ED] text-[#525A66] hover:border-[#0B0D10]"
              : "border-black/20 bg-white text-[#0B0D10] hover:border-[#0B0D10]"
        }`}
      >
        {mixLabel}
      </button>
      {colors.map((c) => {
        const active = selectedKeys.includes(c.key);
        return (
          <button
            key={c.key}
            type="button"
            aria-pressed={active}
            onClick={() => onToggle(c.key)}
            className={`showroom-press inline-flex items-center rounded-full border font-medium transition-colors ${
              compact ? "gap-1" : "gap-1.5"
            } ${pillClass} ${
              active
                ? "border-[#0B0D10] bg-[#0B0D10] text-[#F5F7FA]"
                : compact
                  ? "border-black/15 bg-white text-[#525A66] hover:border-[#0B0D10]"
                  : "border-black/20 bg-white text-[#0B0D10] hover:border-[#0B0D10]"
            }`}
          >
            <span
              className={`rounded-full border ${
                compact ? "size-2" : "size-2.5"
              } ${active ? "border-white/55" : "border-black/25"}`}
              style={{ backgroundColor: c.hex }}
            />
            <span>{c.en}</span>
          </button>
        );
      })}
    </div>
  );
}

export function WatermarkOverlay({ text }) {
  if (!text) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-30 overflow-hidden select-none"
    >
      <div className="grid h-[145vh] w-[145vw] -translate-x-[20%] -translate-y-[18%] -rotate-[26deg] grid-cols-2 gap-x-36 gap-y-44 sm:grid-cols-3">
        {WATERMARK_TILES.map((idx) => (
          <div
            key={idx}
            className="showroom-mono flex items-center justify-center px-8 whitespace-nowrap text-[11px] font-normal tracking-[0.22em] text-[#0B0D10]/[0.042] sm:text-xs"
          >
            {text}
          </div>
        ))}
      </div>
    </div>
  );
}

export function ShareBlockedView({ title, en, zh }) {
  return (
    <main className="showroom-obsidian-matte relative flex min-h-dvh items-center justify-center px-4 py-12 text-[#F5F7FA]">
      <div aria-hidden="true" className="showroom-grain pointer-events-none absolute inset-0" />
      <div className="relative w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#12151B] p-8 text-center sm:p-10">
        <div className="flex justify-center">
          <BrandWordmark />
        </div>
        <div className="mx-auto mt-7 flex size-11 items-center justify-center rounded-xl border border-[#E8D6B0]/35 bg-[#0B0D10] text-[#E8D6B0]">
          <Lock className="size-4.5" strokeWidth={1.5} />
        </div>
        <p className="showroom-mono mt-5 text-[11px] tracking-[0.18em] text-[#B9A682] uppercase">
          FACTORY SHOWROOM · BAIGOU, CHINA
        </p>
        <h1 className="showroom-serif mt-2.5 text-[2rem] leading-[1.08] tracking-[-0.006em] text-[#F5F7FA]">
          {title}
        </h1>
        <p className="mt-3.5 text-sm leading-6 text-[#A7B0BC]">{en}</p>
        <p lang="zh-CN" className="mt-2 text-xs leading-5 text-[#7A8391]">
          {zh}
        </p>
        <div className="mt-7 border-t border-white/[0.08] pt-5">
          <a
            href={BRAND_SITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="showroom-editorial-link inline-flex text-xs font-medium text-[#E8D6B0] hover:text-[#F2E5C9]"
          >
            <span>Visit rovonglobal.com</span>
            <ArrowUpRight className="size-3.5" strokeWidth={1.75} />
          </a>
        </div>
      </div>
    </main>
  );
}

export function SharePasswordGate({ token, title, customerLabel, shortCode }) {
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    if (!password.trim() || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch(`/api/share/${encodeURIComponent(token)}/unlock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error || "Incorrect password.");
        setSubmitting(false);
        return;
      }
      window.location.reload();
    } catch {
      setError("Network error. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <main className="showroom-obsidian-matte relative flex min-h-dvh items-center justify-center px-4 py-12 text-[#F5F7FA]">
      <div aria-hidden="true" className="showroom-grain pointer-events-none absolute inset-0" />
      <form
        onSubmit={submit}
        className="relative w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#12151B] p-7 sm:p-9"
      >
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-5">
          <BrandWordmark />
          <span className="showroom-mono text-[11px] tracking-[0.12em] text-[#B9A682] tabular-nums">
            #{shortCode}
          </span>
        </div>

        <div className="mt-6 flex items-start gap-3.5">
          <div className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl border border-[#E8D6B0]/35 bg-[#0B0D10] text-[#E8D6B0]">
            <Lock className="size-4" strokeWidth={1.5} />
          </div>
          <div className="min-w-0">
            <p className="showroom-mono text-[11px] tracking-[0.14em] text-[#B9A682] uppercase">
              Private Showroom
            </p>
            <h1 className="showroom-serif mt-1 text-[1.75rem] leading-[1.1] tracking-[-0.006em] text-[#F5F7FA] break-words">
              {title}
            </h1>
          </div>
        </div>

        <p className="mt-4 text-sm leading-6 text-[#A7B0BC]">
          Private wholesale lookbook prepared for{" "}
          <strong className="font-medium text-[#F5F7FA]">{customerLabel}</strong>
          {String(customerLabel || "").trim().endsWith(".") ? "" : "."} Enter your access password
          to view styles and factory pricing.
        </p>

        <label className="mt-6 block text-xs font-medium text-[#A7B0BC]">
          Access Password / <span lang="zh-CN">访问密码</span>
          <input
            type="password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter access password"
            className="mt-2 h-11 w-full rounded-lg border border-white/25 bg-[#0B0D10] px-3.5 text-sm text-[#F5F7FA] placeholder:text-[#7A8391] outline-none transition-colors duration-200 focus:border-[#E8D6B0]"
          />
        </label>

        {error ? (
          <p
            className="mt-3 rounded-lg border border-rose-400/35 bg-rose-950/50 px-3 py-2 text-xs font-medium text-rose-200"
            role="alert"
          >
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting || !password.trim()}
          className="showroom-press showroom-lift mt-6 flex h-11 w-full items-center justify-center rounded-lg bg-[#E8D6B0] text-sm font-semibold text-[#0B0D10] hover:bg-[#F2E5C9] disabled:opacity-45"
        >
          {submitting ? "Verifying..." : "Enter Private Showroom"}
        </button>
      </form>
    </main>
  );
}
