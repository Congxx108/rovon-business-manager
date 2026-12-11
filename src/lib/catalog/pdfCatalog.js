import { catalogAssetUrl } from "./catalogAssetUrl.js";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { getPdfThemePreset, normalizeThemeKey } from "@/lib/catalog/catalogThemes";

const A4 = { width: 595.28, height: 841.89 };
const PRODUCTS_PER_PAGE = 6;
const TEMPLATE_PATHS = {
  cover: "/catalog-templates/cover.jpg",
  about: "/catalog-templates/about.jpg",
  backCover: "/catalog-templates/back-cover.jpg"
};
const DEFAULT_PDF_STYLE = {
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
const COLORS = {
  navy: rgb(0.059, 0.09, 0.165),
  gold: rgb(0.788, 0.635, 0.153),
  gray: rgb(0.898, 0.906, 0.922),
  textGray: rgb(0.42, 0.45, 0.5),
  warmBg: rgb(0.969, 0.957, 0.937),
  cardBg: rgb(1, 1, 1),
  imageBg: rgb(1, 1, 1)
};

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function loadImage(url) {
  const response = await fetch(catalogAssetUrl(url));
  if (!response.ok) throw new Error(`Image could not be loaded: ${url}`);
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);

  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Image loading failed."));
      image.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function createJpegFromImageUrl(url, options = {}) {
  const image = await loadImage(url);
  const maxSide = options.maxSide || 2200;
  const quality = options.quality || 0.94;
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return {
    bytes: dataUrlToBytes(canvas.toDataURL("image/jpeg", quality)),
    width,
    height
  };
}

async function createFramedJpegFromImageUrl(url, targetAspectRatio) {
  const image = await loadImage(url);
  const canvasWidth = 1200;
  const canvasHeight = Math.max(1, Math.round(canvasWidth / targetAspectRatio));
  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const context = canvas.getContext("2d");
  const framePadding = 18;
  const maxWidth = canvasWidth - framePadding * 2;
  const maxHeight = canvasHeight - framePadding * 2;
  const fittedImage = fitContain(image.naturalWidth, image.naturalHeight, maxWidth, maxHeight);

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvasWidth, canvasHeight);
  context.drawImage(
    image,
    (canvasWidth - fittedImage.width) / 2,
    (canvasHeight - fittedImage.height) / 2,
    fittedImage.width,
    fittedImage.height
  );

  return dataUrlToBytes(canvas.toDataURL("image/jpeg", 0.95));
}

function dataUrlToBytes(dataUrl) {
  const base64 = dataUrl.split(",")[1];
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function fitContain(sourceWidth, sourceHeight, targetWidth, targetHeight) {
  const scale = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight);
  return { width: sourceWidth * scale, height: sourceHeight * scale };
}

function fitCover(sourceWidth, sourceHeight, targetWidth, targetHeight) {
  const scale = Math.max(targetWidth / sourceWidth, targetHeight / sourceHeight);
  return { width: sourceWidth * scale, height: sourceHeight * scale };
}

function getMainImage(product) {
  return product.images?.[0]?.url || product.image || "";
}

function formatRmb(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0";
  return Number.isInteger(number) ? String(number) : number.toFixed(2);
}

function formatUsd(priceRmb, exchangeRate) {
  const rmb = Number(priceRmb);
  const rate = Number(exchangeRate);
  if (!Number.isFinite(rmb) || !Number.isFinite(rate) || rate <= 0) return "0.0";
  return (rmb / rate).toFixed(1);
}

function getManualOrder(product) {
  const number = Number(product.manualOrder);
  if (!Number.isFinite(number) || number <= 0) return null;
  return Math.trunc(number);
}

function hexToRgb(hexColor, fallback = "#000000") {
  const hex = /^#[0-9a-fA-F]{6}$/.test(String(hexColor || ""))
    ? String(hexColor)
    : fallback;
  const red = Number.parseInt(hex.slice(1, 3), 16) / 255;
  const green = Number.parseInt(hex.slice(3, 5), 16) / 255;
  const blue = Number.parseInt(hex.slice(5, 7), 16) / 255;
  return rgb(red, green, blue);
}

function getPdfStyle(settings) {
  const themeKey = normalizeThemeKey(settings.themeKey, settings.catalogKey);
  const themeStyle = getPdfThemePreset(themeKey, settings.catalogKey);
  const style = settings.pdfStyle || {};
  return {
    ...DEFAULT_PDF_STYLE,
    ...themeStyle,
    ...style,
    themeKey,
    rmbPriceFontSize: getNumber(style.rmbPriceFontSize, DEFAULT_PDF_STYLE.rmbPriceFontSize),
    rmbPriceFontWeight: getFontWeight(style.rmbPriceFontWeight, DEFAULT_PDF_STYLE.rmbPriceFontWeight),
    rmbFontFamily: getPdfFontFamily(style.rmbFontFamily, DEFAULT_PDF_STYLE.rmbFontFamily),
    rmbFontWeight: getFontWeight(
      style.rmbFontWeight ?? style.rmbPriceFontWeight,
      DEFAULT_PDF_STYLE.rmbFontWeight
    ),
    usdPriceFontSize: getNumber(style.usdPriceFontSize, DEFAULT_PDF_STYLE.usdPriceFontSize),
    usdFontFamily: getPdfFontFamily(style.usdFontFamily, DEFAULT_PDF_STYLE.usdFontFamily),
    usdFontWeight: getFontWeight(style.usdFontWeight, DEFAULT_PDF_STYLE.usdFontWeight),
    showProductNumber: style.showProductNumber !== false,
    productNumberFontFamily: getPdfFontFamily(
      style.productNumberFontFamily,
      DEFAULT_PDF_STYLE.productNumberFontFamily
    ),
    productNumberFontSize: getNumber(style.productNumberFontSize, DEFAULT_PDF_STYLE.productNumberFontSize),
    productNumberFontWeight: getFontWeight(
      style.productNumberFontWeight,
      DEFAULT_PDF_STYLE.productNumberFontWeight
    ),
    headerFontSize: getNumber(style.headerFontSize, DEFAULT_PDF_STYLE.headerFontSize),
    headerDividerColor: style.headerDividerColor || themeStyle.headerDividerColor || DEFAULT_PDF_STYLE.headerDividerColor,
    showHeaderDivider: typeof style.showHeaderDivider === "boolean"
      ? style.showHeaderDivider
      : themeStyle.showHeaderDivider === true,
    headerText: String(style.headerText || DEFAULT_PDF_STYLE.headerText).trim()
  };
}

function getNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function getFontWeight(value, fallback = 400) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  if (number >= 700) return 700;
  if (number >= 600) return 600;
  return 400;
}

function getPdfFontFamily(value, fallback) {
  const fontFamily = String(value || fallback).trim();
  return ["Helvetica", "Helvetica-Bold", "Times-Roman", "Times-Bold", "Courier", "Courier-Bold"].includes(fontFamily)
    ? fontFamily
    : fallback;
}

function getTemplatePaths(settings) {
  return {
    cover: settings.templateImages?.cover || TEMPLATE_PATHS.cover,
    about: settings.templateImages?.about || TEMPLATE_PATHS.about,
    backCover: settings.templateImages?.backCover || TEMPLATE_PATHS.backCover
  };
}

function getFontNames(fontFamily) {
  if (fontFamily === "Times-Roman") {
    return { regular: StandardFonts.TimesRoman, bold: StandardFonts.TimesRomanBold };
  }

  if (fontFamily === "Courier") {
    return { regular: StandardFonts.Courier, bold: StandardFonts.CourierBold };
  }

  return { regular: StandardFonts.Helvetica, bold: StandardFonts.HelveticaBold };
}

function getBoldFontFamily(fontFamily) {
  if (fontFamily === "Times-Roman") return "Times-Bold";
  if (fontFamily === "Courier") return "Courier-Bold";
  if (fontFamily === "Arial") return "Helvetica-Bold";
  if (fontFamily === "Helvetica") return "Helvetica-Bold";
  return fontFamily;
}

function getTextFont(fonts, fontFamily, fontWeight) {
  const selectedFamily = fontWeight >= 600 ? getBoldFontFamily(fontFamily) : fontFamily;
  return fonts.byName[selectedFamily] || fonts.regular;
}

function formatProductNumber(value) {
  return String(value).padStart(3, "0");
}

function roundedRectPath(x, y, width, height, radius) {
  const right = x + width;
  const top = y + height;
  return [
    `M ${x + radius} ${y}`,
    `L ${right - radius} ${y}`,
    `Q ${right} ${y} ${right} ${y + radius}`,
    `L ${right} ${top - radius}`,
    `Q ${right} ${top} ${right - radius} ${top}`,
    `L ${x + radius} ${top}`,
    `Q ${x} ${top} ${x} ${top - radius}`,
    `L ${x} ${y + radius}`,
    `Q ${x} ${y} ${x + radius} ${y}`,
    "Z"
  ].join(" ");
}

function drawBackground(page, color = COLORS.warmBg) {
  page.drawRectangle({ x: 0, y: 0, width: A4.width, height: A4.height, color });
}

async function drawImageContain(page, pdfDoc, imageUrl, box, options = {}) {
  if (!imageUrl) return false;

  try {
    const productImage = await createJpegFromImageUrl(imageUrl);
    const embeddedImage = await pdfDoc.embedJpg(productImage.bytes);
    const fittedImage = fitContain(productImage.width, productImage.height, box.width, box.height);

    page.drawImage(embeddedImage, {
      x: box.x + (box.width - fittedImage.width) / 2,
      y: box.y + (box.height - fittedImage.height) / 2,
      width: fittedImage.width,
      height: fittedImage.height,
      opacity: options.opacity ?? 1
    });
    return true;
  } catch {
    return false;
  }
}

async function drawImageCover(page, pdfDoc, imageUrl, box, options = {}) {
  if (!imageUrl) return false;

  try {
    const image = await createJpegFromImageUrl(imageUrl, { maxSide: 2600, quality: 0.96 });
    const embeddedImage = await pdfDoc.embedJpg(image.bytes);
    const fittedImage = fitCover(image.width, image.height, box.width, box.height);

    page.drawImage(embeddedImage, {
      x: box.x + (box.width - fittedImage.width) / 2,
      y: box.y + (box.height - fittedImage.height) / 2,
      width: fittedImage.width,
      height: fittedImage.height,
      opacity: options.opacity ?? 1
    });
    return true;
  } catch {
    return false;
  }
}

async function drawImageInUniformFrame(page, pdfDoc, imageUrl, box) {
  if (!imageUrl) return false;

  try {
    const bytes = await createFramedJpegFromImageUrl(imageUrl, box.width / box.height);
    const embeddedImage = await pdfDoc.embedJpg(bytes);

    page.drawImage(embeddedImage, {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height
    });
    return true;
  } catch {
    return false;
  }
}

async function drawTemplatePage(pdfDoc, templateUrl) {
  const page = pdfDoc.addPage([A4.width, A4.height]);

  try {
    const rendered = await drawImageCover(page, pdfDoc, templateUrl, {
      x: 0,
      y: 0,
      width: A4.width,
      height: A4.height
    });
    if (!rendered) throw new Error("Template image missing.");
    return true;
  } catch {
    pdfDoc.removePage(pdfDoc.getPageCount() - 1);
    return false;
  }
}

function drawHeader(page, fonts, style) {
  page.drawText(style.headerText, {
    x: 22,
    y: A4.height - 23,
    size: style.headerFontSize,
    font: fonts.bold,
    color: hexToRgb(style.headerTextColor, DEFAULT_PDF_STYLE.headerTextColor)
  });

  if (style.showHeaderDivider) {
    page.drawLine({
      start: { x: 22, y: A4.height - 30 },
      end: { x: A4.width - 22, y: A4.height - 30 },
      thickness: 0.8,
      color: hexToRgb(style.headerDividerColor, DEFAULT_PDF_STYLE.headerDividerColor)
    });
  }
}

function drawFooter(page, fonts, pageNumber, totalPages, style) {
  const text = `Page ${pageNumber} / ${totalPages}`;
  const size = 7.4;
  page.drawText(text, {
    x: A4.width / 2 - fonts.regular.widthOfTextAtSize(text, size) / 2,
    y: 12,
    size,
    font: fonts.regular,
    color: hexToRgb(style.footerTextColor, DEFAULT_PDF_STYLE.footerTextColor)
  });
}

async function drawFallbackCoverPage(pdfDoc, fonts, products, settings) {
  const page = pdfDoc.addPage([A4.width, A4.height]);
  drawBackground(page, rgb(1, 1, 1));
  const coverProduct = [...products].sort((a, b) => Number(b.priceRmb) - Number(a.priceRmb))[0];

  if (coverProduct) {
    await drawImageCover(page, pdfDoc, getMainImage(coverProduct), {
      x: 168,
      y: 70,
      width: 380,
      height: 632
    });
  }

  page.drawText("ROVON", {
    x: 48,
    y: 728,
    size: 44,
    font: fonts.bold,
    color: COLORS.navy
  });
  page.drawLine({
    start: { x: 50, y: 698 },
    end: { x: 124, y: 698 },
    thickness: 2,
    color: COLORS.gold
  });
  page.drawText(settings.coverTitle || `${settings.catalogYear || "2026"} BAG COLLECTION`, {
    x: 50,
    y: 654,
    size: 18,
    font: fonts.bold,
    color: COLORS.navy
  });
  page.drawText("Wholesale Catalog", {
    x: 50,
    y: 624,
    size: 12,
    font: fonts.regular,
    color: COLORS.textGray
  });
  page.drawText("Fashion Bags Supplier", {
    x: 50,
    y: 120,
    size: 13,
    font: fonts.bold,
    color: COLORS.navy
  });
}

async function drawFallbackAboutPage(pdfDoc, fonts, products) {
  const page = pdfDoc.addPage([A4.width, A4.height]);
  drawBackground(page);

  page.drawText("ABOUT ROVON", {
    x: 44,
    y: 718,
    size: 30,
    font: fonts.bold,
    color: COLORS.navy
  });
  page.drawLine({
    start: { x: 46, y: 694 },
    end: { x: 128, y: 694 },
    thickness: 2,
    color: COLORS.gold
  });
  page.drawText("Fashion Bags Supplier for Global Wholesale Buyers", {
    x: 46,
    y: 650,
    size: 15,
    font: fonts.bold,
    color: COLORS.navy
  });

  [
    "We provide practical, stylish and value-for-money bags for wholesale",
    "customers in Africa, the Middle East and global markets."
  ].forEach((line, index) => {
    page.drawText(line, {
      x: 46,
      y: 610 - index * 18,
      size: 11,
      font: fonts.regular,
      color: COLORS.textGray
    });
  });

  page.drawText("Main Categories:", {
    x: 46,
    y: 542,
    size: 12,
    font: fonts.bold,
    color: COLORS.navy
  });
  ["Handbags", "Backpacks", "School Bags", "Travel Bags"].forEach((category, index) => {
    page.drawText(category, {
      x: 62,
      y: 514 - index * 24,
      size: 12,
      font: fonts.regular,
      color: rgb(0.28, 0.31, 0.38)
    });
  });

  const collage = products.slice(0, 6);
  const boxes = [
    { x: 332, y: 518, width: 176, height: 222 },
    { x: 314, y: 310, width: 104, height: 154 },
    { x: 434, y: 310, width: 104, height: 154 },
    { x: 58, y: 76, width: 138, height: 188 },
    { x: 228, y: 76, width: 138, height: 188 },
    { x: 398, y: 76, width: 138, height: 188 }
  ];

  for (let index = 0; index < collage.length; index += 1) {
    const box = boxes[index];
    page.drawSvgPath(roundedRectPath(box.x, box.y, box.width, box.height, 12), {
      color: COLORS.cardBg,
      borderColor: COLORS.gray,
      borderWidth: 0.6
    });
    await drawImageContain(page, pdfDoc, getMainImage(collage[index]), {
      x: box.x + 8,
      y: box.y + 8,
      width: box.width - 16,
      height: box.height - 16
    });
  }
}

async function drawProductCard(page, pdfDoc, fonts, product, box, settings, style) {
  page.drawSvgPath(roundedRectPath(box.x + 2.5, box.y - 2.8, box.width, box.height, 8), {
    color: rgb(0.059, 0.09, 0.165),
    opacity: 0.055
  });
  page.drawSvgPath(roundedRectPath(box.x + 1, box.y - 1.2, box.width, box.height, 8), {
    color: rgb(0.059, 0.09, 0.165),
    opacity: 0.035
  });
  page.drawSvgPath(roundedRectPath(box.x, box.y, box.width, box.height, 8), {
    color: hexToRgb(style.productCardBackgroundColor, DEFAULT_PDF_STYLE.productCardBackgroundColor),
    borderColor: hexToRgb(style.productCardBorderColor, DEFAULT_PDF_STYLE.productCardBorderColor),
    borderWidth: 0.65
  });

  const padding = 5.5;
  const priceHeight = style.showProductNumber ? box.height * 0.22 : box.height * 0.2;
  const imageBox = {
    x: box.x + padding,
    y: box.y + priceHeight + 3,
    width: box.width - padding * 2,
    height: box.height - priceHeight - padding - 4
  };

  page.drawSvgPath(roundedRectPath(imageBox.x, imageBox.y, imageBox.width, imageBox.height, 7), {
    color: hexToRgb(style.productCardBackgroundColor, DEFAULT_PDF_STYLE.productCardBackgroundColor)
  });
  const hasImage = await drawImageInUniformFrame(page, pdfDoc, getMainImage(product), imageBox);
  if (!hasImage) {
    const missingText = "Image missing";
    const missingSize = 10;
    page.drawText(missingText, {
      x: imageBox.x + imageBox.width / 2 - fonts.regular.widthOfTextAtSize(missingText, missingSize) / 2,
      y: imageBox.y + imageBox.height / 2 - missingSize / 2,
      size: missingSize,
      font: fonts.regular,
      color: COLORS.textGray
    });
  }

  const priceX = box.x + 12;
  if (style.showProductNumber) {
    page.drawText(formatProductNumber(product.catalogNumber), {
      x: priceX,
      y: box.y + priceHeight - style.productNumberFontSize - 4,
      size: style.productNumberFontSize,
      font: getTextFont(fonts, style.productNumberFontFamily, style.productNumberFontWeight),
      color: hexToRgb(style.productNumberColor, DEFAULT_PDF_STYLE.productNumberColor)
    });
  }

  const rmbY = box.y + (settings.showUsd ? 18 : 11);
  page.drawText(`RMB \u00a5${formatRmb(product.priceRmb)}`, {
    x: priceX,
    y: rmbY,
    size: style.rmbPriceFontSize,
    font: getTextFont(fonts, style.rmbFontFamily, style.rmbFontWeight),
    color: hexToRgb(style.rmbPriceColor, DEFAULT_PDF_STYLE.rmbPriceColor)
  });

  if (settings.showUsd) {
    page.drawText(`USD $${formatUsd(product.priceRmb, settings.exchangeRate)}`, {
      x: priceX,
      y: box.y + 5,
      size: style.usdPriceFontSize,
      font: getTextFont(fonts, style.usdFontFamily, style.usdFontWeight),
      color: hexToRgb(style.usdPriceColor, DEFAULT_PDF_STYLE.usdPriceColor)
    });
  }
}

async function drawProductPage(pdfDoc, fonts, products, settings, style, pageNumber, totalPages) {
  const page = pdfDoc.addPage([A4.width, A4.height]);
  drawBackground(page, hexToRgb(style.productPageBackgroundColor, DEFAULT_PDF_STYLE.productPageBackgroundColor));
  drawHeader(page, fonts, style);

  const marginX = 18;
  const topY = A4.height - 38;
  const bottomY = 26;
  const columnGap = 8;
  const rowGap = 8;
  const cardWidth = (A4.width - marginX * 2 - columnGap) / 2;
  const cardHeight = (topY - bottomY - rowGap * 2) / 3;

  for (let index = 0; index < products.length; index += 1) {
    const column = index % 2;
    const row = Math.floor(index / 2);
    const box = {
      x: marginX + column * (cardWidth + columnGap),
      y: topY - (row + 1) * cardHeight - row * rowGap,
      width: cardWidth,
      height: cardHeight
    };
    await drawProductCard(page, pdfDoc, fonts, products[index], box, settings, style);
  }

  drawFooter(page, fonts, pageNumber, totalPages, style);
}

async function drawFallbackBackCoverPage(pdfDoc, fonts, products, settings) {
  const page = pdfDoc.addPage([A4.width, A4.height]);
  drawBackground(page, rgb(1, 1, 1));
  const backgroundProduct = products[0];

  if (backgroundProduct) {
    await drawImageContain(page, pdfDoc, getMainImage(backgroundProduct), {
      x: 250,
      y: 74,
      width: 304,
      height: 626
    }, { opacity: 0.16 });
  }

  page.drawText("THANK YOU", {
    x: 54,
    y: 646,
    size: 34,
    font: fonts.bold,
    color: COLORS.navy
  });
  page.drawLine({
    start: { x: 56, y: 618 },
    end: { x: 142, y: 618 },
    thickness: 2,
    color: COLORS.gold
  });
  page.drawText("Contact Us", {
    x: 56,
    y: 552,
    size: 17,
    font: fonts.bold,
    color: COLORS.navy
  });
  page.drawText("WhatsApp:", {
    x: 56,
    y: 500,
    size: 11,
    font: fonts.bold,
    color: COLORS.textGray
  });
  page.drawText(settings.whatsapp || "", {
    x: 56,
    y: 480,
    size: 13,
    font: fonts.regular,
    color: COLORS.navy
  });
  page.drawText("Email:", {
    x: 56,
    y: 430,
    size: 11,
    font: fonts.bold,
    color: COLORS.textGray
  });
  page.drawText(settings.email || "", {
    x: 56,
    y: 410,
    size: 13,
    font: fonts.regular,
    color: COLORS.navy
  });
  page.drawText("ROVON", {
    x: 56,
    y: 170,
    size: 23,
    font: fonts.bold,
    color: COLORS.navy
  });
  page.drawText("Your Reliable Bag Supplier", {
    x: 56,
    y: 142,
    size: 12,
    font: fonts.regular,
    color: COLORS.textGray
  });
}

export async function createCatalogPdfBlob(products, options = {}) {
  const catalogKey = options.catalogKey || "handbag";
  const themeKey = normalizeThemeKey(options.themeKey, catalogKey);
  const settings = {
    catalogKey,
    themeKey,
    catalogYear: options.catalogYear || "2026",
    coverTitle: options.coverTitle || "2026 BAG COLLECTION",
    whatsapp: options.whatsapp || "",
    email: options.email || "",
    exchangeRate: Number(options.exchangeRate || 7.2),
    showUsd: options.showUsd !== false,
    templateImages: options.templateImages || TEMPLATE_PATHS,
    pdfStyle: getPdfStyle(options)
  };
  const templatePaths = getTemplatePaths(settings);
  const pdfStyle = getPdfStyle(settings);
  const sortedProducts = [...products]
    .filter((product) => getMainImage(product))
    .sort((a, b) => {
      const aManual = getManualOrder(a);
      const bManual = getManualOrder(b);

      if (aManual !== null && bManual !== null) {
        if (aManual !== bManual) return aManual - bManual;
        return String(a.id).localeCompare(String(b.id));
      }

      if (aManual !== null) return -1;
      if (bManual !== null) return 1;

      const priceDiff = Number(b.priceRmb || 0) - Number(a.priceRmb || 0);
      if (priceDiff !== 0) return priceDiff;
      return String(a.id).localeCompare(String(b.id));
    });

  if (!sortedProducts.length) throw new Error("No products with images to export.");

  const pdfDoc = await PDFDocument.create();
  const fontNames = getFontNames(pdfStyle.fontFamily);
  const fonts = {
    regular: await pdfDoc.embedFont(fontNames.regular),
    bold: await pdfDoc.embedFont(fontNames.bold),
    byName: {
      Helvetica: await pdfDoc.embedFont(StandardFonts.Helvetica),
      "Helvetica-Bold": await pdfDoc.embedFont(StandardFonts.HelveticaBold),
      "Times-Roman": await pdfDoc.embedFont(StandardFonts.TimesRoman),
      "Times-Bold": await pdfDoc.embedFont(StandardFonts.TimesRomanBold),
      Courier: await pdfDoc.embedFont(StandardFonts.Courier),
      "Courier-Bold": await pdfDoc.embedFont(StandardFonts.CourierBold)
    }
  };

  if (!(await drawTemplatePage(pdfDoc, templatePaths.cover))) {
    await drawFallbackCoverPage(pdfDoc, fonts, sortedProducts, settings);
  }

  if (!(await drawTemplatePage(pdfDoc, templatePaths.about))) {
    await drawFallbackAboutPage(pdfDoc, fonts, sortedProducts);
  }

  const productPageCount = Math.ceil(sortedProducts.length / PRODUCTS_PER_PAGE);
  for (let cursor = 0; cursor < sortedProducts.length; cursor += PRODUCTS_PER_PAGE) {
    const pageNumber = Math.floor(cursor / PRODUCTS_PER_PAGE) + 1;
    await drawProductPage(
      pdfDoc,
      fonts,
      sortedProducts
        .slice(cursor, cursor + PRODUCTS_PER_PAGE)
        .map((product, index) => ({
          ...product,
          catalogNumber: cursor + index + 1
        })),
      settings,
      pdfStyle,
      pageNumber,
      productPageCount
    );
  }

  if (!(await drawTemplatePage(pdfDoc, templatePaths.backCover))) {
    await drawFallbackBackCoverPage(pdfDoc, fonts, sortedProducts, settings);
  }

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([bytes], { type: "application/pdf" });
}

export async function generateCatalogPdf(products, options = {}) {
  const blob = await createCatalogPdfBlob(products, options);
  downloadBlob(
    blob,
    options.fileName || "rovon-bag-catalog.pdf"
  );
}
