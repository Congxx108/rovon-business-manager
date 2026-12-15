export const WATERMARK_TILES = Array.from({ length: 12 }, (_, i) => i);
export const CART_CHANGE_EVENT = "rovon-share-cart-change";
export const BRAND_SITE_URL = "https://rovonglobal.com";
export const QUICK_QTYS = [20, 50, 100];
const INQUIRY_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const INQUIRY_CODE_RE = /^INQ-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4,6}$/;

export function createClientInquiryCode(length = 4) {
  let suffix = "";
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      suffix += INQUIRY_CODE_ALPHABET[bytes[i] % INQUIRY_CODE_ALPHABET.length];
    }
  } else {
    for (let i = 0; i < length; i++) {
      suffix += INQUIRY_CODE_ALPHABET[Math.floor(Math.random() * INQUIRY_CODE_ALPHABET.length)];
    }
  }
  return `INQ-${suffix}`;
}

export function extractStoredInquiryCode(rawCartJson) {
  if (!rawCartJson) return "";
  try {
    const parsed = JSON.parse(rawCartJson);
    const code = typeof parsed?._code === "string" ? parsed._code.trim().toUpperCase() : "";
    return INQUIRY_CODE_RE.test(code) ? code : "";
  } catch {
    return "";
  }
}

export function cartStorageKey(shortCode, token) {
  const scope = String(shortCode || token || "default").trim().toUpperCase();
  return `rovon_share_cart_v1:${scope}`;
}

export function metaStorageKey(shortCode, token) {
  const scope = String(shortCode || token || "default").trim().toUpperCase();
  return `rovon_share_meta_v1:${scope}`;
}

export function readStorageRaw(key) {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

export function writeStoredCart(key, nextCart) {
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
      if (!Object.keys(compact).length) {
        window.localStorage.removeItem(key);
      } else {
        compact._code = createClientInquiryCode(4);
        window.localStorage.setItem(key, JSON.stringify(compact));
      }
    }
    window.dispatchEvent(new Event(CART_CHANGE_EVENT));
  } catch {}
}

export function writeStoredMeta(key, meta) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(meta));
    window.dispatchEvent(new Event(CART_CHANGE_EVENT));
  } catch {}
}

export function parseFormattedPrice(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  const cleaned = String(raw).replace(/,/g, "").trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function inferFractionDigits(priceStrings) {
  let maxDigits = 0;
  for (const raw of priceStrings) {
    if (typeof raw !== "string" || !raw.includes(".")) continue;
    const decimals = raw.split(".")[1]?.length ?? 2;
    if (decimals > maxDigits) maxDigits = decimals;
  }
  return maxDigits > 0 ? Math.min(maxDigits, 2) : 0;
}

export function formatTotalAmount(value, fractionDigits) {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

export function productMinPrimaryPrice(product) {
  let min = Infinity;
  for (const v of product.variants || []) {
    const val = parseFormattedPrice(v.primaryPrice);
    if (val !== null && val < min) min = val;
  }
  return Number.isFinite(min) ? min : null;
}

export function buildPriceTiers(products, currencySymbolOrCode) {
  const prices = products
    .map(productMinPrimaryPrice)
    .filter((v) => v !== null)
    .sort((a, b) => a - b);
  if (prices.length < 4) return [];
  const min = prices[0];
  const max = prices[prices.length - 1];
  if (max - min < 1) return [];
  const t1Raw = prices[Math.floor(prices.length / 3)];
  const t2Raw = prices[Math.floor((prices.length * 2) / 3)];
  if (t1Raw >= t2Raw) return [];
  const roundClean = (n) => (n >= 100 ? Math.round(n / 10) * 10 : n >= 20 ? Math.round(n / 5) * 5 : Math.round(n));
  const b1 = roundClean(t1Raw);
  const b2 = roundClean(t2Raw);
  if (b1 <= min || b2 <= b1 || b2 >= max) return [];
  const unit = currencySymbolOrCode || "";
  return [
    { key: "low", label: `≤ ${unit}${b1}`, min: 0, max: b1 },
    { key: "mid", label: `${unit}${b1}–${b2}`, min: b1, max: b2 },
    { key: "high", label: `${unit}${b2}+`, min: b2, max: Infinity },
  ];
}

export function imgSrc(token, productOrId, index = 0, size = "thumb", mediaBaseUrl = "") {
  const isObj = productOrId && typeof productOrId === "object";
  const productId = isObj ? productOrId.id || productOrId.productId : productOrId;
  const stem = isObj
    ? (Array.isArray(productOrId.imageKeys) ? productOrId.imageKeys[index] : (index === 0 ? productOrId.imageKey : null))
    : null;
  if (mediaBaseUrl && stem) {
    return `${mediaBaseUrl}/${stem}${size === "full" ? "_f.jpg" : "_t.jpg"}`;
  }
  return `/api/share/${encodeURIComponent(token)}/image?pid=${encodeURIComponent(productId)}&i=${index}&size=${size}`;
}

export function variantKey(product, variant) {
  return `${product.id}::${variant.orderCode || variant.index}`;
}

export function buildCartItem(product, variant, qty, colors = []) {
  const validColorKeys = new Set((product.colors || []).map((c) => c.key));
  const cleanColors = Array.isArray(colors) ? colors.filter((k) => validColorKeys.has(k)) : [];
  return {
    key: variantKey(product, variant),
    productId: product.id,
    imageKey: Array.isArray(product.imageKeys) ? product.imageKeys[0] || "" : "",
    suffix: Number(variant.suffix || 0),
    variantIndex: Number(variant.index || 0),
    label: product.label,
    orderCode: variant.orderCode || product.label,
    variantLabel: variant.label,
    categoryEn: product.categoryEn,
    materialEn: product.materialEn,
    primaryPrice: variant.primaryPrice,
    secondaryPrice: variant.secondaryPrice,
    l: variant.l,
    h: variant.h,
    w: variant.w,
    weightKg: variant.weightKg,
    availableColors: product.colors || [],
    colors: cleanColors,
    qty: Math.min(999999, Math.round(qty)),
  };
}

export function reconcileStoredCart(parsed, products) {
  if (!parsed || typeof parsed !== "object") return {};
  const next = {};
  for (const product of products) {
    for (const variant of product.variants || []) {
      const key = variantKey(product, variant);
      const raw = parsed[key];
      const qty = typeof raw === "number" ? raw : Number(raw?.qty || 0);
      if (Number.isFinite(qty) && qty > 0) {
        const colors = Array.isArray(raw?.colors) ? raw.colors : [];
        next[key] = buildCartItem(product, variant, qty, colors);
      }
    }
  }
  return next;
}

export function formatColorNames(item, mixLabel = "Mix all colors") {
  if (!item.colors?.length) return mixLabel;
  const byKey = new Map((item.availableColors || []).map((c) => [c.key, c.en]));
  const names = item.colors.map((k) => byKey.get(k) || k).filter(Boolean);
  return names.length ? names.join(", ") : mixLabel;
}
