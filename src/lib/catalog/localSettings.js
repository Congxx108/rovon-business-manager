import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getPdfThemePreset, normalizeThemeKey } from "@/lib/catalog/catalogThemes";
import { normalizeClearanceCatalog } from '@/lib/catalog/clearanceCatalog';

import { catalogLocalRoot } from "./dataSource.js";

const settingsFile = () => path.join(catalogLocalRoot(), "catalog-settings.json");
const DEFAULT_CATALOG_KEY = "handbag";

export const DEFAULT_PDF_STYLE = {
  productPageBackgroundColor: "#F7F4EF",
  productCardBackgroundColor: "#FFFFFF",
  productCardBorderColor: "#E5E7EB",
  rmbPriceColor: "#9A6A2F",
  rmbPriceFontSize: 24,
  rmbPriceFontWeight: 700,
  rmbFontFamily: "Helvetica",
  rmbFontWeight: 700,
  usdPriceColor: "#6B7280",
  usdPriceFontSize: 12,
  usdFontFamily: "Helvetica",
  usdFontWeight: 400,
  showProductNumber: true,
  productNumberFontFamily: "Helvetica",
  productNumberFontSize: 10,
  productNumberColor: "#8B6F47",
  productNumberFontWeight: 600,
  headerTextColor: "#0F172A",
  headerDividerColor: "#D4AF37",
  showHeaderDivider: false,
  headerFontSize: 10,
  headerText: "CASON HANDBAG COLLECTION",
  footerTextColor: "#6B7280",
  fontFamily: "Helvetica"
};

export const DEFAULT_TEMPLATE_IMAGES = {
  cover: "/catalog-templates/cover.jpg",
  about: "/catalog-templates/about.jpg",
  backCover: "/catalog-templates/back-cover.jpg"
};

export const DEFAULT_SETTINGS = {
  catalogYear: "2026",
  themeKey: "classic_handbag",
  coverTitle: "2026 BAG COLLECTION",
  whatsapp: "",
  email: "",
  exchangeRate: 7.2,
  showUsd: true,
  templateImages: DEFAULT_TEMPLATE_IMAGES,
  pdfStyle: DEFAULT_PDF_STYLE
};

export async function readSettings(catalogKey = DEFAULT_CATALOG_KEY) {
  const settingsFile = getSettingsFile(catalogKey);

  try {
    const raw = await readFile(settingsFile, "utf8");
    const parsed = JSON.parse(raw || "{}");
    const normalized = normalizeSettingsForCatalog(parsed, catalogKey);
    if (JSON.stringify(parsed) !== JSON.stringify(normalized)) {
      await writeFile(settingsFile, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
    }
    return normalized;
  } catch (error) {
    if (error.code === "ENOENT") {
      if (normalizeCatalogKey(catalogKey) !== DEFAULT_CATALOG_KEY) {
        const fallbackSettings = await readSettings(DEFAULT_CATALOG_KEY);
        return normalizeSettingsForCatalog({
          ...fallbackSettings,
          themeKey: normalizeThemeKey("", normalizeCatalogKey(catalogKey)),
          pdfStyle: {}
        }, catalogKey);
      }

      await writeSettings(DEFAULT_SETTINGS, DEFAULT_CATALOG_KEY);
      return DEFAULT_SETTINGS;
    }
    throw error;
  }
}

export async function writeSettings(settings, catalogKey = DEFAULT_CATALOG_KEY) {
  const normalized = normalizeSettingsForCatalog(settings, catalogKey);
  await writeFile(getSettingsFile(catalogKey), `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  return normalized;
}

function getSettingsFile(catalogKey) {
  const normalizedCatalogKey = normalizeCatalogKey(catalogKey);
  if (normalizedCatalogKey === DEFAULT_CATALOG_KEY) return settingsFile();
  return path.join(catalogLocalRoot(), `catalog-settings.${normalizedCatalogKey}.json`);
}

export function normalizeCatalogKey(catalogKey) {
  return normalizeClearanceCatalog(catalogKey);
}

export function normalizeSettings(settings) {
  return normalizeSettingsForCatalog(settings, DEFAULT_CATALOG_KEY);
}

export function normalizeSettingsForCatalog(settings, catalogKey = DEFAULT_CATALOG_KEY) {
  const exchangeRate = Number(settings.exchangeRate);
  const catalogYear = String(settings.catalogYear || DEFAULT_SETTINGS.catalogYear).trim();
  const themeKey = normalizeThemeKey(settings.themeKey, normalizeCatalogKey(catalogKey));
  const pdfStyle = normalizePdfStyle(settings.pdfStyle || {}, themeKey);

  return {
    catalogYear,
    themeKey,
    coverTitle: String(settings.coverTitle || `${catalogYear} BAG COLLECTION`).trim(),
    whatsapp: String(settings.whatsapp || "").trim(),
    email: String(settings.email || "").trim(),
    exchangeRate: Number.isFinite(exchangeRate) && exchangeRate > 0
      ? Number(exchangeRate.toFixed(4))
      : DEFAULT_SETTINGS.exchangeRate,
    showUsd: typeof settings.showUsd === "boolean" ? settings.showUsd : settings.showUsd !== "false",
    templateImages: normalizeTemplateImages(settings.templateImages || {}),
    pdfStyle
  };
}

function normalizeTemplateImages(templateImages) {
  return {
    cover: normalizeTemplatePath(templateImages.cover, DEFAULT_TEMPLATE_IMAGES.cover),
    about: normalizeTemplatePath(templateImages.about, DEFAULT_TEMPLATE_IMAGES.about),
    backCover: normalizeTemplatePath(templateImages.backCover, DEFAULT_TEMPLATE_IMAGES.backCover)
  };
}

function normalizeTemplatePath(value, fallback) {
  const pathValue = String(value || "").trim();
  if (pathValue.startsWith("/catalog-templates/")) return pathValue;
  if (/^https:\/\/.+/i.test(pathValue)) return pathValue;
  return fallback;
}

function normalizePdfStyle(style, themeKey = DEFAULT_SETTINGS.themeKey) {
  const themeStyle = getPdfThemePreset(themeKey);

  return {
    ...themeStyle,
    productPageBackgroundColor: normalizeHexColor(
      style.productPageBackgroundColor,
      themeStyle.productPageBackgroundColor || DEFAULT_PDF_STYLE.productPageBackgroundColor
    ),
    productCardBackgroundColor: normalizeHexColor(
      style.productCardBackgroundColor,
      themeStyle.productCardBackgroundColor || DEFAULT_PDF_STYLE.productCardBackgroundColor
    ),
    productCardBorderColor: normalizeHexColor(
      style.productCardBorderColor,
      themeStyle.productCardBorderColor || DEFAULT_PDF_STYLE.productCardBorderColor
    ),
    rmbPriceColor: normalizeHexColor(style.rmbPriceColor, themeStyle.rmbPriceColor || DEFAULT_PDF_STYLE.rmbPriceColor),
    rmbPriceFontSize: normalizeNumber(style.rmbPriceFontSize, DEFAULT_PDF_STYLE.rmbPriceFontSize, 8, 40),
    rmbPriceFontWeight: normalizeFontWeight(style.rmbPriceFontWeight),
    rmbFontFamily: normalizePdfFontFamily(style.rmbFontFamily, DEFAULT_PDF_STYLE.rmbFontFamily),
    rmbFontWeight: normalizeFontWeight(style.rmbFontWeight ?? style.rmbPriceFontWeight, DEFAULT_PDF_STYLE.rmbFontWeight),
    usdPriceColor: normalizeHexColor(style.usdPriceColor, themeStyle.usdPriceColor || DEFAULT_PDF_STYLE.usdPriceColor),
    usdPriceFontSize: normalizeNumber(style.usdPriceFontSize, DEFAULT_PDF_STYLE.usdPriceFontSize, 6, 24),
    usdFontFamily: normalizePdfFontFamily(style.usdFontFamily, DEFAULT_PDF_STYLE.usdFontFamily),
    usdFontWeight: normalizeFontWeight(style.usdFontWeight, DEFAULT_PDF_STYLE.usdFontWeight),
    showProductNumber: typeof style.showProductNumber === "boolean"
      ? style.showProductNumber
      : style.showProductNumber !== "false",
    productNumberFontFamily: normalizePdfFontFamily(
      style.productNumberFontFamily,
      DEFAULT_PDF_STYLE.productNumberFontFamily
    ),
    productNumberFontSize: normalizeNumber(
      style.productNumberFontSize,
      DEFAULT_PDF_STYLE.productNumberFontSize,
      6,
      20
    ),
    productNumberColor: normalizeHexColor(
      style.productNumberColor,
      themeStyle.productNumberColor || DEFAULT_PDF_STYLE.productNumberColor
    ),
    productNumberFontWeight: normalizeFontWeight(
      style.productNumberFontWeight,
      DEFAULT_PDF_STYLE.productNumberFontWeight
    ),
    headerTextColor: normalizeHexColor(
      style.headerTextColor,
      themeStyle.headerTextColor || DEFAULT_PDF_STYLE.headerTextColor
    ),
    headerDividerColor: normalizeHexColor(
      style.headerDividerColor,
      themeStyle.headerDividerColor || DEFAULT_PDF_STYLE.headerDividerColor
    ),
    showHeaderDivider: typeof style.showHeaderDivider === "boolean"
      ? style.showHeaderDivider
      : themeStyle.showHeaderDivider === true,
    headerFontSize: normalizeNumber(style.headerFontSize, DEFAULT_PDF_STYLE.headerFontSize, 6, 24),
    headerText: String(style.headerText || DEFAULT_PDF_STYLE.headerText).trim(),
    footerTextColor: normalizeHexColor(style.footerTextColor, DEFAULT_PDF_STYLE.footerTextColor),
    fontFamily: normalizeFontFamily(style.fontFamily)
  };
}

function normalizeHexColor(value, fallback) {
  const color = String(value || "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color.toUpperCase() : fallback;
}

function normalizeNumber(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Number(number.toFixed(2))));
}

function normalizeFontWeight(value, fallback = 400) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  if (number >= 700) return 700;
  if (number >= 600) return 600;
  return 400;
}

function normalizeFontFamily(value) {
  const fontFamily = String(value || DEFAULT_PDF_STYLE.fontFamily).trim();
  return ["Helvetica", "Arial", "Times-Roman", "Courier"].includes(fontFamily)
    ? fontFamily
    : DEFAULT_PDF_STYLE.fontFamily;
}

function normalizePdfFontFamily(value, fallback) {
  const fontFamily = String(value || fallback).trim();
  return ["Helvetica", "Helvetica-Bold", "Times-Roman", "Times-Bold", "Courier", "Courier-Bold"].includes(fontFamily)
    ? fontFamily
    : fallback;
}
