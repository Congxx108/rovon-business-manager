"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Lock,
  MessageCircle,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";

const WATERMARK_TILES = Array.from({ length: 12 }, (_, i) => i);
const CART_CHANGE_EVENT = "rovon-share-cart-change";

function cartStorageKey(shortCode, token) {
  const scope = String(shortCode || token || "default").trim().toUpperCase();
  return `rovon_share_cart_v1:${scope}`;
}

function readStoredCartRaw(key) {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function writeStoredCart(key, nextCart) {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(nextCart);
    if (!entries.length) {
      window.localStorage.removeItem(key);
    } else {
      const compact = {};
      for (const [itemKey, item] of entries) {
        if (Number(item?.qty) > 0) compact[itemKey] = { qty: Math.min(999999, Math.round(item.qty)) };
      }
      if (!Object.keys(compact).length) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, JSON.stringify(compact));
    }
    window.dispatchEvent(new Event(CART_CHANGE_EVENT));
  } catch {}
}

function parseFormattedPrice(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  const cleaned = String(raw).replace(/,/g, "").trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function inferFractionDigits(priceStrings) {
  for (const raw of priceStrings) {
    if (typeof raw === "string" && raw.includes(".")) {
      const decimals = raw.split(".")[1]?.length ?? 2;
      return Math.min(4, Math.max(0, decimals));
    }
  }
  return 0;
}

function formatTotalAmount(value, fractionDigits) {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

function imgSrc(token, productId, index = 0, size = "thumb") {
  return `/api/share/${encodeURIComponent(token)}/image?pid=${encodeURIComponent(productId)}&i=${index}&size=${size}`;
}

function CatalogCardPhotos({ product, token, selected, onOpen }) {
  const [index, setIndex] = useState(0);
  const touchStart = useRef(null);
  const suppressClick = useRef(false);
  const count = Math.min(product.imageCount, 5);
  const canSwipe = count > 1;

  function step(delta) {
    setIndex(current => (current + delta + count) % count);
  }

  return (
    <div className="relative bg-[#F4F2EE]">
      <button
        type="button"
        aria-label={`Open ${product.label} details`}
        className="relative block aspect-square w-full touch-pan-y overflow-hidden bg-white p-2 text-left sm:p-3"
        onPointerDown={event => {
          suppressClick.current = false;
          if (canSwipe && event.isPrimary && event.pointerType !== "mouse") {
            touchStart.current = { x: event.clientX, y: event.clientY };
          }
        }}
        onPointerCancel={() => { touchStart.current = null; }}
        onPointerUp={event => {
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
        onKeyDown={event => {
          if (!canSwipe || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
          event.preventDefault();
          step(event.key === "ArrowLeft" ? -1 : 1);
        }}
        onClick={event => {
          const dragged = event.detail !== 0 && suppressClick.current;
          suppressClick.current = false;
          if (!dragged) onOpen(product, index);
        }}
      >
        <img src={imgSrc(token, product.id, index)} alt={product.label}
          loading="lazy" decoding="async" draggable={false}
          className="h-full w-full object-contain select-none" />
        {selected > 0 && (
          <span className="absolute top-2 right-2 rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white tabular-nums">
            {selected} pcs
          </span>
        )}
      </button>
      {canSwipe && (
        <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1">
          <button type="button" aria-label={`Previous photo for ${product.label}`} onClick={() => step(-1)}
            className="grid size-8 place-items-center rounded-full bg-white/95 text-[#231D1A] shadow-sm ring-1 ring-black/15">
            <ChevronLeft className="size-4" />
          </button>
          <span aria-live="polite" className="rounded-full bg-[#231D1A]/85 px-2 py-0.5 text-[10px] font-semibold text-white tabular-nums">
            {index + 1} / {count}
          </span>
          <button type="button" aria-label={`Next photo for ${product.label}`} onClick={() => step(1)}
            className="grid size-8 place-items-center rounded-full bg-white/95 text-[#231D1A] shadow-sm ring-1 ring-black/15">
            <ChevronRight className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}

function variantKey(product, variant) {
  return `${product.id}:${variant.index}`;
}

function buildCartItem(product, variant, qty) {
  return {
    key: variantKey(product, variant),
    productId: product.id,
    label: product.label,
    orderCode: variant.orderCode,
    variantLabel: variant.label,
    primaryPrice: variant.primaryPrice,
    secondaryPrice: variant.secondaryPrice,
    qty: Math.min(999999, Math.max(1, Math.round(qty))),
  };
}

function reconcileStoredCart(parsed, products) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const lookup = new Map();
  for (const product of products) {
    for (const variant of product.variants || []) {
      lookup.set(variantKey(product, variant), { product, variant });
    }
  }
  const restored = {};
  for (const [key, entry] of Object.entries(parsed)) {
    const match = lookup.get(key);
    if (!match) continue;
    const rawQty = typeof entry === "number" ? entry : Number(entry?.qty);
    if (!Number.isFinite(rawQty) || rawQty <= 0) continue;
    restored[key] = buildCartItem(match.product, match.variant, rawQty);
  }
  return restored;
}

function materialAccent(materialKey) {
  switch (materialKey) {
    case "pu":
      return "#5E4639";
    case "coated_oxford":
      return "#515A50";
    case "oxford":
      return "#625D52";
    case "nylon":
      return "#4E6068";
    default:
      return "#3E342F";
  }
}

function WatermarkOverlay({ text }) {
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
            className="flex items-center justify-center px-8 whitespace-nowrap text-[11px] font-medium tracking-[0.22em] text-stone-900/[0.045] sm:text-xs"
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
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF9F6] px-4 py-12 text-[#231D1A]">
      <div className="w-full max-w-md rounded-2xl border border-[#E6DFD6] bg-white p-8 text-center shadow-[0_12px_36px_rgba(35,29,26,0.06)]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#EAE4DC] bg-[#FAF8F5] text-[#5E4639]">
          <Lock className="h-5 w-5" />
        </div>
        <p className="mt-4 text-[11px] font-semibold tracking-[0.24em] text-[#8A7F76]">
          ROVON FACTORY SHOWROOM
        </p>
        <h1 className="mt-2 text-xl font-semibold tracking-tight text-[#231D1A]">{title}</h1>
        <p className="mt-3 text-sm leading-6 text-[#5E544D]">{en}</p>
        <p lang="zh-CN" className="mt-1.5 text-xs leading-5 text-[#8A7F76]">{zh}</p>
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
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF9F6] px-4 py-12 text-[#231D1A]">
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-2xl border border-[#E6DFD6] bg-white p-7 shadow-[0_14px_40px_rgba(35,29,26,0.07)] sm:p-8"
      >
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0F274A] text-white shadow-xs">
            <Lock className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-[0.2em] text-[#8A7F76]">
              ROVON SHOWROOM · #{shortCode}
            </p>
            <h1 className="truncate text-base font-semibold text-[#231D1A]">{title}</h1>
          </div>
        </div>
        <p className="mt-4 text-sm leading-6 text-[#5E544D]">
          Private wholesale lookbook prepared for{" "}
          <strong className="font-semibold text-[#231D1A]">{customerLabel}</strong>. Enter your
          access password to view styles and factory pricing.
        </p>
        <label className="mt-5 block text-xs font-medium text-[#5E544D]">
          Access Password / <span lang="zh-CN">访问密码</span>
          <input
            type="password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter access password"
            className="mt-1.5 h-11 w-full rounded-xl border border-[#D8CFC4] bg-[#FAF9F6] px-3.5 text-sm text-[#231D1A] outline-none transition focus:border-[#0F274A] focus:bg-white focus:ring-4 focus:ring-[#0F274A]/10"
          />
        </label>
        {error ? (
          <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700" role="alert">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={submitting || !password.trim()}
          className="mt-5 flex h-11 w-full items-center justify-center rounded-xl bg-[#0F274A] text-sm font-semibold text-white shadow-xs transition hover:bg-[#16365F] disabled:opacity-50"
        >
          {submitting ? "Verifying..." : "Enter Private Showroom"}
        </button>
      </form>
    </main>
  );
}

export default function ShareCatalogClient({ data }) {
  const { share, brand, currency, categories, materials, products } = data;
  const storageKey = useMemo(
    () => cartStorageKey(share.shortCode, share.token),
    [share.shortCode, share.token]
  );

  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState("all");
  const [activeMaterial, setActiveMaterial] = useState("all");
  const [detail, setDetail] = useState(null);
  const [detailImgIndex, setDetailImgIndex] = useState(0);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [cartOpen, setCartOpen] = useState(false);
  const [copyResult, setCopyResult] = useState(null);

  const touchRef = useRef({ active: false, startX: 0, startY: 0, horizontal: null });

  const subscribeCart = useCallback(
    (onStoreChange) => {
      if (typeof window === "undefined") return () => {};
      const onStorage = (event) => {
        if (!event.key || event.key === storageKey) onStoreChange();
      };
      window.addEventListener("storage", onStorage);
      window.addEventListener(CART_CHANGE_EVENT, onStoreChange);
      return () => {
        window.removeEventListener("storage", onStorage);
        window.removeEventListener(CART_CHANGE_EVENT, onStoreChange);
      };
    },
    [storageKey]
  );

  const rawCartJson = useSyncExternalStore(
    subscribeCart,
    () => readStoredCartRaw(storageKey),
    () => ""
  );

  const cart = useMemo(() => {
    if (!rawCartJson) return {};
    try {
      return reconcileStoredCart(JSON.parse(rawCartJson), products);
    } catch {
      return {};
    }
  }, [rawCartJson, products]);

  const setCart = useCallback(
    (updater) => {
      const current = (() => {
        const raw = readStoredCartRaw(storageKey);
        if (!raw) return {};
        try {
          return reconcileStoredCart(JSON.parse(raw), products);
        } catch {
          return {};
        }
      })();
      const next = typeof updater === "function" ? updater(current) : updater;
      writeStoredCart(storageKey, next || {});
    },
    [storageKey, products]
  );

  // Lock body scroll when modal is open.
  useEffect(() => {
    if (!detail && !cartOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [detail, cartOpen]);

  const stepDetailImage = useCallback(
    (delta) => {
      if (!detail || detail.imageCount <= 1) return;
      setDetailImgIndex((prev) => (prev + delta + detail.imageCount) % detail.imageCount);
    },
    [detail]
  );

  // Keyboard navigation inside detail modal & cart drawer.
  useEffect(() => {
    if (!detail && !cartOpen) return;
    function onKeyDown(event) {
      if (event.key === "Escape") {
        if (detail) setDetail(null);
        else if (cartOpen) setCartOpen(false);
        return;
      }
      if (detail && detail.imageCount > 1) {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          stepDetailImage(-1);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          stepDetailImage(1);
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detail, cartOpen, stepDetailImage]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (activeCategory !== "all" && p.category !== activeCategory) return false;
      if (activeMaterial !== "all" && p.material !== activeMaterial) return false;
      if (!q) return true;
      return (
        p.label.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.variants.some((v) => v.orderCode.toLowerCase().includes(q))
      );
    });
  }, [products, search, activeCategory, activeMaterial]);

  const hasActiveFilters =
    activeCategory !== "all" || activeMaterial !== "all" || search.trim().length > 0;

  const cartEntries = useMemo(() => Object.values(cart), [cart]);
  const totalPcs = useMemo(
    () => cartEntries.reduce((sum, item) => sum + Number(item.qty || 0), 0),
    [cartEntries]
  );

  const primaryFractionDigits = useMemo(
    () =>
      inferFractionDigits(
        products.flatMap((p) => (p.variants || []).map((v) => v.primaryPrice))
      ),
    [products]
  );

  const secondaryFractionDigits = useMemo(
    () =>
      inferFractionDigits(
        products.flatMap((p) => (p.variants || []).map((v) => v.secondaryPrice))
      ),
    [products]
  );

  const cartTotals = useMemo(() => {
    let primarySum = 0;
    let secondarySum = 0;
    let hasPrimary = false;
    let hasSecondary = false;
    let unpricedCount = 0;

    for (const item of cartEntries) {
      const qty = Number(item.qty || 0);
      if (qty <= 0) continue;
      const pVal = parseFormattedPrice(item.primaryPrice);
      if (pVal !== null) {
        primarySum += pVal * qty;
        hasPrimary = true;
      } else {
        unpricedCount += 1;
      }
      if (currency.secondary) {
        const sVal = parseFormattedPrice(item.secondaryPrice);
        if (sVal !== null) {
          secondarySum += sVal * qty;
          hasSecondary = true;
        }
      }
    }

    return {
      hasPrimary,
      hasSecondary,
      unpricedCount,
      primaryFormatted: hasPrimary
        ? formatTotalAmount(primarySum, primaryFractionDigits)
        : "",
      secondaryFormatted: hasSecondary
        ? formatTotalAmount(secondarySum, secondaryFractionDigits)
        : "",
    };
  }, [cartEntries, currency.secondary, primaryFractionDigits, secondaryFractionDigits]);

  const defaultSelectQty = Number(brand.moq) > 0 ? Number(brand.moq) : 20;

  function postEvent(payload) {
    fetch(`/api/share/${encodeURIComponent(share.token)}/event`, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => {});
  }

  function openDetail(product, imageIndex = 0) {
    setDetail(product);
    setDetailImgIndex(imageIndex);
    setSwipeOffset(0);
    postEvent({ eventType: "product_click", productId: product.id, productSku: product.label });
  }

  function setCartQty(product, variant, deltaOrValue, absolute = false) {
    const key = variantKey(product, variant);
    setCart((prev) => {
      const existing = prev[key];
      const nextQty = absolute ? Number(deltaOrValue) : Number(existing?.qty || 0) + deltaOrValue;
      if (!Number.isFinite(nextQty) || nextQty <= 0) {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return {
        ...prev,
        [key]: buildCartItem(product, variant, nextQty),
      };
    });
  }

  function clearCart() {
    setCart({});
    setCartOpen(false);
  }

  function handleDetailTouchStart(event) {
    if (!detail || detail.imageCount <= 1) return;
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    touchRef.current = {
      active: true,
      startX: touch.clientX,
      startY: touch.clientY,
      horizontal: null,
    };
    setSwipeOffset(0);
  }

  function handleDetailTouchMove(event) {
    const state = touchRef.current;
    if (!state.active || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;

    if (state.horizontal === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      state.horizontal = Math.abs(dx) > Math.abs(dy);
    }

    if (state.horizontal) {
      const damped = Math.max(-96, Math.min(96, dx * 0.48));
      setSwipeOffset(damped);
    }
  }

  function handleDetailTouchEnd(event) {
    const state = touchRef.current;
    if (!state.active) return;
    const changed = event.changedTouches?.[0];
    const dx = changed ? changed.clientX - state.startX : 0;
    const wasHorizontal = state.horizontal === true;
    touchRef.current = { active: false, startX: 0, startY: 0, horizontal: null };
    setSwipeOffset(0);

    if (wasHorizontal && Math.abs(dx) >= 42) {
      stepDetailImage(dx < 0 ? 1 : -1);
    }
  }

  function buildInquiryText() {
    const lines = [
      `Hi Cason, I am interested in these styles from ${share.title} (#${share.shortCode}):`,
      "",
      ...cartEntries.map((item, idx) => {
        const price = item.primaryPrice
          ? ` (${currency.primary.code} ${item.primaryPrice}${
              currency.secondary && item.secondaryPrice
                ? ` / ${currency.secondary.code} ${item.secondaryPrice}`
                : ""
            })`
          : "";
        return `${idx + 1}. ${item.orderCode}${
          item.variantLabel && item.variantLabel !== "Standard" ? ` [${item.variantLabel}]` : ""
        } x ${item.qty} pcs${price}`;
      }),
      "",
      `Total styles: ${cartEntries.length} | Total qty: ${totalPcs} pcs`,
    ];

    if (cartTotals.hasPrimary) {
      const secondaryPart =
        currency.secondary && cartTotals.hasSecondary
          ? ` / ${currency.secondary.code} ${cartTotals.secondaryFormatted}`
          : "";
      const unpricedPart =
        cartTotals.unpricedCount > 0 ? ` (+ ${cartTotals.unpricedCount} unpriced)` : "";
      lines.push(
        `Est. Goods Value: ${currency.primary.code} ${cartTotals.primaryFormatted}${secondaryPart}${unpricedPart} (Shipping excluded)`
      );
    }

    return lines.join("\n");
  }

  async function copyInquiry() {
    try {
      await navigator.clipboard.writeText(inquiryText);
      setCopyResult({ text: inquiryText, copied: true });
    } catch {
      setCopyResult({ text: inquiryText, copied: false });
      setCartOpen(true);
    }
  }

  function trackWhatsAppClick() {
    postEvent({
      eventType: "whatsapp_inquiry",
      items: cartEntries.slice(0, 20).map((item) => `${item.orderCode}x${item.qty}`),
    });
  }

  const inquiryText = cartEntries.length ? buildInquiryText() : "";
  const copied = Boolean(copyResult?.copied && copyResult.text === inquiryText);
  const copyManually = Boolean(copyResult && !copyResult.copied && copyResult.text === inquiryText);
  const whatsapp = brand.whatsappDigits ? `https://wa.me/${brand.whatsappDigits}` : "";
  const inquiryHref = whatsapp && inquiryText ? `${whatsapp}?text=${encodeURIComponent(inquiryText)}` : "";
  const showroomAsset = slot => `/api/share/${encodeURIComponent(share.token)}/brand/${slot}`;

  return (
    <div
      className="min-h-dvh bg-[#FAF9F6] pb-32 text-[#231D1A]"
      onContextMenu={(e) => {
        if (e.target instanceof HTMLImageElement) e.preventDefault();
      }}
    >
      {share.watermarkEnabled && <WatermarkOverlay text={share.watermarkText} />}

      <section className="border-b border-[#DDD6CC] bg-[#F0EEE8]">
        <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
            <div className="flex min-w-0 items-center gap-2.5">
              {brand.hasOwnerPhoto ? (
                <img src={showroomAsset("owner")} width="38" height="38" alt="Cason" className="size-9 rounded-full object-cover" />
              ) : (
                <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-[#0F274A] text-sm font-semibold text-white">R</span>
              )}
              <div>
                <p className="text-[10px] font-semibold tracking-[0.14em] text-[#5E544D] uppercase">ROVON Factory Showroom</p>
                <p className="text-xs text-[#5E544D]"><strong className="text-[#231D1A]">Cason</strong> · Factory Owner · Baigou, China</p>
              </div>
            </div>
            {whatsapp && (
              <a href={whatsapp} onClick={trackWhatsAppClick} aria-label="Chat with Cason" className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#C3CBC2] bg-white px-3 text-xs font-semibold text-[#164E38] hover:border-[#164E38]">
                <MessageCircle className="size-3.5" /> Chat<span className="hidden sm:inline">with Cason</span>
              </a>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
            <h1 className="max-w-3xl text-[clamp(1.35rem,5.5vw,2.5rem)] leading-[1.1] font-semibold tracking-tight text-[#231D1A] break-words">
              {share.title}
            </h1>
            {share.allowPdfDownload && (
              <a href={`/api/share/${encodeURIComponent(share.token)}/pdf`} className="inline-flex min-h-8 items-center gap-1.5 text-xs font-semibold text-[#0F274A] underline-offset-4 hover:underline">
                <Download className="size-3.5" /> PDF catalog
              </a>
            )}
          </div>
          {(!share.isPublication || brand.moq) && (
            <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[#5E544D]">
              {!share.isPublication && <span>Prepared for <strong>{share.customerLabel}</strong></span>}
              {share.expiresAt && <span>Valid until {String(share.expiresAt).slice(0, 10)}</span>}
              {brand.moq && <span>MOQ {brand.moq} pcs</span>}
            </p>
          )}
        </div>
      </section>

      {/* Slim Sticky Filter & Search Bar */}
      <header className="sticky top-0 z-20 border-b border-[#E7E0D7]/90 bg-white/95 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 py-2 sm:px-6">
          <div className="flex items-center gap-2.5">
            <label className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#8A7F76]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search styles or SKU"
                placeholder="Search SKU or style"
                className="h-9 w-full rounded-lg border border-[#E2D9CE] bg-[#FAF9F6] pr-8 pl-10 text-base text-[#231D1A] placeholder:text-[#756A61] outline-none focus:border-[#0F274A] focus:bg-white sm:text-sm"
              />
              {search ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch("")}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-[#8A7F76] hover:bg-[#F1ECE6] hover:text-[#231D1A]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </label>

            <div className="flex items-center justify-between gap-3 text-xs text-[#736961] sm:justify-end">
              <span className="tabular-nums">
                <strong className="font-semibold text-[#231D1A]">{filtered.length}</strong> {filtered.length === 1 ? "style" : "styles"}
              </span>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setActiveCategory("all");
                    setActiveMaterial("all");
                  }}
                  className="font-semibold text-[#0F274A] underline-offset-2 hover:underline"
                >
                  Reset
                </button>
              ) : null}
            </div>
          </div>

          {(categories.length > 1 || materials.length > 1) && (
            <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <SlidersHorizontal className="mr-0.5 hidden h-3.5 w-3.5 shrink-0 text-[#9A8F86] sm:block" />
              {categories.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveCategory("all")}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                      activeCategory === "all"
                        ? "bg-[#231D1A] text-white"
                        : "bg-[#F3EFEA] text-[#5E544D] hover:bg-[#E9E2DA]"
                    }`}
                  >
                    All Categories
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => setActiveCategory(cat.key)}
                      className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                        activeCategory === cat.key
                          ? "bg-[#231D1A] text-white"
                          : "bg-[#F3EFEA] text-[#5E544D] hover:bg-[#E9E2DA]"
                      }`}
                    >
                      {cat.en}
                    </button>
                  ))}
                </>
              )}
              {materials.length > 1 && (
                <>
                  {categories.length > 1 && (
                    <span className="mx-1 shrink-0 text-[#D8CFC4]" aria-hidden="true">
                      |
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveMaterial("all")}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                      activeMaterial === "all"
                        ? "bg-[#0F274A] text-white"
                        : "border border-[#E2D9CE] bg-white text-[#5E544D] hover:border-[#C9BEB2] hover:bg-[#FAF8F5]"
                    }`}
                  >
                    All Materials
                  </button>
                  {materials.map((mat) => (
                    <button
                      key={mat.key}
                      type="button"
                      onClick={() => setActiveMaterial(mat.key)}
                      className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                        activeMaterial === mat.key
                          ? "bg-[#0F274A] text-white"
                          : "border border-[#E2D9CE] bg-white text-[#5E544D] hover:border-[#C9BEB2] hover:bg-[#FAF8F5]"
                      }`}
                    >
                      {mat.en}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Catalog Grid */}
      <main className="mx-auto max-w-6xl px-3 py-5 sm:px-6 sm:py-8">
        {!filtered.length ? (
          <div className="rounded-2xl border border-[#E7E0D7] bg-white px-6 py-16 text-center">
            <p className="text-sm font-medium text-[#3E342F]">
              No styles match your current filter.
            </p>
            <p className="mt-1 text-xs text-[#8A7F76]">
              Try clearing the search keyword or switching category/material.
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setActiveCategory("all");
                  setActiveMaterial("all");
                }}
                className="mt-4 inline-flex h-9 items-center rounded-xl border border-[#D8CFC4] bg-white px-4 text-xs font-semibold text-[#231D1A] transition hover:bg-[#FAF8F5]"
              >
                Show All Styles
              </button>
            ) : null}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4">
            {filtered.map((product) => {
              const firstVariant = product.variants[0];
              const totalSelectedForProduct = product.variants.reduce(
                (sum, v) => sum + Number(cart[variantKey(product, v)]?.qty || 0),
                0
              );
              const accent = materialAccent(product.material);

              return (
                <article
                  key={product.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-[#EAE4DC] bg-white transition duration-200 hover:border-[#D4C9BC] hover:shadow-[0_10px_28px_rgba(35,29,26,0.06)]"
                >
                  <CatalogCardPhotos product={product} token={share.token} selected={totalSelectedForProduct} onOpen={openDetail} />

                  <div className="flex flex-1 flex-col border-t border-[#F1ECE6] px-3 py-3 sm:px-4 sm:py-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openDetail(product)}
                        className="min-w-0 text-left text-[14px] font-semibold tracking-tight text-[#231D1A] transition hover:text-[#0F274A] sm:text-[15px]"
                      >
                        {product.label}
                      </button>
                      <span
                        className="shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-medium tracking-wide"
                        style={{
                          color: accent,
                          borderColor: "#E8E1D8",
                          backgroundColor: "#FAF8F5",
                        }}
                      >
                        {product.materialEn}
                      </span>
                    </div>

                    {product.featureText ? (
                      <p className="mt-1 line-clamp-1 text-[11px] leading-4 text-[#736961]">
                        {product.featureText}
                      </p>
                    ) : null}

                    {product.colors.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {product.colors.slice(0, 7).map((c) => (
                          <span
                            key={c.key}
                            title={c.en}
                            className="h-3 w-3 rounded-full border border-black/15"
                            style={{ backgroundColor: c.hex }}
                          />
                        ))}
                        {product.colors.length > 7 && (
                          <span className="text-[10px] text-[#8A7F76]">
                            +{product.colors.length - 7}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="mt-auto pt-2.5">
                      <div className="divide-y divide-[#F2EDE7] border-t border-[#F2EDE7]">
                        {product.variants.map((v) => {
                          const inCart = Number(cart[variantKey(product, v)]?.qty || 0);
                          return (
                            <div key={v.index} className="pt-2.5 first:pt-2.5 pb-1 last:pb-0">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 text-[11px] leading-4 text-[#736961]">
                                  {product.variants.length > 1 ? (
                                    <div className="font-medium text-[#3E342F]">{v.label}</div>
                                  ) : null}
                                  {v.l && v.h && v.w ? (
                                    <div className="tabular-nums">
                                      {v.l}×{v.h}×{v.w} cm
                                    </div>
                                  ) : null}
                                  <div className="text-[10px] text-[#9A8F86] tabular-nums">
                                    #{v.orderCode}
                                  </div>
                                </div>
                                <div className="shrink-0 text-right tabular-nums">
                                  <div className="text-[13px] font-bold text-[#231D1A] sm:text-sm">
                                    {v.primaryPrice
                                      ? `${currency.primary.code} ${v.primaryPrice}`
                                      : "Ask price"}
                                  </div>
                                  {currency.secondary && v.secondaryPrice ? (
                                    <div className="text-[11px] text-[#736961]">
                                      {currency.secondary.code} {v.secondaryPrice}
                                    </div>
                                  ) : null}
                                </div>
                              </div>

                              <div className="mt-2 flex items-center justify-end">
                                {inCart > 0 ? (
                                  <div className="inline-flex items-center gap-0.5 rounded-lg border border-[#D8CFC4] bg-[#FAF9F6] p-0.5">
                                    <button
                                      type="button"
                                      aria-label="Decrease quantity"
                                      onClick={() => setCartQty(product, v, -10)}
                                      className="rounded-md p-1 text-[#5E544D] transition hover:bg-white hover:text-[#231D1A]"
                                    >
                                      <Minus className="h-3 w-3" />
                                    </button>
                                    <span className="min-w-[34px] text-center text-[11px] font-semibold text-[#231D1A] tabular-nums">
                                      {inCart}
                                    </span>
                                    <button
                                      type="button"
                                      aria-label="Increase quantity"
                                      onClick={() => setCartQty(product, v, 10)}
                                      className="rounded-md p-1 text-[#5E544D] transition hover:bg-white hover:text-[#231D1A]"
                                    >
                                      <Plus className="h-3 w-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setCartQty(product, v, defaultSelectQty, true)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#DDD4C9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#3E342F] transition hover:border-[#0F274A] hover:bg-[#0F274A] hover:text-white"
                                  >
                                    <Plus className="h-3 w-3" />
                                    <span>Select</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {!firstVariant && (
                        <span className="mt-2 block text-xs text-[#8A7F76]">Price on request</span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
      <footer className="mx-auto max-w-6xl px-4 pb-7 sm:px-6">
        <details className="rounded-xl border border-[#E7E0D7] bg-white px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold text-[#231D1A]">About our factory</summary>
          <div className="mt-3 space-y-3">
            <p className="max-w-lg text-sm leading-relaxed text-[#5E544D]">ROVON is a bag factory in Baigou, China. For wholesale, samples or OEM/ODM projects, you can talk directly with Cason, the factory owner.</p>
            {brand.hasFactoryPhoto && <img src={showroomAsset("factory")} loading="lazy" alt="Inside the ROVON bag factory" className="max-h-80 w-full rounded-lg object-cover sm:w-auto" />}
          </div>
        </details>
        <p className="mt-3 text-xs text-[#6A5F57]">Wholesale prices · Shipping excluded</p>
      </footer>

      {/* Floating Bottom Inquiry Bar */}
      {cartEntries.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 px-3 sm:bottom-5 sm:px-6">
          <div className="pointer-events-auto mx-auto flex max-w-4xl items-center justify-between gap-2.5 rounded-2xl border border-white/12 bg-[#141A26]/95 px-3.5 py-2.5 text-white shadow-[0_14px_40px_rgba(15,23,42,0.32)] backdrop-blur-md sm:gap-4 sm:px-5 sm:py-3">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
            >
              <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/12 text-white ring-1 ring-white/15">
                <ShoppingBag className="h-4.5 w-4.5" />
                <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-slate-950 tabular-nums">
                  {cartEntries.length}
                </span>
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-xs font-medium text-slate-300 tabular-nums sm:text-[13px]">
                    {cartEntries.length} {cartEntries.length === 1 ? "style" : "styles"} · {totalPcs.toLocaleString("en-US")} pcs
                  </span>
                  <span className="text-[11px] font-medium text-blue-300 underline-offset-2 hover:underline">
                    Review list
                  </span>
                </div>
                <div className="mt-0.5 text-sm font-semibold tracking-tight break-words text-white tabular-nums sm:text-[15px]">
                  {cartTotals.hasPrimary ? (
                    <>
                      Est. {currency.primary.code} {cartTotals.primaryFormatted}
                    </>
                  ) : (
                    <span className="text-xs font-normal text-slate-300">
                      Price on request · Tap to review
                    </span>
                  )}
                </div>
              </div>
            </button>

            <div className="flex shrink-0 flex-col items-end gap-1">
              {inquiryHref ? (
                <a href={inquiryHref} onClick={trackWhatsAppClick}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white transition hover:bg-emerald-600 sm:px-4 sm:text-sm">
                  <MessageCircle className="size-4" /> Send via WhatsApp
                </a>
              ) : (
                <button type="button" onClick={copyInquiry}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-[#0F274A] transition hover:bg-slate-100">
                  {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                  <span aria-live="polite">{copied ? "List copied" : "Copy inquiry list"}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Product Detail Modal with Mobile Touch Swipe */}
      {detail && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#14110F]/65 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setDetail(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={detail.label}
            className="relative max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-4 shadow-2xl sm:rounded-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold tracking-[0.16em] text-[#8A7F76] uppercase">
                  {detail.categoryEn} · {detail.materialEn}
                </p>
                <h2 className="mt-0.5 text-lg font-bold tracking-tight text-[#231D1A] sm:text-xl">
                  {detail.label}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setDetail(null)}
                className="rounded-xl border border-[#E6DFD6] p-2 text-[#5E544D] transition hover:bg-[#FAF8F5] hover:text-[#231D1A]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Swipeable Image Stage */}
            <div
              className="relative mt-3.5 touch-pan-y overflow-hidden rounded-2xl border border-[#EFE9E2] bg-white select-none"
              onTouchStart={handleDetailTouchStart}
              onTouchMove={handleDetailTouchMove}
              onTouchEnd={handleDetailTouchEnd}
              onTouchCancel={handleDetailTouchEnd}
            >
              <div
                className="flex min-h-[260px] items-center justify-center p-3 transition-transform duration-150 ease-out sm:min-h-[320px]"
                style={
                  swipeOffset !== 0
                    ? { transform: `translateX(${swipeOffset}px)`, transition: "none" }
                    : undefined
                }
              >
                <img
                  src={imgSrc(share.token, detail.id, detailImgIndex, "full")}
                  alt={`${detail.label} (${detailImgIndex + 1}/${detail.imageCount})`}
                  draggable={false}
                  className="mx-auto max-h-[46dvh] w-full object-contain select-none"
                />
              </div>

              {share.watermarkEnabled && share.watermarkText && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center -rotate-24 text-xs font-medium tracking-[0.2em] text-stone-900/[0.065] select-none sm:text-sm"
                >
                  {share.watermarkText}
                </div>
              )}

              {detail.imageCount > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous photo"
                    onClick={() => stepDetailImage(-1)}
                    className="absolute top-1/2 left-2.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[#E6DFD6] bg-white/90 text-[#231D1A] shadow-xs backdrop-blur-xs transition hover:bg-white"
                  >
                    <ChevronLeft className="h-4.5 w-4.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next photo"
                    onClick={() => stepDetailImage(1)}
                    className="absolute top-1/2 right-2.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[#E6DFD6] bg-white/90 text-[#231D1A] shadow-xs backdrop-blur-xs transition hover:bg-white"
                  >
                    <ChevronRight className="h-4.5 w-4.5" />
                  </button>
                  <span className="absolute right-3 bottom-3 rounded-full bg-[#231D1A]/75 px-2.5 py-0.5 text-[11px] font-medium text-white tabular-nums">
                    {detailImgIndex + 1} / {detail.imageCount}
                  </span>
                </>
              )}
            </div>

            {detail.imageCount > 1 && (
              <div className="mt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {Array.from({ length: detail.imageCount }, (_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        aria-label={`View photo ${idx + 1}`}
                        onClick={() => setDetailImgIndex(idx)}
                        className={`h-1.5 rounded-full transition-all ${
                          detailImgIndex === idx ? "w-5 bg-[#0F274A]" : "w-1.5 bg-[#D8CFC4]"
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] text-[#8A7F76] sm:hidden">
                    Swipe left / right for photos
                  </span>
                </div>
                <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                  {Array.from({ length: detail.imageCount }, (_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setDetailImgIndex(idx)}
                      className={`h-14 w-14 shrink-0 overflow-hidden rounded-xl border bg-white p-1 transition ${
                        detailImgIndex === idx
                          ? "border-[#0F274A] ring-2 ring-[#0F274A]/15"
                          : "border-[#E6DFD6] opacity-75 hover:opacity-100"
                      }`}
                    >
                      <img
                        src={imgSrc(share.token, detail.id, idx, "thumb")}
                        alt={`${detail.label} #${idx + 1}`}
                        draggable={false}
                        className="h-full w-full object-contain"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {detail.feature && (
              <p className="mt-3.5 rounded-xl border border-[#EFE9E2] bg-[#FAF8F5] px-3.5 py-2.5 text-sm leading-6 text-[#4A403A]">
                {detail.featureText}
              </p>
            )}

            {detail.colors.length > 0 && (
              <div className="mt-3.5">
                <p className="text-[11px] font-semibold tracking-[0.14em] text-[#8A7F76] uppercase">
                  Available Colors
                </p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {detail.colors.map((c) => (
                    <span
                      key={c.key}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#E6DFD6] bg-white px-2.5 py-1 text-xs text-[#3E342F]"
                    >
                      <span
                        className="h-3 w-3 rounded-full border border-black/15"
                        style={{ backgroundColor: c.hex }}
                      />
                      {c.en}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4 space-y-2.5">
              {detail.variants.map((v) => {
                const qty = Number(cart[variantKey(detail, v)]?.qty || 0);
                return (
                  <div
                    key={v.index}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EAE4DC] bg-[#FAF8F5]/80 p-3.5"
                  >
                    <div>
                      <div className="text-sm font-semibold text-[#231D1A] tabular-nums">
                        #{v.orderCode}
                        {detail.variants.length > 1 ? ` · ${v.label}` : ""}
                      </div>
                      <div className="mt-0.5 text-sm font-bold text-[#0F274A] tabular-nums">
                        {v.primaryPrice
                          ? `${currency.primary.code} ${v.primaryPrice} / pc`
                          : "Ask price"}
                        {currency.secondary && v.secondaryPrice ? (
                          <span className="ml-2 text-xs font-medium text-[#736961]">
                            ({currency.secondary.code} {v.secondaryPrice})
                          </span>
                        ) : null}
                      </div>
                      {v.l && v.h && v.w ? (
                        <div className="mt-0.5 text-xs text-[#736961] tabular-nums">
                          Size: L {v.l} × H {v.h} × W {v.w} cm
                        </div>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {qty > 0 ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setCartQty(detail, v, -10)}
                            className="h-9 rounded-lg border border-[#D8CFC4] bg-white px-2.5 text-xs font-semibold text-[#3E342F] transition hover:bg-[#FAF8F5]"
                          >
                            -10
                          </button>
                          <input
                            type="number"
                            min={0}
                            step={10}
                            aria-label="Quantity"
                            value={qty}
                            onChange={(e) => setCartQty(detail, v, Number(e.target.value), true)}
                            className="h-9 w-20 rounded-lg border border-[#D8CFC4] bg-white px-2 text-center text-sm font-semibold text-[#231D1A] tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => setCartQty(detail, v, 10)}
                            className="h-9 rounded-lg bg-[#0F274A] px-2.5 text-xs font-semibold text-white transition hover:bg-[#16365F]"
                          >
                            +10
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setCartQty(detail, v, defaultSelectQty, true)}
                          className="h-9 rounded-lg bg-[#0F274A] px-3.5 text-xs font-semibold text-white transition hover:bg-[#16365F]"
                        >
                          + Add ({defaultSelectQty} pcs)
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Selection Cart / Inquiry List Drawer */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#14110F]/65 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setCartOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Inquiry List"
            className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#EFE9E2] px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-[#231D1A]">
                  Inquiry List ({cartEntries.length} styles · {totalPcs.toLocaleString("en-US")} pcs)
                </h2>
                <p className="text-[11px] text-[#8A7F76]">
                  Saved automatically on this device for catalog #{share.shortCode}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={clearCart}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#8A7F76] transition hover:bg-rose-50 hover:text-rose-700"
                >
                  Clear
                </button>
                <button
                  type="button"
                  aria-label="Close inquiry list"
                  onClick={() => setCartOpen(false)}
                  className="rounded-xl border border-[#E6DFD6] p-1.5 text-[#5E544D] hover:bg-[#FAF8F5]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto px-5 py-4">
              {cartEntries.map((item) => {
                const pUnit = parseFormattedPrice(item.primaryPrice);
                const linePrimary =
                  pUnit !== null
                    ? formatTotalAmount(pUnit * item.qty, primaryFractionDigits)
                    : "";
                return (
                  <div
                    key={item.key}
                    className="flex items-center gap-3 rounded-xl border border-[#EAE4DC] bg-[#FAF9F6]/60 p-3"
                  >
                    <img
                      src={imgSrc(share.token, item.productId, 0, "thumb")}
                      alt={item.label}
                      draggable={false}
                      className="h-12 w-12 shrink-0 rounded-lg border border-[#EAE4DC] bg-white object-contain p-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-[#231D1A]">
                        #{item.orderCode}
                        {item.variantLabel && item.variantLabel !== "Standard"
                          ? ` · ${item.variantLabel}`
                          : ""}
                      </div>
                      <div className="text-xs text-[#736961] tabular-nums">
                        {item.primaryPrice ? `${currency.primary.code} ${item.primaryPrice}` : "Ask price"}
                        {currency.secondary && item.secondaryPrice
                          ? ` / ${currency.secondary.code} ${item.secondaryPrice}`
                          : ""}
                      </div>
                      {linePrimary ? (
                        <div className="mt-0.5 text-[11px] font-semibold text-[#0F274A] tabular-nums">
                          Subtotal: {currency.primary.code} {linePrimary}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        aria-label={`Quantity for ${item.orderCode}`}
                        value={item.qty}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setCart((prev) => {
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
                        className="h-8 w-20 rounded-lg border border-[#D8CFC4] bg-white px-2 text-center text-sm font-semibold text-[#231D1A] tabular-nums"
                      />
                      <button
                        type="button"
                        aria-label="Remove item"
                        onClick={() =>
                          setCart((prev) => {
                            const copy = { ...prev };
                            delete copy[item.key];
                            return copy;
                          })
                        }
                        className="rounded-lg p-1.5 text-[#8A7F76] transition hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-[#EFE9E2] bg-[#FAF8F5] px-5 py-4">
              {cartTotals.hasPrimary && (
                <div className="mb-3.5 rounded-xl border border-[#E6DFD6] bg-white px-3.5 py-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-[#736961]">
                      Est. Total Goods Value
                    </span>
                    <span className="text-base font-bold text-[#0F274A] tabular-nums">
                      {currency.primary.code} {cartTotals.primaryFormatted}
                    </span>
                  </div>
                  {currency.secondary && cartTotals.hasSecondary ? (
                    <div className="mt-0.5 flex items-baseline justify-between gap-2">
                      <span className="text-[11px] text-[#8A7F76]">Secondary Currency Ref.</span>
                      <span className="text-xs font-semibold text-[#5E544D] tabular-nums">
                        {currency.secondary.code} {cartTotals.secondaryFormatted}
                      </span>
                    </div>
                  ) : null}
                  <p className="mt-1.5 text-[11px] text-[#8A7F76]">
                    Factory wholesale estimate · Shipping excluded
                    {cartTotals.unpricedCount > 0
                      ? ` · Excludes ${cartTotals.unpricedCount} style(s) marked Ask price`
                      : ""}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={copyInquiry}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#D8CFC4] bg-white px-4 text-sm font-semibold text-[#3E342F] transition hover:bg-[#FAF8F5]"
                >
                  {copied ? (
                    <Check className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  <span aria-live="polite">{copied ? "List copied" : "Copy inquiry list"}</span>
                </button>
                {inquiryHref && (
                  <a href={inquiryHref} onClick={trackWhatsAppClick}
                    className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-600">
                    <MessageCircle className="size-4" /> Send via WhatsApp
                  </a>
                )}
              </div>
              {copyManually && (
                <label className="mt-2 block text-xs font-medium text-[#5E544D]" role="status">
                  Select and copy the list below.
                  <textarea readOnly value={inquiryText} onFocus={event => event.currentTarget.select()}
                    className="mt-1 min-h-24 w-full rounded-lg border border-[#D8CFC4] p-2 text-xs" />
                </label>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
