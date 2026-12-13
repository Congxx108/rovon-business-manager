"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowUpDown,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Globe,
  ImageDown,
  LayoutGrid,
  Lock,
  Minus,
  Package,
  Play,
  Plus,
  Rows2,
  Search,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
  Video,
  X,
} from "lucide-react";
import { FactoryProofModal } from "./FactoryProofModal";
import { exportShortlistPng } from "./shortlistImage";
import { WhatsAppColorIcon, WhatsAppIcon } from "./ShowroomIcons";
import {
  fmtTemplate,
  getShowroomDir,
  getShowroomStrings,
  SHOWROOM_LANGS,
} from "./showroomI18n";

const WATERMARK_TILES = Array.from({ length: 12 }, (_, i) => i);
const CART_CHANGE_EVENT = "rovon-share-cart-change";
const BRAND_SITE_URL = "https://rovonglobal.com";
const QUICK_QTYS = [20, 50, 100];

function cartStorageKey(shortCode, token) {
  const scope = String(shortCode || token || "default").trim().toUpperCase();
  return `rovon_share_cart_v1:${scope}`;
}

function metaStorageKey(shortCode, token) {
  const scope = String(shortCode || token || "default").trim().toUpperCase();
  return `rovon_share_meta_v1:${scope}`;
}

function readStorageRaw(key) {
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
        if (Number(item?.qty) > 0) {
          compact[itemKey] = {
            qty: Math.min(999999, Math.round(item.qty)),
            ...(Array.isArray(item.colors) && item.colors.length ? { colors: item.colors } : {}),
          };
        }
      }
      if (!Object.keys(compact).length) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, JSON.stringify(compact));
    }
    window.dispatchEvent(new Event(CART_CHANGE_EVENT));
  } catch {}
}

function writeStoredMeta(key, meta) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(meta));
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

function productMinPrimaryPrice(product) {
  let min = Infinity;
  for (const v of product.variants || []) {
    const val = parseFormattedPrice(v.primaryPrice);
    if (val !== null && val < min) min = val;
  }
  return Number.isFinite(min) ? min : null;
}

function buildPriceTiers(products, currencySymbolOrCode) {
  const prices = products
    .map(productMinPrimaryPrice)
    .filter((n) => n !== null)
    .sort((a, b) => a - b);
  if (prices.length < 4) return [];
  const min = prices[0];
  const max = prices[prices.length - 1];
  if (max <= min * 1.25) return [];

  const p33 = prices[Math.floor(prices.length / 3)];
  const p66 = prices[Math.floor((prices.length * 2) / 3)];
  const roundClean = (n) => (n >= 100 ? Math.round(n / 10) * 10 : n >= 20 ? Math.round(n / 5) * 5 : Math.ceil(n));
  const t1 = roundClean(p33);
  const t2 = roundClean(p66);
  if (!(t1 > min && t2 > t1 && t2 < max)) return [];

  const unit = currencySymbolOrCode || "";
  return [
    { key: "low", label: `≤ ${unit}${t1}`, min: null, max: t1 },
    { key: "mid", label: `${unit}${t1}–${unit}${t2}`, min: t1, max: t2 },
    { key: "high", label: `≥ ${unit}${t2}`, min: t2, max: null },
  ];
}

function imgSrc(token, productId, index = 0, size = "thumb") {
  return `/api/share/${encodeURIComponent(token)}/image?pid=${encodeURIComponent(productId)}&i=${index}&size=${size}`;
}

function BrandWordmark({ linked = true }) {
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

function CatalogCardPhotos({ product, token, selected, onOpen, bestSellerLabel, large = false }) {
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
          src={imgSrc(token, product.id, index, large ? "full" : "thumb")}
          alt={product.label}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="h-full w-full object-contain select-none motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)] motion-safe:group-hover:scale-[1.03]"
        />
        {product.isBestSeller && (
          <span className="showroom-mono absolute top-0 start-0 bg-[#0B0D10]/90 px-2 py-1 text-[9.5px] font-medium tracking-[0.08em] text-[#E8D6B0] uppercase">
            {bestSellerLabel}
          </span>
        )}
        {selected > 0 && (
          <span className="showroom-mono absolute top-0 end-0 bg-[#0B0D10] px-2 py-1 text-[10px] font-medium tracking-[0.04em] text-[#E8D6B0] tabular-nums">
            {selected}
          </span>
        )}
      </button>
      {canSwipe && (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between border-t border-white/10 bg-[#0B0D10]/76 px-1 py-0.5 backdrop-blur-xs">
          <button
            type="button"
            aria-label={`Previous photo for ${product.label}`}
            onClick={() => step(-1)}
            className="showroom-press grid size-7 place-items-center text-[#F5F7FA]/85 hover:text-[#E8D6B0]"
          >
            <ChevronLeft className="size-3.5 rtl:rotate-180" strokeWidth={1.75} />
          </button>
          <span
            aria-live="polite"
            className="showroom-mono text-[10px] font-medium tracking-[0.06em] text-[#F5F7FA] tabular-nums"
          >
            {index + 1} / {count}
          </span>
          <button
            type="button"
            aria-label={`Next photo for ${product.label}`}
            onClick={() => step(1)}
            className="showroom-press grid size-7 place-items-center text-[#F5F7FA]/85 hover:text-[#E8D6B0]"
          >
            <ChevronRight className="size-3.5 rtl:rotate-180" strokeWidth={1.75} />
          </button>
        </div>
      )}
    </div>
  );
}

function variantKey(product, variant) {
  return `${product.id}:${variant.index}`;
}

function buildCartItem(product, variant, qty, colors = []) {
  const validColorKeys = new Set((product.colors || []).map((c) => c.key));
  const cleanColors = Array.isArray(colors)
    ? colors.filter((k) => validColorKeys.has(k))
    : [];
  return {
    key: variantKey(product, variant),
    productId: product.id,
    label: product.label,
    orderCode: variant.orderCode,
    variantLabel: variant.label,
    primaryPrice: variant.primaryPrice,
    secondaryPrice: variant.secondaryPrice,
    l: variant.l || null,
    h: variant.h || null,
    w: variant.w || null,
    weightKg: variant.weightKg || null,
    availableColors: product.colors || [],
    colors: cleanColors,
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
    const colors = Array.isArray(entry?.colors) ? entry.colors : [];
    restored[key] = buildCartItem(match.product, match.variant, rawQty, colors);
  }
  return restored;
}

function formatColorNames(item, mixLabel = "Mix all colors") {
  if (!item.colors || !item.colors.length) return mixLabel;
  const byKey = new Map((item.availableColors || []).map((c) => [c.key, c.en]));
  const names = item.colors.map((k) => byKey.get(k) || k).filter(Boolean);
  return names.length ? names.join(", ") : mixLabel;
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
      <div className="relative w-full max-w-md border border-white/[0.1] bg-[#12151B] p-8 text-center sm:p-10">
        <div className="flex justify-center">
          <BrandWordmark />
        </div>
        <div className="mx-auto mt-7 flex size-11 items-center justify-center border border-[#E8D6B0]/35 bg-[#0B0D10] text-[#E8D6B0]">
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
        className="relative w-full max-w-md border border-white/[0.1] bg-[#12151B] p-7 sm:p-9"
      >
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-5">
          <BrandWordmark />
          <span className="showroom-mono text-[11px] tracking-[0.12em] text-[#B9A682] tabular-nums">
            #{shortCode}
          </span>
        </div>

        <div className="mt-6 flex items-start gap-3.5">
          <div className="mt-0.5 flex size-10 shrink-0 items-center justify-center border border-[#E8D6B0]/35 bg-[#0B0D10] text-[#E8D6B0]">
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
            className="mt-2 h-11 w-full border border-white/25 bg-[#0B0D10] px-3.5 text-sm text-[#F5F7FA] placeholder:text-[#7A8391] outline-none transition-colors duration-200 focus:border-[#E8D6B0]"
          />
        </label>

        {error ? (
          <p
            className="mt-3 border border-rose-400/35 bg-rose-950/50 px-3 py-2 text-xs font-medium text-rose-200"
            role="alert"
          >
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting || !password.trim()}
          className="showroom-press showroom-lift mt-6 flex h-11 w-full items-center justify-center bg-[#E8D6B0] text-sm font-semibold text-[#0B0D10] hover:bg-[#F2E5C9] disabled:opacity-45"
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
  const metaKey = useMemo(
    () => metaStorageKey(share.shortCode, share.token),
    [share.shortCode, share.token]
  );

  const [lang, setLang] = useState("en");
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState("all");
  const [activeMaterial, setActiveMaterial] = useState("all");
  const [activePriceTier, setActivePriceTier] = useState("all");
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [sortBy, setSortBy] = useState("featured");
  const [viewMode, setViewMode] = useState("grid");
  const [hasFiltered, setHasFiltered] = useState(false);

  const [detail, setDetail] = useState(null);
  const [detailImgIndex, setDetailImgIndex] = useState(0);
  const [detailColors, setDetailColors] = useState([]);
  const [swipeOffset, setSwipeOffset] = useState(0);

  const [cartOpen, setCartOpen] = useState(false);
  const [factoryModalOpen, setFactoryModalOpen] = useState(false);
  const [copyResult, setCopyResult] = useState(null);
  const [pngStatus, setPngStatus] = useState("idle"); // idle | exporting | done | error
  const [ownerPhotoFailed, setOwnerPhotoFailed] = useState(false);
  const [factoryPhotoFailed, setFactoryPhotoFailed] = useState(false);

  const touchRef = useRef({ active: false, startX: 0, startY: 0, horizontal: null });
  const ownerImgRef = useRef(null);
  const factoryImgRef = useRef(null);

  useEffect(() => {
    const ownerEl = ownerImgRef.current;
    if (ownerEl && ownerEl.complete && ownerEl.naturalWidth === 0) {
      setOwnerPhotoFailed(true);
    }
    const factoryEl = factoryImgRef.current;
    if (factoryEl && factoryEl.complete && factoryEl.naturalWidth === 0) {
      setFactoryPhotoFailed(true);
    }
  }, []);

  const t = useMemo(() => getShowroomStrings(lang), [lang]);
  const dir = useMemo(() => getShowroomDir(lang), [lang]);

  const subscribeStorage = useCallback(
    (onStoreChange) => {
      if (typeof window === "undefined") return () => {};
      const onStorage = (event) => {
        if (!event.key || event.key === storageKey || event.key === metaKey) onStoreChange();
      };
      window.addEventListener("storage", onStorage);
      window.addEventListener(CART_CHANGE_EVENT, onStoreChange);
      return () => {
        window.removeEventListener("storage", onStorage);
        window.removeEventListener(CART_CHANGE_EVENT, onStoreChange);
      };
    },
    [storageKey, metaKey]
  );

  const rawCartJson = useSyncExternalStore(
    subscribeStorage,
    () => readStorageRaw(storageKey),
    () => ""
  );

  const rawMetaJson = useSyncExternalStore(
    subscribeStorage,
    () => readStorageRaw(metaKey),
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

  const inquiryMeta = useMemo(() => {
    if (!rawMetaJson) return { orderMode: "ready_stock", destination: "" };
    try {
      const parsed = JSON.parse(rawMetaJson);
      return {
        orderMode: parsed?.orderMode === "oem" ? "oem" : "ready_stock",
        destination: typeof parsed?.destination === "string" ? parsed.destination : "",
      };
    } catch {
      return { orderMode: "ready_stock", destination: "" };
    }
  }, [rawMetaJson]);

  const setCart = useCallback(
    (updater) => {
      const current = (() => {
        const raw = readStorageRaw(storageKey);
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

  const updateMeta = useCallback(
    (patch) => {
      const next = { ...inquiryMeta, ...patch };
      writeStoredMeta(metaKey, next);
    },
    [inquiryMeta, metaKey]
  );

  // Lock body scroll when any modal/drawer is open.
  useEffect(() => {
    if (!detail && !cartOpen && !factoryModalOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [detail, cartOpen, factoryModalOpen]);

  const stepDetailImage = useCallback(
    (delta) => {
      if (!detail || detail.imageCount <= 1) return;
      setDetailImgIndex((prev) => (prev + delta + detail.imageCount) % detail.imageCount);
    },
    [detail]
  );

  // Keyboard navigation inside overlays.
  useEffect(() => {
    if (!detail && !cartOpen && !factoryModalOpen) return;
    function onKeyDown(event) {
      if (event.key === "Escape") {
        if (factoryModalOpen) setFactoryModalOpen(false);
        else if (detail) setDetail(null);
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
  }, [detail, cartOpen, factoryModalOpen, stepDetailImage]);

  const priceTiers = useMemo(
    () => buildPriceTiers(products, currency.primary.symbol || `${currency.primary.code} `),
    [products, currency.primary.symbol, currency.primary.code]
  );

  const cartEntries = useMemo(() => Object.values(cart), [cart]);

  const selectedProductIds = useMemo(
    () => new Set(cartEntries.map((item) => item.productId)),
    [cartEntries]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const activeTierObj = priceTiers.find((tier) => tier.key === activePriceTier) || null;

    const list = products.filter((p) => {
      if (selectedOnly && !selectedProductIds.has(p.id)) return false;
      if (activeCategory !== "all" && p.category !== activeCategory) return false;
      if (activeMaterial !== "all" && p.material !== activeMaterial) return false;
      if (activeTierObj) {
        const minP = productMinPrimaryPrice(p);
        if (minP === null) return false;
        if (activeTierObj.min !== null && minP < activeTierObj.min) return false;
        if (activeTierObj.max !== null && minP > activeTierObj.max) return false;
      }
      if (!q) return true;
      return (
        p.label.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.variants.some((v) => v.orderCode.toLowerCase().includes(q))
      );
    });

    if (sortBy === "price_asc" || sortBy === "price_desc") {
      return [...list].sort((a, b) => {
        const pa = productMinPrimaryPrice(a);
        const pb = productMinPrimaryPrice(b);
        if (pa === null && pb === null) return 0;
        if (pa === null) return 1;
        if (pb === null) return -1;
        return sortBy === "price_asc" ? pa - pb : pb - pa;
      });
    }
    return list;
  }, [
    products,
    search,
    activeCategory,
    activeMaterial,
    activePriceTier,
    priceTiers,
    selectedOnly,
    selectedProductIds,
    sortBy,
  ]);

  const hasActiveFilters =
    activeCategory !== "all" ||
    activeMaterial !== "all" ||
    activePriceTier !== "all" ||
    selectedOnly ||
    search.trim().length > 0;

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

  // Rough packing reference (net weight from real weightKg + folded volume estimate from LxHxW)
  const packingEstimate = useMemo(() => {
    let weightKg = 0;
    let weightedItems = 0;
    let cbm = 0;
    let dimItems = 0;

    for (const item of cartEntries) {
      const qty = Number(item.qty || 0);
      if (qty <= 0) continue;
      if (Number(item.weightKg) > 0) {
        weightKg += Number(item.weightKg) * qty;
        weightedItems += 1;
      }
      const l = Number(item.l);
      const h = Number(item.h);
      const w = Number(item.w);
      if (l > 0 && h > 0 && w > 0) {
        // Soft wholesale bags pack flat/nested at roughly ~0.32 of full expanded LxHxW
        cbm += ((l * h * w) / 1_000_000) * 0.32 * qty;
        dimItems += 1;
      }
    }

    return {
      weightKg: weightedItems > 0 ? weightKg : 0,
      cbm: dimItems > 0 ? cbm : 0,
      hasAny: weightedItems > 0 || dimItems > 0,
    };
  }, [cartEntries]);

  const moqTarget = Number(brand.moq) > 0 ? Number(brand.moq) : 100;
  const starterQty = moqTarget >= 50 ? 20 : moqTarget;
  const moqProgressPct = Math.min(100, Math.round((totalPcs / moqTarget) * 100));
  const moqReached = totalPcs >= moqTarget;
  const moqRemaining = Math.max(0, moqTarget - totalPcs);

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
    // Pre-populate preferred colors from existing cart entry for this product (if any)
    const existingItem = product.variants
      .map((v) => cart[variantKey(product, v)])
      .find((entry) => entry && Array.isArray(entry.colors) && entry.colors.length);
    setDetailColors(existingItem ? existingItem.colors : []);
    postEvent({ eventType: "product_click", productId: product.id, productSku: product.label });
  }

  function setCartQty(product, variant, deltaOrValue, absolute = false, overrideColors = null) {
    const key = variantKey(product, variant);
    setCart((prev) => {
      const existing = prev[key];
      const nextQty = absolute ? Number(deltaOrValue) : Number(existing?.qty || 0) + deltaOrValue;
      if (!Number.isFinite(nextQty) || nextQty <= 0) {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      const nextColors = overrideColors !== null ? overrideColors : existing?.colors || [];
      return {
        ...prev,
        [key]: buildCartItem(product, variant, nextQty, nextColors),
      };
    });
  }

  function toggleDetailColor(colorKey) {
    setDetailColors((prev) => {
      const next = prev.includes(colorKey)
        ? prev.filter((k) => k !== colorKey)
        : [...prev, colorKey];
      // Sync color preference immediately to any already-selected variants of this product
      if (detail) {
        setCart((prevCart) => {
          let changed = false;
          const nextCart = { ...prevCart };
          for (const v of detail.variants || []) {
            const k = variantKey(detail, v);
            if (nextCart[k]) {
              nextCart[k] = buildCartItem(detail, v, nextCart[k].qty, next);
              changed = true;
            }
          }
          return changed ? nextCart : prevCart;
        });
      }
      return next;
    });
  }

  function clearDetailColors() {
    setDetailColors([]);
    if (detail) {
      setCart((prevCart) => {
        let changed = false;
        const nextCart = { ...prevCart };
        for (const v of detail.variants || []) {
          const k = variantKey(detail, v);
          if (nextCart[k]) {
            nextCart[k] = buildCartItem(detail, v, nextCart[k].qty, []);
            changed = true;
          }
        }
        return changed ? nextCart : prevCart;
      });
    }
  }

  function toggleCartItemColor(itemKey, colorKey) {
    setCart((prev) => {
      const existing = prev[itemKey];
      if (!existing) return prev;
      const current = Array.isArray(existing.colors) ? existing.colors : [];
      const nextColors =
        colorKey === "__mix__"
          ? []
          : current.includes(colorKey)
            ? current.filter((k) => k !== colorKey)
            : [...current, colorKey];
      return {
        ...prev,
        [itemKey]: { ...existing, colors: nextColors },
      };
    });
  }

  function clearCart() {
    setCart({});
    setSelectedOnly(false);
    setCartOpen(false);
  }

  function resetFilters() {
    setSearch("");
    setActiveCategory("all");
    setActiveMaterial("all");
    setActivePriceTier("all");
    setSelectedOnly(false);
    setHasFiltered(true);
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

  // Always produce crisp English inquiry text so Cason can quote immediately.
  function buildInquiryText() {
    const modeLabel = inquiryMeta.orderMode === "oem" ? "Custom Logo (OEM)" : "Ready Stock";
    const lines = [
      `Hi Cason, I am interested in these styles from ${share.title} (#${share.shortCode}):`,
      `Order Mode: ${modeLabel}`,
    ];
    if (inquiryMeta.destination.trim()) {
      lines.push(`Destination / Cargo: ${inquiryMeta.destination.trim()}`);
    }
    lines.push("");

    cartEntries.forEach((item, idx) => {
      const price = item.primaryPrice
        ? ` (${currency.primary.code} ${item.primaryPrice}${
            currency.secondary && item.secondaryPrice
              ? ` / ${currency.secondary.code} ${item.secondaryPrice}`
              : ""
          })`
        : "";
      const colorPart =
        item.colors && item.colors.length ? ` · Colors: ${formatColorNames(item)}` : "";
      lines.push(
        `${idx + 1}. #${item.orderCode}${
          item.variantLabel && item.variantLabel !== "Standard" ? ` [${item.variantLabel}]` : ""
        } x ${item.qty} pcs${price}${colorPart}`
      );
    });

    lines.push("");
    lines.push(`Total styles: ${cartEntries.length} | Total qty: ${totalPcs} pcs`);

    if (packingEstimate.weightKg > 0 || packingEstimate.cbm > 0) {
      const packParts = [];
      if (packingEstimate.weightKg > 0) {
        packParts.push(`Est. Net Weight ~${packingEstimate.weightKg.toFixed(1)} kg`);
      }
      if (packingEstimate.cbm > 0) {
        packParts.push(`Est. Folded Vol ~${packingEstimate.cbm.toFixed(2)} CBM`);
      }
      lines.push(`Packing Ref.: ${packParts.join(" | ")}`);
    }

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

  function buildSingleStyleWhatsAppHref(product) {
    if (!whatsapp) return "";
    const first = product.variants?.[0];
    const pricePart = first?.primaryPrice
      ? ` (${currency.primary.code} ${first.primaryPrice})`
      : "";
    const text = `Hi Cason, I am checking ${product.label}${pricePart} from ${share.title} (#${share.shortCode}). Could you share a real video, ready-stock status, and bulk details?`;
    return `${whatsapp}?text=${encodeURIComponent(text)}`;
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

  async function handleExportPng() {
    if (!cartEntries.length || pngStatus === "exporting") return;
    setPngStatus("exporting");
    try {
      const enriched = cartEntries.map((item) => {
        const pUnit = parseFormattedPrice(item.primaryPrice);
        return {
          ...item,
          colorNote: formatColorNames(item),
          linePrimaryFormatted:
            pUnit !== null ? formatTotalAmount(pUnit * item.qty, primaryFractionDigits) : "",
        };
      });
      const res = await exportShortlistPng({
        share,
        currency,
        cartEntries: enriched,
        totalPcs,
        cartTotals,
        packingEstimate,
        orderMode: inquiryMeta.orderMode,
        destination: inquiryMeta.destination,
        token: share.token,
      });
      setPngStatus(res === "cancelled" ? "idle" : "done");
      window.setTimeout(() => setPngStatus("idle"), 2600);
    } catch {
      setPngStatus("error");
      window.setTimeout(() => setPngStatus("idle"), 2600);
    }
  }

  function trackWhatsAppClick(extraItems) {
    postEvent({
      eventType: "whatsapp_inquiry",
      items: extraItems || cartEntries.slice(0, 20).map((item) => `${item.orderCode}x${item.qty}`),
    });
  }

  const inquiryText = cartEntries.length ? buildInquiryText() : "";
  const copied = Boolean(copyResult?.copied && copyResult.text === inquiryText);
  const copyManually = Boolean(copyResult && !copyResult.copied && copyResult.text === inquiryText);
  const whatsapp = brand.whatsappDigits ? `https://wa.me/${brand.whatsappDigits}` : "";
  const inquiryHref =
    whatsapp && inquiryText ? `${whatsapp}?text=${encodeURIComponent(inquiryText)}` : "";
  const showroomAsset = (slot) => `/api/share/${encodeURIComponent(share.token)}/brand/${slot}`;
  const currencyLabel = currency.secondary
    ? `${currency.primary.code} / ${currency.secondary.code}`
    : currency.primary.code;

  const factoryMetrics = [
    { value: "50", label: t.metricLines },
    { value: "6,000 m²", label: t.metricWarehouse },
    { value: "400+", label: t.metricWorkers },
    { value: "~5,000", label: t.metricShipments },
  ];

  return (
    <div
      dir={dir}
      className="showroom-obsidian-matte min-h-dvh text-[#F5F7FA]"
      onContextMenu={(e) => {
        if (e.target instanceof HTMLImageElement) e.preventDefault();
      }}
    >
      {share.watermarkEnabled && <WatermarkOverlay text={share.watermarkText} />}

      {/* Band 1: Matte Obsidian Editorial Brand Header & Showroom Intro */}
      <section className="relative overflow-hidden border-b border-white/[0.08]">
        <div aria-hidden="true" className="showroom-grain pointer-events-none absolute inset-0" />

        {/* Top Utility Brand Bar */}
        <div className="relative border-b border-white/[0.07]">
          <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-2 px-4 sm:h-16 sm:gap-4 sm:px-8">
            <BrandWordmark />

            <div className="flex shrink-0 items-center gap-2 sm:gap-4">
              {/* Compact Language Switcher (EN / FR / ES / AR) */}
              <label className="relative inline-flex h-9 items-center border border-white/15 bg-[#12151B] px-2 text-[#A7B0BC] transition-colors hover:border-white/35 hover:text-[#F5F7FA] sm:h-10 sm:px-2.5">
                <Globe className="pointer-events-none size-3.5 shrink-0 text-[#B9A682]" strokeWidth={1.6} />
                <select
                  aria-label="Language"
                  value={lang}
                  onChange={(e) => setLang(e.target.value)}
                  className="showroom-mono cursor-pointer appearance-none bg-transparent ps-1.5 pe-1 text-[11px] font-medium text-[#F5F7FA] outline-none"
                >
                  {SHOWROOM_LANGS.map((opt) => (
                    <option key={opt.code} value={opt.code} className="bg-[#12151B] text-[#F5F7FA]">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <a
                href={BRAND_SITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="showroom-editorial-link hidden text-xs font-medium text-[#A7B0BC] transition-colors hover:text-[#F5F7FA] md:inline-flex"
              >
                <span>rovonglobal.com</span>
                <ArrowUpRight className="size-3.5 text-[#B9A682]" strokeWidth={1.75} />
              </a>

              {whatsapp && (
                <a
                  href={whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackWhatsAppClick()}
                  aria-label="Chat with Cason on WhatsApp"
                  className="showroom-press showroom-lift group inline-flex h-9 items-center gap-1.5 border border-[#E8D6B0]/50 bg-[#12151B]/90 px-2.5 text-xs font-medium text-[#F5F7FA] hover:border-[#E8D6B0] hover:bg-[#191E27] sm:h-10 sm:gap-2 sm:px-4 sm:text-[0.8125rem]"
                >
                  <WhatsAppColorIcon className="size-[17px] shrink-0 motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover:scale-105" />
                  <span className="whitespace-nowrap sm:hidden">{t.whatsappShort}</span>
                  <span className="hidden whitespace-nowrap sm:inline">{t.whatsappCason}</span>
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Showroom Hero Summary */}
        <div className="relative mx-auto max-w-[1360px] px-4 py-5 sm:px-8 sm:py-7">
          <div className="flex items-center gap-3">
            {brand.hasOwnerPhoto && !ownerPhotoFailed ? (
              <img
                ref={ownerImgRef}
                src={showroomAsset("owner")}
                width="44"
                height="44"
                alt="Cason"
                onError={() => setOwnerPhotoFailed(true)}
                className="size-10 shrink-0 border border-[#E8D6B0]/35 bg-[#12151B] object-cover sm:size-11"
              />
            ) : (
              <span
                aria-hidden="true"
                className="showroom-serif grid size-10 shrink-0 place-items-center border border-[#E8D6B0]/40 bg-[#12151B] text-xl text-[#E8D6B0] sm:size-11"
              >
                R
              </span>
            )}
            <div className="min-w-0">
              <p className="showroom-mono text-[10px] tracking-[0.16em] text-[#B9A682] uppercase sm:text-[11px]">
                {t.showroomEyebrow}
              </p>
              <p className="mt-0.5 text-xs text-[#A7B0BC] sm:text-[13px]">
                <strong className="font-medium text-[#F5F7FA]">Cason</strong> · {t.ownerRole}
              </p>
            </div>
          </div>

          <div className="mt-3.5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 sm:mt-4">
            <h1 className="showroom-serif max-w-3xl text-[clamp(1.85rem,6.4vw,3.3rem)] leading-[1.03] tracking-[-0.008em] text-[#F5F7FA] break-words text-balance">
              {share.title}
            </h1>

            {share.allowPdfDownload && (
              <a
                href={`/api/share/${encodeURIComponent(share.token)}/pdf`}
                className="showroom-press showroom-lift inline-flex h-9 shrink-0 items-center gap-2 border border-[#E8D6B0]/45 bg-[#12151B] px-3.5 text-xs font-medium text-[#E8D6B0] hover:border-[#E8D6B0] hover:bg-[#191E27]"
              >
                <Download className="size-3.5" strokeWidth={1.75} />
                <span>{t.pdfCatalog}</span>
              </a>
            )}
          </div>

          {/* Commercial Metadata Rail */}
          <div className="showroom-mono mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.08] pt-3 text-[11px] text-[#A7B0BC] tabular-nums sm:text-xs">
            <span className="text-[#F5F7FA]">
              {products.length} {products.length === 1 ? t.styleSingular : t.stylePlural}
            </span>
            <span className="text-[#E8D6B0]">{currencyLabel}</span>
            <span>{fmtTemplate(t.moqMix, { n: moqTarget })}</span>
            {!share.isPublication && (
              <span>
                {t.preparedFor}{" "}
                <strong className="font-medium text-[#F5F7FA]">{share.customerLabel}</strong>
              </span>
            )}
            {share.expiresAt && (
              <span>
                {t.validUntil} {String(share.expiresAt).slice(0, 10)}
              </span>
            )}
          </div>

          {/* Front-Loaded Real Factory Proof Strip */}
          <div className="mt-3 flex items-center justify-between gap-2.5 border border-white/[0.09] bg-[#12151B]/90 px-3 py-2 sm:px-4 sm:py-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-[#F5F7FA] sm:text-xs">
                <ShieldCheck className="size-3.5 shrink-0 text-[#E8D6B0]" strokeWidth={1.75} />
                <span className="truncate">{t.factoryProofPill}</span>
              </span>
              <span className="hidden h-3 w-px shrink-0 bg-white/15 lg:inline-block" aria-hidden="true" />
              <span className="hidden items-center gap-1.5 text-[11px] text-[#A7B0BC] lg:inline-flex">
                <Truck className="size-3.5 shrink-0 text-[#B9A682]" strokeWidth={1.6} />
                <span>{t.cargoNote}</span>
              </span>
            </div>

            <button
              type="button"
              onClick={() => setFactoryModalOpen(true)}
              className="showroom-press inline-flex h-7 shrink-0 items-center gap-1.5 border border-[#E8D6B0]/45 bg-[#0B0D10] px-2.5 text-[11px] font-medium whitespace-nowrap text-[#E8D6B0] hover:border-[#E8D6B0] hover:bg-[#191E27]"
            >
              <Play className="size-2.5 fill-current" />
              <span>{t.factoryProofBtn}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Band 2: Architectural Inset Warm-Stone Gallery */}
      <div className="bg-[#0B0D10] sm:px-4 sm:py-5 lg:px-6 lg:py-7">
        <div className="showroom-stone mx-auto max-w-[1360px] bg-[#F4F2ED] text-[#0B0D10]">
          {/* Sticky Editorial Search, Sort, View-Switch & Filter Bar */}
          <header className="sticky top-0 z-20 border-b border-black/12 bg-[#F4F2ED]/95 backdrop-blur-md">
            <div className="px-3 py-2.5 sm:px-6 sm:py-3.5 lg:px-8">
              <div className="flex items-center gap-2 sm:gap-3">
                {/* Search Input */}
                <label className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-[#666B73]"
                    strokeWidth={1.75}
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setHasFiltered(true);
                    }}
                    aria-label={t.searchPlaceholder}
                    placeholder={t.searchPlaceholder}
                    className="h-10 w-full border border-black/35 bg-white/90 pe-8 ps-9 text-base text-[#0B0D10] placeholder:text-[#666B73] outline-none transition-colors duration-200 focus:border-[#0B0D10] focus:bg-white sm:text-sm"
                  />
                  {search ? (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        setSearch("");
                        setHasFiltered(true);
                      }}
                      className="showroom-press absolute top-1/2 end-2 -translate-y-1/2 p-1 text-[#666B73] hover:text-[#0B0D10]"
                    >
                      <X className="size-3.5" strokeWidth={1.75} />
                    </button>
                  ) : null}
                </label>

                {/* Sort Select (Desktop inline; mobile sits cleanly in count row so Search stays wide) */}
                <label className="relative hidden h-10 shrink-0 items-center border border-black/35 bg-white/90 px-2.5 text-xs text-[#0B0D10] transition-colors hover:border-[#0B0D10] sm:inline-flex">
                  <ArrowUpDown className="pointer-events-none size-3.5 shrink-0 text-[#525A66]" strokeWidth={1.75} />
                  <select
                    aria-label="Sort styles"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="cursor-pointer appearance-none bg-transparent ps-1.5 pe-1 text-xs font-medium text-[#0B0D10] outline-none"
                  >
                    <option value="featured">{t.sortFeatured}</option>
                    <option value="price_asc">{t.sortPriceAsc}</option>
                    <option value="price_desc">{t.sortPriceDesc}</option>
                  </select>
                </label>

                {/* 2-Col vs 1-Col Large View Switch */}
                <div
                  role="group"
                  aria-label="Layout view"
                  className="inline-flex h-10 shrink-0 border border-black/35 bg-white/90"
                >
                  <button
                    type="button"
                    aria-label={t.grid2Label}
                    aria-pressed={viewMode === "grid"}
                    onClick={() => setViewMode("grid")}
                    className={`showroom-press grid w-9 place-items-center transition-colors ${
                      viewMode === "grid"
                        ? "bg-[#0B0D10] text-[#E8D6B0]"
                        : "text-[#525A66] hover:text-[#0B0D10]"
                    }`}
                  >
                    <LayoutGrid className="size-4" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    aria-label={t.grid1Label}
                    aria-pressed={viewMode === "large"}
                    onClick={() => setViewMode("large")}
                    className={`showroom-press grid w-9 place-items-center border-s border-black/20 transition-colors ${
                      viewMode === "large"
                        ? "bg-[#0B0D10] text-[#E8D6B0]"
                        : "text-[#525A66] hover:text-[#0B0D10]"
                    }`}
                  >
                    <Rows2 className="size-4" strokeWidth={1.75} />
                  </button>
                </div>

                {/* Desktop Count + Reset */}
                <div className="showroom-mono hidden shrink-0 items-center gap-3 text-xs text-[#525A66] tabular-nums sm:flex">
                  <span>
                    <strong className="font-medium text-[#0B0D10]">{filtered.length}</strong>{" "}
                    {filtered.length === 1 ? t.styleSingular : t.stylePlural}
                  </span>
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="showroom-editorial-link inline-flex font-sans text-xs font-medium text-[#0B0D10]"
                    >
                      {t.reset}
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Filter Chips Rail: Selected-Only + Categories + Materials + Price Tiers */}
              {(categories.length > 1 ||
                materials.length > 1 ||
                priceTiers.length > 0 ||
                cartEntries.length > 0) && (
                <div className="showroom-no-scrollbar mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {cartEntries.length > 0 && (
                    <>
                      <button
                        type="button"
                        aria-pressed={selectedOnly}
                        onClick={() => {
                          setSelectedOnly((v) => !v);
                          setHasFiltered(true);
                        }}
                        className={`showroom-press showroom-mono shrink-0 border px-2.5 py-1.5 text-[11px] font-medium tabular-nums transition-colors duration-200 ${
                          selectedOnly
                            ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                            : "border-[#0B0D10]/45 bg-[#EAE6DE] text-[#0B0D10] hover:border-[#0B0D10]"
                        }`}
                      >
                        {t.selectedOnly} ({selectedProductIds.size})
                      </button>
                      <span className="mx-0.5 h-4 w-px shrink-0 bg-black/20" aria-hidden="true" />
                    </>
                  )}

                  {categories.length > 1 && (
                    <div
                      role="group"
                      aria-label="Filter by category"
                      className="flex shrink-0 items-center gap-1.5"
                    >
                      <button
                        type="button"
                        aria-pressed={activeCategory === "all"}
                        onClick={() => {
                          setActiveCategory("all");
                          setHasFiltered(true);
                        }}
                        className={`showroom-press shrink-0 border px-3 py-1.5 text-xs font-medium transition-colors duration-200 ${
                          activeCategory === "all"
                            ? "border-[#0B0D10] bg-[#0B0D10] text-[#F5F7FA]"
                            : "border-black/35 bg-transparent text-[#0B0D10]/85 hover:border-[#0B0D10]"
                        }`}
                      >
                        {t.allCategories}
                      </button>
                      {categories.map((cat) => (
                        <button
                          key={cat.key}
                          type="button"
                          aria-pressed={activeCategory === cat.key}
                          onClick={() => {
                            setActiveCategory(cat.key);
                            setHasFiltered(true);
                          }}
                          className={`showroom-press shrink-0 border px-3 py-1.5 text-xs font-medium transition-colors duration-200 ${
                            activeCategory === cat.key
                              ? "border-[#0B0D10] bg-[#0B0D10] text-[#F5F7FA]"
                              : "border-black/35 bg-transparent text-[#0B0D10]/85 hover:border-[#0B0D10]"
                          }`}
                        >
                          {cat.en}
                        </button>
                      ))}
                    </div>
                  )}

                  {categories.length > 1 && materials.length > 1 && (
                    <span className="mx-0.5 h-4 w-px shrink-0 bg-black/20" aria-hidden="true" />
                  )}

                  {materials.length > 1 && (
                    <div
                      role="group"
                      aria-label="Filter by material"
                      className="flex shrink-0 items-center gap-1.5"
                    >
                      <button
                        type="button"
                        aria-pressed={activeMaterial === "all"}
                        onClick={() => {
                          setActiveMaterial("all");
                          setHasFiltered(true);
                        }}
                        className={`showroom-press shrink-0 border px-3 py-1.5 text-xs font-medium transition-colors duration-200 ${
                          activeMaterial === "all"
                            ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                            : "border-black/30 bg-white/60 text-[#0B0D10]/85 hover:border-[#0B0D10] hover:bg-white"
                        }`}
                      >
                        {t.allMaterials}
                      </button>
                      {materials.map((mat) => (
                        <button
                          key={mat.key}
                          type="button"
                          aria-pressed={activeMaterial === mat.key}
                          onClick={() => {
                            setActiveMaterial(mat.key);
                            setHasFiltered(true);
                          }}
                          className={`showroom-press shrink-0 border px-3 py-1.5 text-xs font-medium transition-colors duration-200 ${
                            activeMaterial === mat.key
                              ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                              : "border-black/30 bg-white/60 text-[#0B0D10]/85 hover:border-[#0B0D10] hover:bg-white"
                          }`}
                        >
                          {mat.en}
                        </button>
                      ))}
                    </div>
                  )}

                  {priceTiers.length > 0 && (
                    <>
                      <span className="mx-0.5 h-4 w-px shrink-0 bg-black/20" aria-hidden="true" />
                      <div
                        role="group"
                        aria-label="Filter by price"
                        className="flex shrink-0 items-center gap-1.5"
                      >
                        <button
                          type="button"
                          aria-pressed={activePriceTier === "all"}
                          onClick={() => {
                            setActivePriceTier("all");
                            setHasFiltered(true);
                          }}
                          className={`showroom-press shrink-0 border px-2.5 py-1.5 text-xs font-medium transition-colors duration-200 ${
                            activePriceTier === "all"
                              ? "border-[#0B0D10] bg-[#0B0D10] text-[#F5F7FA]"
                              : "border-black/30 bg-white/60 text-[#0B0D10]/85 hover:border-[#0B0D10]"
                          }`}
                        >
                          {t.allPrices}
                        </button>
                        {priceTiers.map((tier) => (
                          <button
                            key={tier.key}
                            type="button"
                            aria-pressed={activePriceTier === tier.key}
                            onClick={() => {
                              setActivePriceTier(tier.key);
                              setHasFiltered(true);
                            }}
                            className={`showroom-press showroom-mono shrink-0 border px-2.5 py-1.5 text-[11px] font-medium tabular-nums transition-colors duration-200 ${
                              activePriceTier === tier.key
                                ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                                : "border-black/30 bg-white/60 text-[#0B0D10]/85 hover:border-[#0B0D10]"
                            }`}
                          >
                            {tier.label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Mobile Compact Count + Sort + Reset Row */}
              <div className="mt-2 flex items-center justify-between gap-2 sm:hidden">
                <div className="showroom-mono flex items-center gap-2.5 text-[11px] text-[#525A66] tabular-nums">
                  <span>
                    <strong className="font-medium text-[#0B0D10]">{filtered.length}</strong>{" "}
                    {filtered.length === 1 ? t.styleSingular : t.stylePlural}
                  </span>
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="font-sans text-[11px] font-semibold text-[#0B0D10] underline underline-offset-2"
                    >
                      {t.reset}
                    </button>
                  ) : null}
                </div>
                <label className="inline-flex h-7 shrink-0 items-center border border-black/30 bg-white/90 px-2 text-[11px] text-[#0B0D10]">
                  <ArrowUpDown className="pointer-events-none size-3 shrink-0 text-[#525A66]" strokeWidth={1.75} />
                  <select
                    aria-label="Sort styles"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="cursor-pointer appearance-none bg-transparent ps-1 pe-0.5 text-[11px] font-medium text-[#0B0D10] outline-none"
                  >
                    <option value="featured">{t.sortFeatured}</option>
                    <option value="price_asc">{t.sortPriceAsc}</option>
                    <option value="price_desc">{t.sortPriceDesc}</option>
                  </select>
                </label>
              </div>

              <p role="status" className="sr-only">
                {hasFiltered
                  ? `Showing ${filtered.length} ${filtered.length === 1 ? "style" : "styles"}.`
                  : ""}
              </p>
            </div>
          </header>

          {/* Catalog Grid (2-Col Decluttered Mode OR 1-Col Editorial Large Mode) */}
          <main className="px-3 py-4 sm:px-6 sm:py-7 lg:px-8 lg:py-9">
            {!filtered.length ? (
              <div className="border border-black/15 bg-white px-6 py-16 text-center">
                <p className="showroom-serif text-2xl text-[#0B0D10]">{t.noMatchTitle}</p>
                <p className="mt-2 text-xs text-[#525A66]">{t.noMatchBody}</p>
                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="showroom-press mt-5 inline-flex h-10 items-center border border-[#0B0D10] bg-[#0B0D10] px-5 text-xs font-medium text-[#E8D6B0] hover:bg-[#191E27]"
                  >
                    {t.showAllStyles}
                  </button>
                ) : null}
              </div>
            ) : viewMode === "large" ? (
              /* Editorial Large Single-Column / 2-Col Wide View */
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6">
                {filtered.map((product) => {
                  const totalSelectedForProduct = product.variants.reduce(
                    (sum, v) => sum + Number(cart[variantKey(product, v)]?.qty || 0),
                    0
                  );
                  const singleStyleHref = buildSingleStyleWhatsAppHref(product);

                  return (
                    <article
                      key={product.id}
                      className="group grid grid-cols-1 overflow-hidden border border-black/12 bg-white transition-colors duration-200 hover:border-black/35 sm:grid-cols-[240px_minmax(0,1fr)]"
                    >
                      <CatalogCardPhotos
                        product={product}
                        token={share.token}
                        selected={totalSelectedForProduct}
                        onOpen={openDetail}
                        bestSellerLabel={t.bestSeller}
                        large
                      />

                      <div className="flex flex-col border-t border-black/10 p-4 sm:border-s sm:border-t-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => openDetail(product)}
                              className="showroom-mono text-left text-sm font-medium text-[#0B0D10] underline-offset-4 group-hover:underline"
                            >
                              {product.label}
                            </button>
                            {product.title && product.title !== product.label && (
                              <h3 className="showroom-serif mt-0.5 text-xl leading-[1.12] text-[#0B0D10]">
                                {product.title}
                              </h3>
                            )}
                          </div>
                          <span className="shrink-0 border border-black/15 bg-[#F4F2ED] px-2 py-0.5 text-[10px] font-medium text-[#525A66]">
                            {product.materialEn}
                          </span>
                        </div>

                        {product.featureText && (
                          <p className="mt-1.5 text-xs leading-5 text-[#525A66]">
                            {product.featureText}
                          </p>
                        )}

                        {product.colors.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            {product.colors.map((c) => (
                              <span
                                key={c.key}
                                className="inline-flex items-center gap-1 border border-black/12 bg-[#F4F2ED]/70 px-1.5 py-0.5 text-[10px] text-[#0B0D10]"
                              >
                                <span
                                  className="size-2 border border-black/25"
                                  style={{ backgroundColor: c.hex }}
                                />
                                {c.en}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="mt-auto space-y-2.5 pt-3">
                          <div className="divide-y divide-black/10 border-t border-black/10">
                            {product.variants.map((v) => {
                              const inCart = Number(cart[variantKey(product, v)]?.qty || 0);
                              return (
                                <div key={v.index} className="pt-2.5">
                                  <div className="flex items-baseline justify-between gap-2">
                                    <div className="showroom-mono text-[11px] text-[#525A66] tabular-nums">
                                      {product.variants.length > 1 ? (
                                        <span className="font-sans font-semibold text-[#0B0D10]">
                                          {v.label} ·{" "}
                                        </span>
                                      ) : null}
                                      {v.l && v.h && v.w ? `${v.l}×${v.h}×${v.w} cm` : ""}
                                      {v.weightKg ? ` · ${v.weightKg} kg` : ""}
                                      <span className="ms-1.5 text-[#666B73]">#{v.orderCode}</span>
                                    </div>
                                    <div className="shrink-0 text-end tabular-nums">
                                      <span className="text-base font-semibold text-[#0B0D10]">
                                        {v.primaryPrice
                                          ? `${currency.primary.code} ${v.primaryPrice}`
                                          : t.askPrice}
                                      </span>
                                      {currency.secondary && v.secondaryPrice ? (
                                        <span className="showroom-mono ms-1.5 text-[11px] text-[#666B73]">
                                          ({currency.secondary.code} {v.secondaryPrice})
                                        </span>
                                      ) : null}
                                    </div>
                                  </div>

                                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-1">
                                      {QUICK_QTYS.map((q) => (
                                        <button
                                          key={q}
                                          type="button"
                                          onClick={() => setCartQty(product, v, q, true)}
                                          className={`showroom-press showroom-mono h-8 border px-2 text-[11px] font-medium tabular-nums ${
                                            inCart === q
                                              ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                                              : "border-black/25 bg-[#F4F2ED] text-[#0B0D10] hover:border-[#0B0D10]"
                                          }`}
                                        >
                                          {q}
                                        </button>
                                      ))}
                                    </div>

                                    {inCart > 0 ? (
                                      <div className="inline-flex h-8 items-center border border-[#0B0D10] bg-[#0B0D10] text-[#F5F7FA]">
                                        <button
                                          type="button"
                                          aria-label={`Decrease quantity for ${product.label}`}
                                          onClick={() => setCartQty(product, v, -10)}
                                          className="showroom-press grid h-full w-8 place-items-center text-[#E8D6B0] hover:bg-[#191E27]"
                                        >
                                          <Minus className="size-3" strokeWidth={2} />
                                        </button>
                                        <span className="showroom-mono min-w-14 px-2 text-center text-[11px] font-medium tabular-nums">
                                          {inCart} {t.pcs}
                                        </span>
                                        <button
                                          type="button"
                                          aria-label={`Increase quantity for ${product.label}`}
                                          onClick={() => setCartQty(product, v, 10)}
                                          className="showroom-press grid h-full w-8 place-items-center text-[#E8D6B0] hover:bg-[#191E27]"
                                        >
                                          <Plus className="size-3" strokeWidth={2} />
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setCartQty(product, v, starterQty, true)}
                                        className="showroom-press inline-flex h-8 items-center gap-1 border border-[#0B0D10] bg-[#0B0D10] px-3 text-xs font-medium text-[#E8D6B0] hover:bg-[#191E27]"
                                      >
                                        <Plus className="size-3" strokeWidth={2} />
                                        <span>
                                          {t.selectBtn} ({starterQty})
                                        </span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {singleStyleHref && (
                            <div className="border-t border-black/8 pt-2">
                              <a
                                href={singleStyleHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => trackWhatsAppClick([`${product.label}:video`])}
                                className="showroom-editorial-link inline-flex items-center gap-1.5 text-[11px] font-medium text-[#525A66] hover:text-[#0B0D10]"
                              >
                                <Video className="size-3.5 text-[#0B0D10]" strokeWidth={1.7} />
                                <span>{t.askVideo}</span>
                              </a>
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              /* Compact Decluttered 2-Col Mobile / 3-Col Tablet / 4-Col Desktop Lookbook Grid */
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4">
                {filtered.map((product) => {
                  const firstVariant = product.variants[0];
                  const totalSelectedForProduct = product.variants.reduce(
                    (sum, v) => sum + Number(cart[variantKey(product, v)]?.qty || 0),
                    0
                  );

                  return (
                    <article
                      key={product.id}
                      className="group flex flex-col border border-black/10 bg-white transition-[border-color,transform] duration-200 hover:border-black/35 motion-safe:hover:-translate-y-[2px]"
                    >
                      <CatalogCardPhotos
                        product={product}
                        token={share.token}
                        selected={totalSelectedForProduct}
                        onOpen={openDetail}
                        bestSellerLabel={t.bestSeller}
                      />

                      {/* 5-Element Decluttered Editorial Card Body */}
                      <div className="flex flex-1 flex-col border-t border-black/10 px-2.5 py-2.5 sm:px-3.5 sm:py-3">
                        {/* 1. SKU + Material Short Tag */}
                        <div className="flex items-start justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => openDetail(product)}
                            className="showroom-mono min-w-0 text-start text-[13px] font-medium tracking-[-0.01em] text-[#0B0D10] decoration-black/40 underline-offset-4 group-hover:underline sm:text-[14px]"
                          >
                            {product.label}
                          </button>
                          <span className="shrink-0 border border-black/12 bg-[#F4F2ED] px-1.5 py-0.5 text-[9.5px] font-medium text-[#525A66] sm:text-[10px]">
                            {product.materialEn}
                          </span>
                        </div>

                        {/* 2. Swatches */}
                        {product.colors.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {product.colors.slice(0, 6).map((c) => (
                              <span
                                key={c.key}
                                title={c.en}
                                className="size-2.5 border border-black/25"
                                style={{ backgroundColor: c.hex }}
                              />
                            ))}
                            {product.colors.length > 6 && (
                              <span className="showroom-mono text-[10px] text-[#666B73]">
                                +{product.colors.length - 6}
                              </span>
                            )}
                          </div>
                        )}

                        {/* 3 & 4. Size + Prominent Primary Price + Action */}
                        <div className="mt-auto pt-2">
                          <div className="divide-y divide-black/10 border-t border-black/10">
                            {product.variants.map((v) => {
                              const inCart = Number(cart[variantKey(product, v)]?.qty || 0);
                              return (
                                <div key={v.index} className="pt-2 pb-1 last:pb-0">
                                  <div className="flex items-end justify-between gap-1.5">
                                    <div className="min-w-0 text-[10.5px] leading-4 text-[#525A66] sm:text-[11px]">
                                      {product.variants.length > 1 ? (
                                        <div className="font-medium text-[#0B0D10]">{v.label}</div>
                                      ) : null}
                                      {v.l && v.h && v.w ? (
                                        <div className="showroom-mono truncate tabular-nums">
                                          {v.l}×{v.h}×{v.w} cm
                                        </div>
                                      ) : null}
                                    </div>
                                    <div className="shrink-0 text-end tabular-nums">
                                      <div className="text-[14px] font-semibold tracking-[-0.01em] text-[#0B0D10] sm:text-[15px]">
                                        {v.primaryPrice
                                          ? `${currency.primary.code} ${v.primaryPrice}`
                                          : t.askPrice}
                                      </div>
                                      {currency.secondary && v.secondaryPrice ? (
                                        <div className="showroom-mono text-[10px] text-[#666B73] sm:text-[10.5px]">
                                          {currency.secondary.code} {v.secondaryPrice}
                                        </div>
                                      ) : null}
                                    </div>
                                  </div>

                                  <div className="mt-2">
                                    {inCart > 0 ? (
                                      <div className="inline-flex h-8 w-full items-center justify-between border border-[#0B0D10] bg-[#0B0D10] text-[#F5F7FA]">
                                        <button
                                          type="button"
                                          aria-label={`Decrease quantity for ${product.label}`}
                                          onClick={() => setCartQty(product, v, -10)}
                                          className="showroom-press grid h-full w-8 place-items-center text-[#E8D6B0] hover:bg-[#191E27]"
                                        >
                                          <Minus className="size-3" strokeWidth={2} />
                                        </button>
                                        <span className="showroom-mono text-[11px] font-medium text-[#F5F7FA] tabular-nums">
                                          {inCart} {t.pcs}
                                        </span>
                                        <button
                                          type="button"
                                          aria-label={`Increase quantity for ${product.label}`}
                                          onClick={() => setCartQty(product, v, 10)}
                                          className="showroom-press grid h-full w-8 place-items-center text-[#E8D6B0] hover:bg-[#191E27]"
                                        >
                                          <Plus className="size-3" strokeWidth={2} />
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setCartQty(product, v, starterQty, true)}
                                        className="showroom-press inline-flex h-8 w-full items-center justify-center gap-1 border border-black/35 bg-transparent px-2 text-[11px] font-medium text-[#0B0D10] hover:border-[#0B0D10] hover:bg-[#0B0D10] hover:text-[#E8D6B0]"
                                      >
                                        <Plus className="size-3" strokeWidth={1.75} />
                                        <span>{t.selectBtn}</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          {!firstVariant && (
                            <span className="showroom-mono mt-2 block text-xs text-[#666B73]">
                              {t.priceOnRequest}
                            </span>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </main>
        </div>
      </div>

      {/* Band 3: Matte Obsidian Factory Footer */}
      <footer className="border-t border-white/[0.08] bg-[#0B0D10] text-[#F5F7FA]">
        <div
          className={`mx-auto max-w-[1360px] px-4 pt-9 sm:px-8 sm:pt-12 ${
            cartEntries.length > 0 ? "pb-36 sm:pb-40" : "pb-12 sm:pb-16"
          }`}
        >
          <details className="group border-y border-white/10">
            <summary className="-mx-1 flex cursor-pointer list-none items-center justify-between gap-4 px-1 py-4 select-none [&::-webkit-details-marker]:hidden">
              <div>
                <p className="showroom-mono text-[10px] tracking-[0.16em] text-[#B9A682] uppercase sm:text-[11px]">
                  {t.aboutFactoryEyebrow}
                </p>
                <span className="showroom-serif mt-1 block text-[1.45rem] leading-[1.1] text-[#F5F7FA] sm:text-[1.75rem]">
                  {t.aboutFactoryTitle}
                </span>
              </div>
              <span
                aria-hidden="true"
                className="grid size-8 shrink-0 place-items-center border border-white/20 text-[#E8D6B0] transition-transform duration-200 group-open:rotate-45"
              >
                <Plus className="size-4" strokeWidth={1.5} />
              </span>
            </summary>

            <div className="space-y-5 pb-6 pt-1">
              <p className="max-w-2xl text-sm leading-relaxed text-[#A7B0BC]">
                {t.aboutFactoryBody}
              </p>

              <p className="flex items-center gap-2 text-xs text-[#E8D6B0]">
                <Truck className="size-3.5 shrink-0" strokeWidth={1.6} />
                <span>{t.cargoNote}</span>
              </p>

              <dl className="grid grid-cols-2 gap-4 border-y border-white/[0.08] py-4 sm:grid-cols-4">
                {factoryMetrics.map((metric) => (
                  <div key={metric.label}>
                    <dt className="text-[11px] text-[#7A8391]">{metric.label}</dt>
                    <dd className="showroom-mono mt-1 text-base font-medium text-[#E8D6B0] tabular-nums sm:text-lg">
                      {metric.value}
                    </dd>
                  </div>
                ))}
              </dl>

              {brand.hasFactoryPhoto && !factoryPhotoFailed && (
                <div className="overflow-hidden border border-white/10 bg-[#12151B]">
                  <img
                    ref={factoryImgRef}
                    src={showroomAsset("factory")}
                    loading="lazy"
                    alt="Inside the ROVON bag factory"
                    onError={() => setFactoryPhotoFailed(true)}
                    className="showroom-factory-grade max-h-80 w-full object-cover"
                  />
                </div>
              )}
            </div>
          </details>

          <div className="mt-8 flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
            <div>
              <BrandWordmark />
              <p className="mt-2.5 text-xs leading-5 text-[#7A8391]">
                No. 376, Wuyi East Rd · Baigou, Hebei, China
              </p>
              <p className="showroom-mono mt-1 text-[11px] text-[#7A8391]">
                {t.wholesaleDisclaimer}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
              <a
                href={BRAND_SITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="showroom-editorial-link inline-flex font-medium text-[#E8D6B0] hover:text-[#F2E5C9]"
              >
                <span>{t.visitSite}</span>
                <ArrowUpRight className="size-3.5" strokeWidth={1.75} />
              </a>
              {whatsapp && (
                <a
                  href={whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackWhatsAppClick()}
                  className="showroom-editorial-link inline-flex font-medium text-[#A7B0BC] hover:text-[#F5F7FA]"
                >
                  <span>{t.whatsappCason}</span>
                </a>
              )}
            </div>
          </div>
        </div>
      </footer>

      {/* Floating Bottom Inquiry Bar with Live Mixed-MOQ Progress */}
      {cartEntries.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 px-3 sm:bottom-5 sm:px-6">
          <div className="pointer-events-auto mx-auto max-w-4xl border border-[#E8D6B0]/30 bg-[#0B0D10]/96 text-[#F5F7FA] shadow-[0_18px_48px_rgba(0,0,0,0.48)] backdrop-blur-md">
            {/* 2px Live Mixed-MOQ Progress Track */}
            <div className="h-[2.5px] w-full bg-white/10">
              <div
                className="h-full bg-[#E8D6B0] transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{ width: `${moqProgressPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 sm:gap-4 sm:px-5 sm:py-3">
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="flex min-w-0 flex-1 items-center gap-3 text-start"
              >
                <span className="relative flex size-10 shrink-0 items-center justify-center border border-[#E8D6B0]/35 bg-[#12151B] text-[#E8D6B0]">
                  <ShoppingBag className="size-4" strokeWidth={1.6} />
                  <span className="showroom-mono absolute -top-1.5 -end-1.5 flex h-5 min-w-5 items-center justify-center bg-[#E8D6B0] px-1 text-[10px] font-semibold text-[#0B0D10] tabular-nums">
                    {cartEntries.length}
                  </span>
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="showroom-mono text-[11px] text-[#A7B0BC] tabular-nums sm:text-xs">
                      {cartEntries.length}{" "}
                      {cartEntries.length === 1 ? t.styleSingular : t.stylePlural} ·{" "}
                      {totalPcs.toLocaleString("en-US")} {t.pcs}
                    </span>
                    <span
                      className={`showroom-mono text-[10.5px] tabular-nums ${
                        moqReached ? "text-[#E8D6B0]" : "text-[#7A8391]"
                      }`}
                    >
                      {moqReached
                        ? t.moqReached
                        : fmtTemplate(t.moqRemaining, { rem: moqRemaining })}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5">
                    <span className="showroom-mono text-sm font-medium tracking-[-0.01em] text-[#F5F7FA] tabular-nums sm:text-[15px]">
                      {cartTotals.hasPrimary ? (
                        <>
                          Est. {currency.primary.code} {cartTotals.primaryFormatted}
                        </>
                      ) : (
                        <span className="font-sans text-xs font-normal text-[#A7B0BC]">
                          {t.priceOnRequest}
                        </span>
                      )}
                    </span>
                    <span className="text-[11px] font-medium text-[#E8D6B0] underline underline-offset-4">
                      {t.reviewList}
                    </span>
                  </div>
                </div>
              </button>

              <div className="flex shrink-0 items-center gap-1.5">
                {inquiryHref ? (
                  <a
                    href={inquiryHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackWhatsAppClick()}
                    aria-label={t.sendWhatsApp}
                    className="showroom-press showroom-lift inline-flex min-h-10 items-center gap-2 bg-[#E8D6B0] px-3.5 text-xs font-semibold whitespace-nowrap text-[#0B0D10] hover:bg-[#F2E5C9] sm:px-5 sm:text-sm"
                  >
                    <WhatsAppIcon className="size-4 shrink-0" />
                    <span className="sm:hidden">{t.whatsappShort}</span>
                    <span className="hidden sm:inline">{t.sendWhatsApp}</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={copyInquiry}
                    className="showroom-press showroom-lift inline-flex min-h-10 items-center gap-1.5 bg-[#E8D6B0] px-3.5 text-xs font-semibold whitespace-nowrap text-[#0B0D10] hover:bg-[#F2E5C9] sm:px-5 sm:text-sm"
                  >
                    {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                    <span aria-live="polite" className="sm:hidden">
                      {copied ? t.copiedShort : t.copyList}
                    </span>
                    <span aria-live="polite" className="hidden sm:inline">
                      {copied ? t.copied : t.copyListFull}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Product Detail Slide-Over Editorial Spec Sheet */}
      {detail && (
        <div
          className="showroom-backdrop-enter showroom-stone fixed inset-0 z-50 flex items-end justify-end bg-[#0B0D10]/75 backdrop-blur-[2px] sm:items-stretch"
          onClick={() => setDetail(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={detail.label}
            className="showroom-drawer-enter flex max-h-[92dvh] w-full flex-col overflow-hidden border-t border-black/15 bg-[#F4F2ED] text-[#0B0D10] sm:h-full sm:max-h-none sm:max-w-xl sm:border-t-0 sm:border-s"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Drawer Header */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-black/12 bg-[#F4F2ED] px-5 py-4">
              <div className="flex min-w-0 items-center gap-2.5 text-xs">
                <span className="showroom-mono shrink-0 font-medium text-[#0B0D10] tabular-nums">
                  {detail.label}
                </span>
                <span className="text-black/30" aria-hidden="true">
                  /
                </span>
                <span className="truncate text-[#525A66]">
                  {detail.categoryEn} · {detail.materialEn}
                </span>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setDetail(null)}
                className="showroom-press inline-flex size-9 shrink-0 items-center justify-center border border-black/40 text-[#0B0D10] hover:border-[#0B0D10] hover:bg-[#0B0D10] hover:text-[#F5F7FA]"
              >
                <X className="size-4" strokeWidth={1.75} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain">
              {/* Swipeable Image Stage */}
              <div
                className="relative touch-pan-y overflow-hidden border-b border-black/10 bg-white select-none"
                onTouchStart={handleDetailTouchStart}
                onTouchMove={handleDetailTouchMove}
                onTouchEnd={handleDetailTouchEnd}
                onTouchCancel={handleDetailTouchEnd}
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
                    src={imgSrc(share.token, detail.id, detailImgIndex, "full")}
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
                      onClick={() => stepDetailImage(-1)}
                      className="showroom-press absolute top-1/2 start-3 flex size-9 -translate-y-1/2 items-center justify-center border border-black/25 bg-white/95 text-[#0B0D10] hover:border-[#0B0D10] hover:bg-[#0B0D10] hover:text-[#F5F7FA]"
                    >
                      <ChevronLeft className="size-4 rtl:rotate-180" strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      aria-label="Next photo"
                      onClick={() => stepDetailImage(1)}
                      className="showroom-press absolute top-1/2 end-3 flex size-9 -translate-y-1/2 items-center justify-center border border-black/25 bg-white/95 text-[#0B0D10] hover:border-[#0B0D10] hover:bg-[#0B0D10] hover:text-[#F5F7FA]"
                    >
                      <ChevronRight className="size-4 rtl:rotate-180" strokeWidth={1.75} />
                    </button>
                    <span className="showroom-mono absolute end-3 bottom-3 bg-[#0B0D10]/85 px-2.5 py-0.5 text-[11px] font-medium text-[#F5F7FA] tabular-nums">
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
                        className={`size-14 shrink-0 overflow-hidden border bg-white p-1 transition-all ${
                          detailImgIndex === idx
                            ? "border-[#0B0D10] ring-1 ring-[#0B0D10]"
                            : "border-black/15 opacity-70 hover:opacity-100"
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

              {/* Specs & Interactive Color / Qty Controls */}
              <div className="space-y-5 p-5 sm:p-6">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="showroom-serif text-[1.85rem] leading-[1.08] tracking-[-0.006em] text-[#0B0D10] sm:text-[2.1rem]">
                      {detail.title && detail.title !== detail.label ? detail.title : detail.label}
                    </h2>
                    {detail.isBestSeller && (
                      <span className="showroom-mono bg-[#0B0D10] px-2 py-0.5 text-[10px] font-medium tracking-[0.08em] text-[#E8D6B0] uppercase">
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
                        {detail.variants
                          .filter((v) => v.weightKg)
                          .map((v) =>
                            detail.variants.length > 1
                              ? `${v.label}: ${v.weightKg} kg`
                              : `${v.weightKg} kg / pc`
                          )
                          .join(" · ")}
                      </dd>
                    </div>
                  )}
                </dl>

                {/* Interactive Color Preference Selector */}
                {detail.colors.length > 0 && (
                  <div>
                    <p className="showroom-mono text-[11px] tracking-[0.12em] text-[#525A66] uppercase">
                      {t.specColors}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        aria-pressed={detailColors.length === 0}
                        onClick={clearDetailColors}
                        className={`showroom-press border px-2.5 py-1 text-xs font-medium transition-colors ${
                          detailColors.length === 0
                            ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                            : "border-black/25 bg-white text-[#0B0D10] hover:border-[#0B0D10]"
                        }`}
                      >
                        {t.mixAllColors}
                      </button>
                      {detail.colors.map((c) => {
                        const active = detailColors.includes(c.key);
                        return (
                          <button
                            key={c.key}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleDetailColor(c.key)}
                            className={`showroom-press inline-flex items-center gap-1.5 border px-2.5 py-1 text-xs font-medium transition-colors ${
                              active
                                ? "border-[#0B0D10] bg-[#0B0D10] text-[#F5F7FA]"
                                : "border-black/25 bg-white text-[#0B0D10] hover:border-[#0B0D10]"
                            }`}
                          >
                            <span
                              className="size-2.5 border border-black/30"
                              style={{ backgroundColor: c.hex }}
                            />
                            <span>{c.en}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Wholesale Variant Selection with Quick Qty Chips */}
                <div className="space-y-2.5">
                  <p className="showroom-mono text-[11px] tracking-[0.12em] text-[#525A66] uppercase">
                    {t.wholesaleOptions}
                  </p>
                  {detail.variants.map((v) => {
                    const qty = Number(cart[variantKey(detail, v)]?.qty || 0);
                    return (
                      <div
                        key={v.index}
                        className="space-y-3 border border-black/12 bg-white p-3.5"
                      >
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
                              {v.primaryPrice
                                ? `${currency.primary.code} ${v.primaryPrice}`
                                : t.askPrice}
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
                                onClick={() => setCartQty(detail, v, q, true, detailColors)}
                                className={`showroom-press showroom-mono h-8 border px-2.5 text-xs font-medium tabular-nums ${
                                  qty === q
                                    ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                                    : "border-black/25 bg-[#F4F2ED] text-[#0B0D10] hover:border-[#0B0D10]"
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
                                  onClick={() => setCartQty(detail, v, -10, false, detailColors)}
                                  className="showroom-press h-9 border border-black/35 bg-[#F4F2ED] px-2.5 text-xs font-medium text-[#0B0D10] hover:border-[#0B0D10] hover:bg-white"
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
                                    setCartQty(
                                      detail,
                                      v,
                                      Number(e.target.value),
                                      true,
                                      detailColors
                                    )
                                  }
                                  className="showroom-mono h-9 w-18 border border-black/35 bg-white px-2 text-center text-sm font-medium text-[#0B0D10] tabular-nums outline-none focus:border-[#0B0D10]"
                                />
                                <button
                                  type="button"
                                  onClick={() => setCartQty(detail, v, 10, false, detailColors)}
                                  className="showroom-press h-9 bg-[#0B0D10] px-2.5 text-xs font-medium text-[#E8D6B0] hover:bg-[#191E27]"
                                >
                                  +10
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setCartQty(detail, v, starterQty, true, detailColors)
                                }
                                className="showroom-press showroom-lift h-9 bg-[#0B0D10] px-4 text-xs font-medium text-[#E8D6B0] hover:bg-[#191E27]"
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

            {/* Sticky Bottom Action Bar: Single-Style Direct Video/Stock WhatsApp Inquiry */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-black/12 bg-[#EAE6DE]/85 px-5 py-3.5">
              {whatsapp && (
                <a
                  href={buildSingleStyleWhatsAppHref(detail)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackWhatsAppClick([`${detail.label}:detail_direct`])}
                  className="showroom-press showroom-lift inline-flex h-11 flex-1 items-center justify-center gap-2 bg-[#0B0D10] px-4 text-xs font-semibold text-[#E8D6B0] hover:bg-[#191E27] sm:text-sm"
                >
                  <WhatsAppIcon className="size-4 shrink-0" />
                  <span>{t.askCasonStyle}</span>
                </a>
              )}
              {cartEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDetail(null);
                    setCartOpen(true);
                  }}
                  className="showroom-press inline-flex h-11 items-center justify-center gap-1.5 border border-black/40 bg-white px-3.5 text-xs font-semibold text-[#0B0D10] hover:border-[#0B0D10]"
                >
                  <ShoppingBag className="size-3.5" strokeWidth={1.75} />
                  <span>
                    {t.reviewList} ({cartEntries.length})
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Selection Cart / Rich Inquiry List Slide-Over Drawer */}
      {cartOpen && (
        <div
          className="showroom-backdrop-enter showroom-stone fixed inset-0 z-50 flex items-end justify-end bg-[#0B0D10]/75 backdrop-blur-[2px] sm:items-stretch"
          onClick={() => setCartOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.inquiryList}
            className="showroom-drawer-enter flex max-h-[92dvh] w-full flex-col overflow-hidden border-t border-black/15 bg-[#F4F2ED] text-[#0B0D10] sm:h-full sm:max-h-none sm:max-w-lg sm:border-t-0 sm:border-s"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header + Mixed MOQ Meter */}
            <div className="shrink-0 border-b border-black/12 bg-[#F4F2ED] px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="showroom-serif text-2xl leading-[1.1] text-[#0B0D10]">
                    {t.inquiryList}
                  </h2>
                  <p className="showroom-mono mt-1 text-[11px] text-[#525A66] tabular-nums">
                    {cartEntries.length}{" "}
                    {cartEntries.length === 1 ? t.styleSingular : t.stylePlural} ·{" "}
                    {totalPcs.toLocaleString("en-US")} {t.pcs} · #{share.shortCode}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={clearCart}
                    className="showroom-press px-2.5 py-1.5 text-xs font-medium text-[#525A66] hover:text-rose-700"
                  >
                    {t.clear}
                  </button>
                  <button
                    type="button"
                    aria-label="Close inquiry list"
                    onClick={() => setCartOpen(false)}
                    className="showroom-press inline-flex size-9 items-center justify-center border border-black/40 text-[#0B0D10] hover:border-[#0B0D10] hover:bg-[#0B0D10] hover:text-[#F5F7FA]"
                  >
                    <X className="size-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>

              {/* Mixed MOQ Progress Bar */}
              <div className="mt-3">
                <div className="showroom-mono flex items-center justify-between text-[11px] tabular-nums">
                  <span className="text-[#525A66]">
                    {fmtTemplate(t.moqProgress, { cur: totalPcs, target: moqTarget })}
                  </span>
                  <span className={moqReached ? "font-semibold text-[#0B0D10]" : "text-[#666B73]"}>
                    {moqReached
                      ? t.moqReached
                      : fmtTemplate(t.moqRemaining, { rem: moqRemaining })}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full bg-black/10">
                  <div
                    className="h-full bg-[#0B0D10] transition-[width] duration-300"
                    style={{ width: `${moqProgressPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Scrollable Line Items + Supply Mode / Cargo Inputs */}
            <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4">
              {cartEntries.map((item) => {
                const pUnit = parseFormattedPrice(item.primaryPrice);
                const linePrimary =
                  pUnit !== null
                    ? formatTotalAmount(pUnit * item.qty, primaryFractionDigits)
                    : "";
                return (
                  <div
                    key={item.key}
                    className="space-y-2 border border-black/12 bg-white p-3"
                  >
                    <div className="flex items-center gap-3">
                      <img
                        src={imgSrc(share.token, item.productId, 0, "thumb")}
                        alt={item.label}
                        draggable={false}
                        className="size-13 shrink-0 border border-black/10 bg-[#FAF9F7] object-contain"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="showroom-mono truncate text-sm font-medium text-[#0B0D10]">
                          #{item.orderCode}
                          {item.variantLabel && item.variantLabel !== "Standard"
                            ? ` · ${item.variantLabel}`
                            : ""}
                        </div>
                        <div className="showroom-mono text-[11px] text-[#525A66] tabular-nums">
                          {item.primaryPrice
                            ? `${currency.primary.code} ${item.primaryPrice}`
                            : t.askPrice}
                          {currency.secondary && item.secondaryPrice
                            ? ` / ${currency.secondary.code} ${item.secondaryPrice}`
                            : ""}
                        </div>
                        {linePrimary ? (
                          <div className="showroom-mono mt-0.5 text-[11px] font-medium text-[#0B0D10] tabular-nums">
                            {currency.primary.code} {linePrimary}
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
                          className="showroom-mono h-8 w-18 border border-black/35 bg-[#F4F2ED] px-2 text-center text-sm font-medium text-[#0B0D10] tabular-nums outline-none focus:border-[#0B0D10] focus:bg-white"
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
                          className="showroom-press p-1.5 text-[#666B73] hover:text-rose-700"
                        >
                          <Trash2 className="size-4" strokeWidth={1.6} />
                        </button>
                      </div>
                    </div>

                    {/* Inline Color Preference Picker */}
                    {item.availableColors && item.availableColors.length > 1 && (
                      <div className="flex flex-wrap items-center gap-1 border-t border-black/8 pt-2">
                        <button
                          type="button"
                          onClick={() => toggleCartItemColor(item.key, "__mix__")}
                          className={`showroom-press border px-2 py-0.5 text-[10px] font-medium ${
                            !item.colors?.length
                              ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                              : "border-black/20 bg-[#F4F2ED] text-[#525A66] hover:border-[#0B0D10]"
                          }`}
                        >
                          {t.mixAllColors}
                        </button>
                        {item.availableColors.map((c) => {
                          const active = item.colors?.includes(c.key);
                          return (
                            <button
                              key={c.key}
                              type="button"
                              onClick={() => toggleCartItemColor(item.key, c.key)}
                              className={`showroom-press inline-flex items-center gap-1 border px-2 py-0.5 text-[10px] font-medium ${
                                active
                                  ? "border-[#0B0D10] bg-[#0B0D10] text-[#F5F7FA]"
                                  : "border-black/20 bg-white text-[#525A66] hover:border-[#0B0D10]"
                              }`}
                            >
                              <span
                                className="size-2 border border-black/25"
                                style={{ backgroundColor: c.hex }}
                              />
                              <span>{c.en}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Supply Mode + Destination / Cargo Agent */}
              <div className="space-y-3 border border-black/12 bg-white p-3.5">
                <div>
                  <p className="showroom-mono text-[10.5px] tracking-[0.1em] text-[#525A66] uppercase">
                    {t.orderTypeLabel}
                  </p>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      aria-pressed={inquiryMeta.orderMode === "ready_stock"}
                      onClick={() => updateMeta({ orderMode: "ready_stock" })}
                      className={`showroom-press h-9 border px-2.5 text-xs font-medium ${
                        inquiryMeta.orderMode === "ready_stock"
                          ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                          : "border-black/25 bg-[#F4F2ED] text-[#0B0D10] hover:border-[#0B0D10]"
                      }`}
                    >
                      {t.modeReadyStock}
                    </button>
                    <button
                      type="button"
                      aria-pressed={inquiryMeta.orderMode === "oem"}
                      onClick={() => updateMeta({ orderMode: "oem" })}
                      className={`showroom-press h-9 border px-2.5 text-xs font-medium ${
                        inquiryMeta.orderMode === "oem"
                          ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                          : "border-black/25 bg-[#F4F2ED] text-[#0B0D10] hover:border-[#0B0D10]"
                      }`}
                    >
                      {t.modeOem}
                    </button>
                  </div>
                </div>

                <label className="block">
                  <span className="showroom-mono text-[10.5px] tracking-[0.1em] text-[#525A66] uppercase">
                    {t.destinationLabel}
                  </span>
                  <input
                    type="text"
                    value={inquiryMeta.destination}
                    onChange={(e) => updateMeta({ destination: e.target.value })}
                    placeholder={t.destinationPlaceholder}
                    className="mt-1.5 h-9 w-full border border-black/30 bg-[#F4F2ED] px-2.5 text-xs text-[#0B0D10] placeholder:text-[#666B73] outline-none focus:border-[#0B0D10] focus:bg-white"
                  />
                </label>
              </div>
            </div>

            {/* Sticky Totals + 3-Action Export Footer */}
            <div className="shrink-0 border-t border-black/12 bg-[#EAE6DE]/80 px-5 py-4">
              <div className="mb-3 space-y-1.5 border border-black/12 bg-white px-3.5 py-3">
                {cartTotals.hasPrimary && (
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-[#525A66]">{t.estTotalValue}</span>
                    <span className="showroom-mono text-base font-medium text-[#0B0D10] tabular-nums">
                      {currency.primary.code} {cartTotals.primaryFormatted}
                    </span>
                  </div>
                )}
                {currency.secondary && cartTotals.hasSecondary ? (
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[11px] text-[#666B73]">{t.secondaryRef}</span>
                    <span className="showroom-mono text-xs font-medium text-[#525A66] tabular-nums">
                      {currency.secondary.code} {cartTotals.secondaryFormatted}
                    </span>
                  </div>
                ) : null}

                {packingEstimate.hasAny && (
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-black/8 pt-1.5 text-[11px] text-[#525A66]">
                    <span className="inline-flex items-center gap-1">
                      <Package className="size-3 text-[#666B73]" strokeWidth={1.75} />
                      <span>{t.shippingRefLabel}</span>
                    </span>
                    <span className="showroom-mono tabular-nums text-[#0B0D10]">
                      {packingEstimate.weightKg > 0
                        ? `~${packingEstimate.weightKg.toFixed(1)} kg`
                        : ""}
                      {packingEstimate.weightKg > 0 && packingEstimate.cbm > 0 ? " · " : ""}
                      {packingEstimate.cbm > 0 ? `~${packingEstimate.cbm.toFixed(2)} CBM` : ""}
                    </span>
                  </div>
                )}

                <p className="border-t border-black/8 pt-1.5 text-[10.5px] text-[#666B73]">
                  {t.wholesaleDisclaimer}
                  {cartTotals.unpricedCount > 0
                    ? ` · +${cartTotals.unpricedCount} unpriced`
                    : ""}
                </p>
              </div>

              <div className="space-y-2">
                {inquiryHref && (
                  <a
                    href={inquiryHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackWhatsAppClick()}
                    className="showroom-press showroom-lift flex h-11 w-full items-center justify-center gap-2 bg-[#0B0D10] px-4 text-sm font-semibold text-[#E8D6B0] hover:bg-[#191E27]"
                  >
                    <WhatsAppIcon className="size-4 shrink-0" />
                    <span>{t.sendWhatsApp}</span>
                  </a>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={pngStatus === "exporting"}
                    onClick={handleExportPng}
                    className="showroom-press inline-flex h-10 items-center justify-center gap-1.5 border border-black/40 bg-white px-3 text-xs font-semibold text-[#0B0D10] hover:border-[#0B0D10] disabled:opacity-60"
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
                    onClick={copyInquiry}
                    className="showroom-press inline-flex h-10 items-center justify-center gap-1.5 border border-black/40 bg-white px-3 text-xs font-semibold text-[#0B0D10] hover:border-[#0B0D10]"
                  >
                    {copied ? (
                      <Check className="size-3.5 text-emerald-700" />
                    ) : (
                      <Copy className="size-3.5" strokeWidth={1.75} />
                    )}
                    <span aria-live="polite">{copied ? t.copied : t.copyList}</span>
                  </button>
                </div>
              </div>

              {copyManually && (
                <label className="mt-3 block text-xs font-medium text-[#525A66]" role="status">
                  Select and copy the list below.
                  <textarea
                    readOnly
                    value={inquiryText}
                    onFocus={(event) => event.currentTarget.select()}
                    className="showroom-mono mt-1.5 min-h-24 w-full border border-black/35 bg-white p-2 text-xs text-[#0B0D10]"
                  />
                </label>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Front-Loaded Real Factory Proof Modal */}
      <FactoryProofModal
        open={factoryModalOpen}
        onClose={() => setFactoryModalOpen(false)}
        t={t}
        brand={brand}
        factoryPhotoSrc={showroomAsset("factory")}
        whatsapp={whatsapp}
        onWhatsAppClick={() => trackWhatsAppClick(["factory_live_video_request"])}
      />
    </div>
  );
}
