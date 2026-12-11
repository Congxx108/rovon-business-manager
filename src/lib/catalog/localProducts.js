import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { CLEARANCE_CATALOG_KEYS, normalizeClearanceCatalog } from '@/lib/catalog/clearanceCatalog';

import { catalogLocalRoot } from "./dataSource.js";

const productsFile = () => path.join(catalogLocalRoot(), "products.json");
const uploadsDir = () => path.join(catalogLocalRoot(), "public", "uploads");
export const MAX_PRODUCT_IMAGE_BYTES = 3 * 1024 * 1024;
export const PRODUCT_CATEGORIES = ["Handbags"];
export const DEFAULT_CATALOG_KEY = "handbag";
export const CATALOG_KEYS = CLEARANCE_CATALOG_KEYS;

export async function ensureLocalFiles() {
  await mkdir(uploadsDir(), { recursive: true });

  try {
    await readFile(productsFile(), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      await writeFile(productsFile(), "[]", "utf8");
      return;
    }
    throw error;
  }
}

export async function readProducts(catalogKey = DEFAULT_CATALOG_KEY) {
  await ensureLocalFiles();
  const raw = await readFile(productsFile(), "utf8");
  const parsed = JSON.parse(raw || "[]");
  const products = Array.isArray(parsed) ? parsed.map(normalizeStoredProduct) : [];
  const normalizedCatalogKey = normalizeCatalogKey(catalogKey);
  return sortProducts(products.filter((product) => product.catalogKey === normalizedCatalogKey));
}

export async function writeProducts(products) {
  await ensureLocalFiles();
  await writeFile(
    productsFile(),
    `${JSON.stringify(sortProducts(products.map(normalizeStoredProduct)), null, 2)}\n`,
    "utf8"
  );
}

export async function readAllProducts() {
  await ensureLocalFiles();
  const raw = await readFile(productsFile(), "utf8");
  const parsed = JSON.parse(raw || "[]");
  const products = Array.isArray(parsed) ? parsed.map(normalizeStoredProduct) : [];
  return sortProducts(products);
}

export function createProductRecord({ image, priceRmb, category, catalogKey }, existingProducts) {
  return {
    id: getNextProductId(existingProducts),
    catalogKey: normalizeCatalogKey(catalogKey),
    category: normalizeCategory(category),
    title: "",
    images: [
      {
        url: image,
        role: "main",
        ratio: "4:5"
      }
    ],
    image,
    priceRmb: normalizePrice(priceRmb),
    manualOrder: null,
    createdAt: getToday()
  };
}

export async function saveUploadedImage(file) {
  await ensureLocalFiles();

  const bytes = Buffer.from(await file.arrayBuffer());
  const extension = getImageExtension(file);
  const fileName = `${Date.now()}-${randomUUID()}.${extension}`;
  const targetPath = path.join(uploadsDir(), fileName);

  await writeFile(targetPath, bytes);

  return `/uploads/${fileName}`;
}

export async function deleteUploadedImage(imagePath) {
  if (!imagePath || !imagePath.startsWith("/uploads/")) return;

  const fileName = path.basename(imagePath);
  const targetPath = path.join(uploadsDir(), fileName);

  try {
    await unlink(targetPath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }
}

export function normalizePrice(value) {
  const number = Number(String(value ?? "").trim());
  return Number.isFinite(number) && number >= 0 ? Number(number.toFixed(2)) : NaN;
}

export function validateProductInput({ image, priceRmb, category }) {
  if (!image || image.size === 0) return "产品图片不能为空。";
  if (!image.type?.startsWith("image/")) return "只支持图片文件。";
  if (image.size > MAX_PRODUCT_IMAGE_BYTES) {
    return "图片仍然过大，请换一张更小的图片。";
  }
  if (!Number.isFinite(priceRmb)) return "人民币价格必须是有效数字。";
  if (priceRmb <= 0) return "人民币价格必须大于 0。";
  if (!PRODUCT_CATEGORIES.includes(normalizeCategory(category))) return "产品分类不能为空。";
  return "";
}

function normalizeStoredProduct(product, index) {
  const legacyImage =
    product.image ||
    product.imageUrl ||
    product.image_url ||
    product.images?.[0]?.url ||
    "";
  const images =
    Array.isArray(product.images) && product.images.length > 0
      ? product.images.map((image, imageIndex) => ({
          url: image.url || image,
          role: image.role || (imageIndex === 0 ? "main" : "gallery"),
          ratio: image.ratio || "4:5"
        }))
      : legacyImage
        ? [{ url: legacyImage, role: "main", ratio: "4:5" }]
        : [];
  const legacyPrice = product.priceRmb ?? product.priceCny ?? product.price ?? 0;
  const priceRmb = normalizePrice(legacyPrice);

  return {
    id: normalizeProductId(product.id) || formatProductId(index + 1),
    catalogKey: normalizeCatalogKey(product.catalogKey || product.catalog_key),
    category: normalizeCategory(product.category),
    title: String(product.title || "").trim(),
    images,
    image: legacyImage,
    priceRmb: Number.isFinite(priceRmb) ? priceRmb : 0,
    manualOrder: normalizeManualOrder(product.manualOrder),
    createdAt: normalizeDate(product.createdAt || product.created_at)
  };
}

export function sortProducts(products) {
  return [...products].sort((a, b) => {
    const aManual = normalizeManualOrder(a.manualOrder);
    const bManual = normalizeManualOrder(b.manualOrder);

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
}

export function normalizeManualOrder(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return null;
  return Math.trunc(number);
}

function getNextProductId(products) {
  const maxNumber = products.reduce((max, product) => {
    const match = String(product.id || "").match(/^ROVON-(\d+)$/);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);

  return formatProductId(maxNumber + 1);
}

function formatProductId(number) {
  return `ROVON-${String(number).padStart(3, "0")}`;
}

function normalizeProductId(value) {
  return String(value ?? "").trim();
}

function getToday() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeCategory(category) {
  return PRODUCT_CATEGORIES.includes(category) ? category : PRODUCT_CATEGORIES[0];
}

export function normalizeCatalogKey(catalogKey) {
  return normalizeClearanceCatalog(catalogKey);
}

function normalizeDate(value) {
  if (!value) return getToday();
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return getToday();
  return date.toISOString().slice(0, 10);
}

function getImageExtension(file) {
  const mimeExtension = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif"
  }[file.type];

  if (mimeExtension) return mimeExtension;

  const nameExtension = String(file.name || "").split(".").pop()?.toLowerCase();
  return ["jpg", "jpeg", "png", "webp", "gif"].includes(nameExtension)
    ? nameExtension
    : "jpg";
}
