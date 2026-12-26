"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowUpDown,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Globe,
  LayoutGrid,
  Play,
  Plus,
  Rows2,
  Search,
  ShieldCheck,
  ShoppingBag,
  Truck,
  Video,
  X,
} from "lucide-react";
import { FactoryProofModal } from "./FactoryProofModal";
import { exportShortlistPng } from "./shortlistImage";
import { WhatsAppColorIcon, WhatsAppIcon } from "./ShowroomIcons";
import { ProductDetailDrawer, SelectionCartDrawer } from "./ShowroomDrawers";
import {
  BrandWordmark,
  CatalogCardPhotos,
  QtyStepper,
  ShareBlockedView,
  SharePasswordGate,
  WatermarkOverlay,
} from "./ShowroomShared";
import {
  BRAND_SITE_URL,
  buildCartItem,
  buildPriceTiers,
  CART_CHANGE_EVENT,
  cartStorageKey,
  extractStoredInquiryCode,
  formatColorNames,
  formatTotalAmount,
  inferFractionDigits,
  metaStorageKey,
  parseFormattedPrice,
  productMinPrimaryPrice,
  QUICK_QTYS,
  readStorageRaw,
  reconcileStoredCart,
  variantKey,
  writeStoredCart,
  writeStoredMeta,
} from "./showroomUtils";
import {
  fmtTemplate,
  getShowroomDir,
  getShowroomStrings,
  SHOWROOM_LANGS,
} from "./showroomI18n";

export { ShareBlockedView, SharePasswordGate };

export default function ShareCatalogClient({ data }) {
  const { share, brand, currency, categories, materials, products, mediaBaseUrl = "" } = data;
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
  const [activeVariants, setActiveVariants] = useState({});
  const [hasFiltered, setHasFiltered] = useState(false);
  const [renderBatch, setRenderBatch] = useState({ key: "", count: 48 });
  const loadMoreRef = useRef(null);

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

  const inquiryCode = useMemo(() => extractStoredInquiryCode(rawCartJson), [rawCartJson]);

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
        p.materialEn.toLowerCase().includes(q) ||
        p.categoryEn.toLowerCase().includes(q) ||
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
    const isClearance = product.businessLine === "clearance";
    const maxStock = isClearance && Number.isInteger(product.stockQty) ? product.stockQty : null;
    if (maxStock === 0) return;
    const key = variantKey(product, variant);
    setCart((prev) => {
      const existing = prev[key];
      const rawNext = absolute ? Number(deltaOrValue) : Number(existing?.qty || 0) + deltaOrValue;
      const nextQty = maxStock !== null ? Math.min(maxStock, rawNext) : rawNext;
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

  // Always produce crisp, WhatsApp-scannable English inquiry text so Cason can quote immediately.
  function buildInquiryText() {
    const modeLabel = inquiryMeta.orderMode === "oem" ? "Custom Logo (OEM)" : "Ready Stock";
    const lines = [`Hi Cason, wholesale inquiry (*${modeLabel}*):`, ""];

    cartEntries.forEach((item) => {
      const variantPart =
        item.variantLabel && item.variantLabel !== "Standard" ? ` (${item.variantLabel})` : "";
      const colorPart =
        item.colors && item.colors.length ? ` · ${formatColorNames(item)}` : "";
      const pricePart = item.primaryPrice
        ? ` · ${currency.primary.code} ${item.primaryPrice}`
        : "";
      lines.push(`• *#${item.orderCode}*${variantPart} × ${item.qty} pcs${colorPart}${pricePart}`);
    });

    lines.push("");
    lines.push(
      `*Total: ${cartEntries.length} ${cartEntries.length === 1 ? "style" : "styles"} · ${totalPcs.toLocaleString("en-US")} pcs*`
    );

    if (cartTotals.hasPrimary) {
      const secondaryPart =
        currency.secondary && cartTotals.hasSecondary
          ? ` (${currency.secondary.code} ${cartTotals.secondaryFormatted})`
          : "";
      const unpricedPart =
        cartTotals.unpricedCount > 0 ? ` + ${cartTotals.unpricedCount} unpriced` : "";
      lines.push(
        `*Est. ${currency.primary.code} ${cartTotals.primaryFormatted}*${secondaryPart}${unpricedPart}`
      );
    }

    const packingParts = [];
    if (packingEstimate.weightKg > 0) packingParts.push(`~${packingEstimate.weightKg.toFixed(1)} kg`);
    if (packingEstimate.cbm > 0) packingParts.push(`~${packingEstimate.cbm.toFixed(2)} CBM`);
    packingParts.push("Excl. shipping");
    lines.push(packingParts.join(" · "));

    if (inquiryMeta.destination.trim()) {
      lines.push(`Dest: ${inquiryMeta.destination.trim()}`);
    }
    if (inquiryCode) {
      lines.push(`Inquiry: #${inquiryCode}`);
    }
    if (share.shortCode) {
      lines.push(`Ref: #${share.shortCode}`);
    }

    return lines.join("\n");
  }

  function submitInquirySnapshot() {
    if (!cartEntries.length) return;
    fetch(`/api/share/${encodeURIComponent(share.token)}/inquiry`, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(inquiryCode ? { shortCode: inquiryCode } : {}),
        orderMode: inquiryMeta.orderMode,
        destination: inquiryMeta.destination.trim(),
        ...(inquiryMeta.buyerName?.trim() ? { buyerName: inquiryMeta.buyerName.trim() } : {}),
        ...(inquiryMeta.buyerContact?.trim() ? { buyerContact: inquiryMeta.buyerContact.trim() } : {}),
        ...(brand.whatsappCode ? { waCode: brand.whatsappCode } : {}),
        items: cartEntries.slice(0, 100).map((item) => ({
          productId: item.productId,
          suffix: item.suffix || 0,
          variantIndex: item.variantIndex || 0,
          orderCode: item.orderCode,
          qty: item.qty,
          colors: item.colors || [],
        })),
      }),
    }).catch(() => {});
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
    submitInquirySnapshot();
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
    submitInquirySnapshot();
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
        mediaBaseUrl,
        inquiryCode,
      });
      setPngStatus(res === "cancelled" ? "idle" : "done");
      window.setTimeout(() => setPngStatus("idle"), 2600);
    } catch {
      setPngStatus("error");
      window.setTimeout(() => setPngStatus("idle"), 2600);
    }
  }

  function trackWhatsAppClick(extraItems) {
    if (!extraItems && cartEntries.length) {
      submitInquirySnapshot();
    }
    postEvent({
      eventType: "whatsapp_inquiry",
      items: extraItems || cartEntries.slice(0, 20).map((item) => `${item.orderCode}x${item.qty}`),
      ...(brand.whatsappCode ? { waCode: brand.whatsappCode } : {}),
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

  const filterSignature = `${search}|${activeCategory}|${activeMaterial}|${activePriceTier}|${selectedOnly}|${sortBy}|${viewMode}`;
  const visibleCount = renderBatch.key === filterSignature ? renderBatch.count : 48;
  const visibleProducts = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount]
  );
  const hasMoreProducts = visibleProducts.length < filtered.length;

  useEffect(() => {
    if (!hasMoreProducts) return;
    const node = loadMoreRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setRenderBatch((prev) => {
            const current = prev.key === filterSignature ? prev.count : 48;
            return { key: filterSignature, count: current + 48 };
          });
        }
      },
      { rootMargin: "600px 0px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMoreProducts, filterSignature]);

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
              <label className="relative inline-flex h-9 items-center rounded-lg border border-white/15 bg-[#12151B] px-2 text-[#A7B0BC] transition-colors hover:border-white/35 hover:text-[#F5F7FA] sm:h-10 sm:px-2.5">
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
                  className="showroom-press showroom-lift group inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E8D6B0]/50 bg-[#12151B]/90 px-2.5 text-xs font-medium text-[#F5F7FA] hover:border-[#E8D6B0] hover:bg-[#191E27] sm:h-10 sm:gap-2 sm:px-4 sm:text-[0.8125rem]"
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
                className="size-10 shrink-0 rounded-full border border-[#E8D6B0]/35 bg-[#12151B] object-cover sm:size-11"
              />
            ) : (
              <span
                aria-hidden="true"
                className="showroom-serif grid size-10 shrink-0 place-items-center rounded-full border border-[#E8D6B0]/40 bg-[#12151B] text-xl text-[#E8D6B0] sm:size-11"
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
                className="showroom-press showroom-lift inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-[#E8D6B0]/45 bg-[#12151B] px-3.5 text-xs font-medium text-[#E8D6B0] hover:border-[#E8D6B0] hover:bg-[#191E27]"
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
          <div className="mt-3 flex items-center justify-between gap-2.5 rounded-xl border border-white/[0.09] bg-[#12151B]/90 px-3 py-2 sm:px-4 sm:py-2.5">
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
              className="showroom-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-[#E8D6B0]/45 bg-[#0B0D10] px-3 text-[11px] font-medium whitespace-nowrap text-[#E8D6B0] hover:border-[#E8D6B0] hover:bg-[#191E27]"
            >
              <Play className="size-2.5 fill-current" />
              <span>{t.factoryProofBtn}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Band 2: Architectural Inset Warm-Stone Gallery */}
      <div className="bg-[#0B0D10] sm:px-4 sm:py-5 lg:px-6 lg:py-7">
        <div className="showroom-stone mx-auto max-w-[1360px] bg-[#F4F2ED] text-[#0B0D10] sm:rounded-2xl sm:overflow-x-clip">
          {/* Sticky Editorial Search, Sort, View-Switch & Filter Bar */}
          <header className="sticky top-0 z-20 border-b border-black/10 bg-[#F4F2ED]/95 backdrop-blur-md sm:rounded-t-2xl">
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
                    className="h-10 w-full rounded-lg border border-black/20 bg-white/95 pe-8 ps-9 text-base text-[#0B0D10] placeholder:text-[#666B73] outline-none transition-colors duration-200 focus:border-[#0B0D10] focus:bg-white sm:text-sm"
                  />
                  {search ? (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        setSearch("");
                        setHasFiltered(true);
                      }}
                      className="showroom-press absolute top-1/2 end-2 -translate-y-1/2 rounded-full p-1 text-[#666B73] hover:text-[#0B0D10]"
                    >
                      <X className="size-3.5" strokeWidth={1.75} />
                    </button>
                  ) : null}
                </label>

                {/* Sort Select (Desktop inline; mobile sits cleanly in count row so Search stays wide) */}
                <label className="relative hidden h-10 shrink-0 items-center rounded-lg border border-black/20 bg-white/95 px-2.5 text-xs text-[#0B0D10] transition-colors hover:border-[#0B0D10] sm:inline-flex">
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
                  className="inline-flex h-10 shrink-0 overflow-hidden rounded-lg border border-black/20 bg-white/95"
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
                    className={`showroom-press grid w-9 place-items-center border-s border-black/15 transition-colors ${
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
                <div className="showroom-no-scrollbar showroom-scroll-fade mt-2.5 flex items-center gap-1.5 overflow-x-auto pe-6 pb-0.5">
                  {cartEntries.length > 0 && (
                    <>
                      <button
                        type="button"
                        aria-pressed={selectedOnly}
                        onClick={() => {
                          setSelectedOnly((v) => !v);
                          setHasFiltered(true);
                        }}
                        className={`showroom-press showroom-mono shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium tabular-nums transition-colors duration-200 ${
                          selectedOnly
                            ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                            : "border-[#0B0D10]/30 bg-[#EAE6DE] text-[#0B0D10] hover:border-[#0B0D10]"
                        }`}
                      >
                        {t.selectedOnly} ({selectedProductIds.size})
                      </button>
                      <span className="mx-0.5 h-4 w-px shrink-0 bg-black/15" aria-hidden="true" />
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
                        className={`showroom-press shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors duration-200 ${
                          activeCategory === "all"
                            ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                            : "border-black/20 bg-white/75 text-[#0B0D10]/85 hover:border-[#0B0D10] hover:bg-white"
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
                          className={`showroom-press shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors duration-200 ${
                            activeCategory === cat.key
                              ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                              : "border-black/20 bg-white/75 text-[#0B0D10]/85 hover:border-[#0B0D10] hover:bg-white"
                          }`}
                        >
                          {cat.en}
                        </button>
                      ))}
                    </div>
                  )}

                  {categories.length > 1 && materials.length > 1 && (
                    <span className="mx-0.5 h-4 w-px shrink-0 bg-black/15" aria-hidden="true" />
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
                        className={`showroom-press shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors duration-200 ${
                          activeMaterial === "all"
                            ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                            : "border-black/20 bg-white/75 text-[#0B0D10]/85 hover:border-[#0B0D10] hover:bg-white"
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
                          className={`showroom-press shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors duration-200 ${
                            activeMaterial === mat.key
                              ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                              : "border-black/20 bg-white/75 text-[#0B0D10]/85 hover:border-[#0B0D10] hover:bg-white"
                          }`}
                        >
                          {mat.en}
                        </button>
                      ))}
                    </div>
                  )}

                  {priceTiers.length > 0 && (
                    <>
                      <span className="mx-0.5 h-4 w-px shrink-0 bg-black/15" aria-hidden="true" />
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
                          className={`showroom-press shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors duration-200 ${
                            activePriceTier === "all"
                              ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                              : "border-black/20 bg-white/75 text-[#0B0D10]/85 hover:border-[#0B0D10] hover:bg-white"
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
                            className={`showroom-press showroom-mono shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium tabular-nums transition-colors duration-200 ${
                              activePriceTier === tier.key
                                ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                                : "border-black/20 bg-white/75 text-[#0B0D10]/85 hover:border-[#0B0D10] hover:bg-white"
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
                <label className="inline-flex h-8 shrink-0 items-center rounded-lg border border-black/20 bg-white/95 px-2.5 text-[11px] text-[#0B0D10]">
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
              <div className="rounded-2xl border border-black/12 bg-white px-6 py-16 text-center">
                <p className="showroom-serif text-2xl text-[#0B0D10]">{t.noMatchTitle}</p>
                <p className="mt-2 text-xs text-[#525A66]">{t.noMatchBody}</p>
                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="showroom-press mt-5 inline-flex h-10 items-center rounded-lg border border-[#0B0D10] bg-[#0B0D10] px-5 text-xs font-medium text-[#E8D6B0] hover:bg-[#191E27]"
                  >
                    {t.showAllStyles}
                  </button>
                ) : null}
              </div>
            ) : viewMode === "large" ? (
              /* Editorial Large Single-Column / 2-Col Wide View */
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6">
                {visibleProducts.map((product) => {
                  const totalSelectedForProduct = product.variants.reduce(
                    (sum, v) => sum + Number(cart[variantKey(product, v)]?.qty || 0),
                    0
                  );
                  const singleStyleHref = buildSingleStyleWhatsAppHref(product);

                  return (
                    <article
                      key={product.id}
                      className="group grid grid-cols-1 overflow-hidden rounded-xl border border-black/10 bg-white shadow-[0_1px_2px_rgba(11,13,16,0.03)] transition-[border-color,box-shadow] duration-200 hover:border-black/25 hover:shadow-[0_8px_24px_rgba(11,13,16,0.06)] sm:grid-cols-[240px_minmax(0,1fr)]"
                    >
                      <CatalogCardPhotos
                        product={product}
                        token={share.token}
                        mediaBaseUrl={mediaBaseUrl}
                        selected={totalSelectedForProduct}
                        onOpen={openDetail}
                        bestSellerLabel={t.bestSeller}
                        large
                      />

                      <div className="flex flex-col border-t border-black/8 p-4 sm:border-s sm:border-t-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => openDetail(product)}
                            className="showroom-mono shrink-0 whitespace-nowrap text-left text-base font-semibold tracking-[-0.01em] text-[#0B0D10] decoration-black/40 underline-offset-4 group-hover:underline sm:text-lg"
                          >
                            {product.label}
                          </button>
                          <span className="max-w-full truncate rounded-md border border-black/10 bg-[#F4F2ED] px-2 py-0.5 text-[10.5px] font-medium text-[#525A66]">
                            {product.materialEn}
                          </span>
                          {product.businessLine === "clearance" && Number.isInteger(product.stockQty) ? (
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                                product.stockQty === 0
                                  ? "border-rose-200 bg-rose-50 text-rose-700"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-800"
                              }`}
                            >
                              {product.stockQty === 0 ? "Sold Out" : `In Stock: ${product.stockQty} pcs`}
                            </span>
                          ) : null}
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
                                className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-[#F4F2ED]/80 px-2 py-0.5 text-[10px] text-[#0B0D10]"
                              >
                                <span
                                  className="size-2 rounded-full border border-black/20"
                                  style={{ backgroundColor: c.hex }}
                                />
                                {c.en}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="mt-auto space-y-2.5 pt-3">
                          <div className="divide-y divide-black/8 border-t border-black/8">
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
                                          className={`showroom-press showroom-mono h-8 rounded-lg border px-2.5 text-[11px] font-medium tabular-nums ${
                                            inCart === q
                                              ? "border-[#0B0D10] bg-[#0B0D10] text-[#E8D6B0]"
                                              : "border-black/20 bg-[#F4F2ED] text-[#0B0D10] hover:border-[#0B0D10]"
                                          }`}
                                        >
                                          {q}
                                        </button>
                                      ))}
                                    </div>

                                    {inCart > 0 ? (
                                      <QtyStepper
                                        label={product.label}
                                        qty={inCart}
                                        pcsLabel={t.pcs}
                                        onStep={(delta) => setCartQty(product, v, delta)}
                                      />
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setCartQty(product, v, starterQty, true)}
                                        className="showroom-press inline-flex h-9 items-center gap-1 rounded-lg border border-[#0B0D10] bg-[#0B0D10] px-3.5 text-xs font-medium text-[#E8D6B0] hover:bg-[#191E27]"
                                      >
                                        <Plus className="size-3.5" strokeWidth={2} />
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
                {visibleProducts.map((product) => {
                  const rawActiveIdx = activeVariants[product.id] ?? 0;
                  const activeVariantIdx =
                    rawActiveIdx >= 0 && rawActiveIdx < product.variants.length ? rawActiveIdx : 0;
                  const activeVariant = product.variants[activeVariantIdx] || product.variants[0] || null;
                  const activeInCart = activeVariant
                    ? Number(cart[variantKey(product, activeVariant)]?.qty || 0)
                    : 0;
                  const totalSelectedForProduct = product.variants.reduce(
                    (sum, v) => sum + Number(cart[variantKey(product, v)]?.qty || 0),
                    0
                  );

                  return (
                    <article
                      key={product.id}
                      className="group flex flex-col overflow-hidden rounded-xl border border-black/10 bg-white shadow-[0_1px_2px_rgba(11,13,16,0.03)] transition-[border-color,transform,box-shadow] duration-200 hover:border-black/25 hover:shadow-[0_8px_24px_rgba(11,13,16,0.06)] motion-safe:hover:-translate-y-[2px]"
                    >
                      <CatalogCardPhotos
                        product={product}
                        token={share.token}
                        mediaBaseUrl={mediaBaseUrl}
                        selected={totalSelectedForProduct}
                        onOpen={openDetail}
                        bestSellerLabel={t.bestSeller}
                      />

                      {/* Balanced Editorial Card Body */}
                      <div className="flex flex-1 flex-col border-t border-black/8 px-2.5 py-2.5 sm:px-3.5 sm:py-3">
                        {/* 1. SKU on its own single line (never wrapped by long material names) */}
                        <button
                          type="button"
                          onClick={() => openDetail(product)}
                          className="showroom-mono block w-full truncate whitespace-nowrap text-start text-[14px] font-semibold tracking-[-0.01em] text-[#0B0D10] decoration-black/40 underline-offset-4 group-hover:underline sm:text-[15px]"
                        >
                          {product.label}
                        </button>

                        {/* 2. Material badge cleanly beneath SKU */}
                        <div className="mt-1">
                          <span className="inline-block max-w-full truncate rounded-md border border-black/10 bg-[#F4F2ED] px-1.5 py-0.5 text-[9.5px] font-medium text-[#525A66] sm:text-[10px]">
                            {product.materialEn}
                          </span>
                        </div>

                        {/* 3. Circular color swatches */}
                        {product.colors.length > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {product.colors.slice(0, 6).map((c) => (
                              <span
                                key={c.key}
                                title={c.en}
                                className="size-2.5 rounded-full border border-black/20"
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

                        {/* 4. Compact 2-variant pill switcher (keeps 1-variant and 2-variant cards aligned) */}
                        {product.variants.length > 1 && (
                          <div
                            role="tablist"
                            aria-label={`Select specification for ${product.label}`}
                            className={`mt-2.5 gap-0.5 rounded-full border border-black/10 bg-[#F4F2ED] p-0.5 ${
                              product.variants.length === 2 ? "grid grid-cols-2" : "flex flex-wrap"
                            }`}
                          >
                            {product.variants.map((v, idx) => {
                              const isActive = idx === activeVariantIdx;
                              const vQty = Number(cart[variantKey(product, v)]?.qty || 0);
                              return (
                                <button
                                  key={v.index}
                                  type="button"
                                  role="tab"
                                  aria-selected={isActive}
                                  onClick={() =>
                                    setActiveVariants((prev) => ({ ...prev, [product.id]: idx }))
                                  }
                                  className={`showroom-press flex h-6 min-w-0 items-center justify-center gap-1 rounded-full px-1.5 text-[10.5px] font-medium transition-colors ${
                                    isActive
                                      ? "bg-[#0B0D10] text-[#E8D6B0] shadow-xs"
                                      : "text-[#525A66] hover:text-[#0B0D10]"
                                  }`}
                                >
                                  <span className="truncate">{v.label}</span>
                                  {vQty > 0 && (
                                    <span
                                      className={`showroom-mono shrink-0 text-[9.5px] tabular-nums ${
                                        isActive ? "text-[#F5F7FA]/85" : "font-semibold text-[#0B0D10]"
                                      }`}
                                    >
                                      ·{vQty}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* 5. Dimensions + Price + Action (separated lines so dimensions never collide with price) */}
                        <div className="mt-auto pt-2.5">
                          {activeVariant ? (
                            <div className="border-t border-black/8 pt-2">
                              {activeVariant.l && activeVariant.h && activeVariant.w ? (
                                <div className="showroom-mono truncate text-[10.5px] leading-4 text-[#666B73] tabular-nums sm:text-[11px]">
                                  {activeVariant.l}×{activeVariant.h}×{activeVariant.w} cm
                                </div>
                              ) : null}

                              <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-1.5 gap-y-0.5 tabular-nums">
                                <span className="text-[14.5px] font-semibold tracking-[-0.01em] text-[#0B0D10] sm:text-[15.5px]">
                                  {activeVariant.primaryPrice
                                    ? `${currency.primary.code} ${activeVariant.primaryPrice}`
                                    : t.askPrice}
                                </span>
                                {currency.secondary && activeVariant.secondaryPrice ? (
                                  <span className="showroom-mono text-[10px] text-[#666B73] sm:text-[10.5px]">
                                    {currency.secondary.code} {activeVariant.secondaryPrice}
                                  </span>
                                ) : null}
                              </div>

                              <div className="mt-2">
                                {activeInCart > 0 ? (
                                  <QtyStepper
                                    label={product.label}
                                    qty={activeInCart}
                                    pcsLabel={t.pcs}
                                    onStep={(delta) => setCartQty(product, activeVariant, delta)}
                                    fullWidth
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setCartQty(product, activeVariant, starterQty, true)}
                                    className="showroom-press inline-flex h-9 w-full items-center justify-center gap-1 rounded-lg border border-black/25 bg-transparent px-2 text-xs font-medium text-[#0B0D10] hover:border-[#0B0D10] hover:bg-[#0B0D10] hover:text-[#E8D6B0]"
                                  >
                                    <Plus className="size-3.5" strokeWidth={1.75} />
                                    <span>{t.selectBtn}</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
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
            {hasMoreProducts && (
              <div ref={loadMoreRef} className="mt-6 flex justify-center">
                <button
                  type="button"
                  onClick={() =>
                    setRenderBatch((prev) => {
                      const current = prev.key === filterSignature ? prev.count : 48;
                      return { key: filterSignature, count: current + 48 };
                    })
                  }
                  className="showroom-press showroom-mono inline-flex h-10 items-center gap-2 rounded-full border border-black/20 bg-white px-5 text-xs font-medium text-[#0B0D10] hover:border-[#0B0D10]"
                >
                  <span>
                    {visibleProducts.length} / {filtered.length}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>+48</span>
                </button>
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
                className="grid size-8 shrink-0 place-items-center rounded-full border border-white/20 text-[#E8D6B0] transition-transform duration-200 group-open:rotate-45"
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
                <div className="overflow-hidden rounded-xl border border-white/10 bg-[#12151B]">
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
          <div className="pointer-events-auto mx-auto max-w-4xl overflow-hidden rounded-2xl border border-[#E8D6B0]/30 bg-[#0B0D10]/96 text-[#F5F7FA] shadow-[0_18px_48px_rgba(0,0,0,0.48)] backdrop-blur-md">
            {/* 2.5px Live Mixed-MOQ Progress Track */}
            <div className="h-[2.5px] w-full bg-white/10">
              <div
                className="h-full bg-[#E8D6B0] transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{ width: `${moqProgressPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2.5 px-3 py-2.5 sm:gap-4 sm:px-5 sm:py-3">
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-start sm:gap-3"
              >
                <span className="relative flex size-10 shrink-0 items-center justify-center rounded-xl border border-[#E8D6B0]/35 bg-[#12151B] text-[#E8D6B0]">
                  <ShoppingBag className="size-4" strokeWidth={1.6} />
                  <span className="showroom-mono absolute -top-1.5 -end-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#E8D6B0] px-1 text-[10px] font-semibold text-[#0B0D10] tabular-nums">
                    {cartEntries.length}
                  </span>
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 overflow-hidden">
                    <span className="showroom-mono shrink-0 text-[11px] text-[#A7B0BC] tabular-nums sm:text-xs">
                      {cartEntries.length}{" "}
                      {cartEntries.length === 1 ? t.styleSingular : t.stylePlural} ·{" "}
                      {totalPcs.toLocaleString("en-US")} {t.pcs}
                    </span>
                    <span
                      className={`showroom-mono truncate text-[10px] tabular-nums sm:text-[10.5px] ${
                        moqReached ? "text-[#E8D6B0]" : "text-[#7A8391]"
                      }`}
                    >
                      ·{" "}
                      {moqReached
                        ? t.moqReached
                        : fmtTemplate(t.moqRemaining, { rem: moqRemaining })}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-2">
                    <span className="showroom-mono truncate text-sm font-medium tracking-[-0.01em] text-[#F5F7FA] tabular-nums sm:text-[15px]">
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
                    <span className="shrink-0 text-[11px] font-medium whitespace-nowrap text-[#E8D6B0] underline underline-offset-4">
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
                    className="showroom-press showroom-lift inline-flex h-10 items-center gap-2 rounded-xl bg-[#E8D6B0] px-3.5 text-xs font-semibold whitespace-nowrap text-[#0B0D10] hover:bg-[#F2E5C9] sm:px-5 sm:text-sm"
                  >
                    <WhatsAppIcon className="size-4 shrink-0" />
                    <span className="sm:hidden">{t.whatsappShort}</span>
                    <span className="hidden sm:inline">{t.sendWhatsApp}</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={copyInquiry}
                    className="showroom-press showroom-lift inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#E8D6B0] px-3.5 text-xs font-semibold whitespace-nowrap text-[#0B0D10] hover:bg-[#F2E5C9] sm:px-5 sm:text-sm"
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

      <ProductDetailDrawer
        detail={detail}
        share={share}
        mediaBaseUrl={mediaBaseUrl}
        currency={currency}
        t={t}
        detailImgIndex={detailImgIndex}
        setDetailImgIndex={setDetailImgIndex}
        detailColors={detailColors}
        swipeOffset={swipeOffset}
        cart={cart}
        cartEntriesCount={cartEntries.length}
        starterQty={starterQty}
        whatsapp={whatsapp}
        onClose={() => setDetail(null)}
        onOpenCart={() => {
          setDetail(null);
          setCartOpen(true);
        }}
        onStepImage={stepDetailImage}
        onTouchStart={handleDetailTouchStart}
        onTouchMove={handleDetailTouchMove}
        onTouchEnd={handleDetailTouchEnd}
        onClearColors={clearDetailColors}
        onToggleColor={toggleDetailColor}
        onSetCartQty={setCartQty}
        buildSingleStyleWhatsAppHref={buildSingleStyleWhatsAppHref}
        onTrackWhatsApp={trackWhatsAppClick}
      />

      <SelectionCartDrawer
        open={cartOpen}
        share={share}
        mediaBaseUrl={mediaBaseUrl}
        currency={currency}
        t={t}
        cartEntries={cartEntries}
        totalPcs={totalPcs}
        moqTarget={moqTarget}
        moqReached={moqReached}
        moqRemaining={moqRemaining}
        moqProgressPct={moqProgressPct}
        primaryFractionDigits={primaryFractionDigits}
        cartTotals={cartTotals}
        packingEstimate={packingEstimate}
        inquiryMeta={inquiryMeta}
        inquiryHref={inquiryHref}
        inquiryText={inquiryText}
        pngStatus={pngStatus}
        copied={copied}
        copyManually={copyManually}
        onClose={() => setCartOpen(false)}
        onClearCart={clearCart}
        onSetCart={setCart}
        onToggleItemColor={toggleCartItemColor}
        onUpdateMeta={updateMeta}
        onTrackWhatsApp={trackWhatsAppClick}
        onExportPng={handleExportPng}
        onCopyInquiry={copyInquiry}
      />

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
