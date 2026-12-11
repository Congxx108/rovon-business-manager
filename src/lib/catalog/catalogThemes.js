export const THEME_OPTIONS = [
  { key: "classic_handbag", label: "经典女包风" }
];

export const DEFAULT_THEME_BY_CATALOG = {
  handbag: "classic_handbag"
};

export const PDF_THEME_PRESETS = {
  classic_handbag: {
    productPageBackgroundColor: "#F7F4EF",
    productCardBackgroundColor: "#FFFFFF",
    productCardBorderColor: "#E5E7EB",
    rmbPriceColor: "#9A6A2F",
    usdPriceColor: "#6B7280",
    productNumberColor: "#8B6F47",
    headerTextColor: "#0F172A",
    headerDividerColor: "#D4AF37",
    showHeaderDivider: false
  }
};

export function getDefaultThemeKeyForCatalog(catalogKey = "handbag") {
  return DEFAULT_THEME_BY_CATALOG[catalogKey] || DEFAULT_THEME_BY_CATALOG.handbag;
}

export function normalizeThemeKey(themeKey, catalogKey = "handbag") {
  const normalized = String(themeKey || "").trim();
  return PDF_THEME_PRESETS[normalized] ? normalized : getDefaultThemeKeyForCatalog(catalogKey);
}

export function getPdfThemePreset(themeKey, catalogKey = "handbag") {
  return PDF_THEME_PRESETS[normalizeThemeKey(themeKey, catalogKey)] || PDF_THEME_PRESETS.classic_handbag;
}
