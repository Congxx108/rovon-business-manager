import {
  createProductRecord,
  deleteUploadedImage,
  normalizeCatalogKey,
  normalizeManualOrder,
  normalizePrice,
  readAllProducts as readAllLocalProducts,
  readProducts as readLocalProducts,
  saveUploadedImage,
  sortProducts,
  validateProductInput,
  writeProducts as writeLocalProducts
} from "@/lib/catalog/localProducts";
import { isSupabaseMode } from "@/lib/catalog/dataSource";
import {
  deleteStorageObject,
  getSupabaseConfig,
  patchRows,
  readTable,
  uploadStorageObject,
  upsertRows
} from "@/lib/catalog/supabaseRest";

export { normalizePrice, sortProducts, validateProductInput };

export class ProductOrderValidationError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "ProductOrderValidationError";
    this.details = details;
  }
}

export { normalizeCatalogKey };

export async function readProducts(catalogKey = "handbag") {
  const normalizedCatalogKey = normalizeCatalogKey(catalogKey);
  if (!isSupabaseMode()) return readLocalProducts(normalizedCatalogKey);

  const rows = await readTable(
    "products",
    `select=*&deleted_at=is.null&catalog_key=eq.${encodeURIComponent(normalizedCatalogKey)}`
  );
  return sortProducts(rows.map(mapSupabaseProduct));
}

export async function createProductsFromUpload({ images, prices, categories, catalogKey = "handbag" }) {
  const normalizedCatalogKey = normalizeCatalogKey(catalogKey);

  if (!isSupabaseMode()) {
    const products = await readAllLocalProducts();
    const createdProducts = [];
    const nextProducts = [...products];

    for (let index = 0; index < images.length; index += 1) {
      const savedImage = await saveUploadedImage(images[index]);
      const product = createProductRecord(
        { image: savedImage, priceRmb: prices[index], category: categories[index], catalogKey: normalizedCatalogKey },
        nextProducts
      );
      createdProducts.push(product);
      nextProducts.push(product);
    }

    await writeLocalProducts(nextProducts);
    return createdProducts;
  }

  const config = getSupabaseConfig();
  const existingProducts = await readAllSupabaseProducts();
  const createdProducts = [];
  const rows = [];
  const nextProducts = [...existingProducts];

  for (let index = 0; index < images.length; index += 1) {
    const product = createProductRecord(
      { image: "", priceRmb: prices[index], category: categories[index], catalogKey: normalizedCatalogKey },
      nextProducts
    );
    const extension = getImageExtension(images[index]);
    const objectPath = `products/${product.id}/main.${extension}`;
    const publicUrl = await uploadStorageObject(config.productsBucket, objectPath, images[index]);
    const nextProduct = {
      ...product,
      image: publicUrl,
      images: [{ url: publicUrl, role: "main", ratio: "4:5" }],
      storagePath: objectPath
    };

    createdProducts.push(nextProduct);
    nextProducts.push(nextProduct);
    rows.push(mapProductToSupabaseRow(nextProduct));
  }

  await upsertRows("products", rows, "product_code");
  return createdProducts;
}

export async function deleteProduct(productId, catalogKey = "") {
  const normalizedCatalogKey = normalizeCatalogKey(catalogKey);

  if (!isSupabaseMode()) {
    const products = await readAllLocalProducts();
    const product = products.find((item) => {
      if (item.id !== productId) return false;
      return !normalizedCatalogKey || item.catalogKey === normalizedCatalogKey;
    });

    if (!product) return false;

    await deleteUploadedImage(product.image);
    await writeLocalProducts(products.filter((item) => item.id !== productId));
    return true;
  }

  const products = normalizedCatalogKey
    ? await readProducts(normalizedCatalogKey)
    : await readAllSupabaseProducts();
  const product = products.find((item) => item.id === productId);

  if (!product) return false;

  const config = getSupabaseConfig();
  if (product.storagePath) {
    await deleteStorageObject(config.productsBucket, product.storagePath);
  }

  await patchRows(
    "products",
    `product_code=eq.${encodeURIComponent(productId)}`,
    { deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() }
  );
  return true;
}

export async function reorderProducts(ids, catalogKey = "handbag") {
  const products = await readProducts(catalogKey);
  const normalizedIds = ids.map(normalizeProductId).filter(Boolean);
  const duplicateIds = findDuplicateIds(normalizedIds);

  if (duplicateIds.length) {
    throw new ProductOrderValidationError("产品排序数据无效，请刷新后重试", {
      duplicateIds
    });
  }

  const productsById = new Map();
  for (const product of products) {
    const id = normalizeProductId(product.id);
    if (!id) continue;
    productsById.set(id, product);
  }

  const unknownIds = normalizedIds.filter((id) => !productsById.has(id));
  if (unknownIds.length || normalizedIds.length === 0) {
    throw new ProductOrderValidationError("产品排序数据无效，请刷新后重试", {
      receivedCount: normalizedIds.length,
      productCount: productsById.size,
      unknownIds
    });
  }

  const missingIds = [...productsById.keys()].filter((id) => !normalizedIds.includes(id));
  if (missingIds.length) {
    console.warn("Product reorder request did not include every product id. Missing ids were appended.", {
      receivedCount: normalizedIds.length,
      productCount: productsById.size,
      missingIds
    });
  }

  const completeIds = [...normalizedIds, ...missingIds];
  const orderById = new Map(completeIds.map((id, index) => [id, index + 1]));
  const nextProducts = products.map((product) => ({
    ...product,
    manualOrder: orderById.get(normalizeProductId(product.id)) || null
  }));

  if (!isSupabaseMode()) {
    await writeLocalProducts(mergeProductsById(await readAllLocalProducts(), nextProducts));
    return sortProducts(nextProducts);
  }

  await updateSupabaseProductOrders(nextProducts);

  return sortProducts(nextProducts);
}

export async function resetManualOrder(catalogKey = "handbag") {
  const products = await readProducts(catalogKey);
  const nextProducts = products.map((product) => ({ ...product, manualOrder: null }));

  if (!isSupabaseMode()) {
    await writeLocalProducts(mergeProductsById(await readAllLocalProducts(), nextProducts));
    return sortProducts(nextProducts);
  }

  await updateSupabaseProductOrders(nextProducts);

  return sortProducts(nextProducts);
}

function mapSupabaseProduct(row) {
  const imageUrl = row.image_url || "";
  return {
    id: normalizeProductId(row.product_code),
    catalogKey: normalizeCatalogKey(row.catalog_key),
    category: row.category || "Handbags",
    title: row.title || "",
    images: imageUrl ? [{ url: imageUrl, role: "main", ratio: "4:5" }] : [],
    image: imageUrl,
    storagePath: row.image_path || "",
    priceRmb: normalizePrice(row.price_rmb),
    manualOrder: normalizeManualOrder(row.manual_order),
    createdAt: normalizeDate(row.created_at)
  };
}

async function updateSupabaseProductOrders(products) {
  const updatedAt = new Date().toISOString();

  await Promise.all(
    products
      .map((product) => ({ ...product, id: normalizeProductId(product.id) }))
      .filter((product) => product.id)
      .map((product) =>
        patchRows(
          "products",
          `product_code=eq.${encodeURIComponent(product.id)}`,
          {
            manual_order: normalizeManualOrder(product.manualOrder),
            updated_at: updatedAt
          }
        )
      )
  );
}

function normalizeProductId(id) {
  return String(id ?? "").trim();
}

function findDuplicateIds(ids) {
  const seen = new Set();
  const duplicates = new Set();

  for (const id of ids) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }

  return [...duplicates];
}

function mapProductToSupabaseRow(product) {
  return {
    product_code: product.id,
    catalog_key: normalizeCatalogKey(product.catalogKey || product.catalog_key),
    category: product.category,
    title: product.title || "",
    image_path: product.storagePath || "",
    image_url: product.image,
    price_rmb: product.priceRmb,
    manual_order: normalizeManualOrder(product.manualOrder),
    created_at: product.createdAt,
    updated_at: new Date().toISOString(),
    deleted_at: null
  };
}

function mergeProductsById(allProducts, updatedProducts) {
  const updatedById = new Map(updatedProducts.map((product) => [normalizeProductId(product.id), product]));
  return allProducts.map((product) => updatedById.get(normalizeProductId(product.id)) || product);
}

async function readAllSupabaseProducts() {
  const rows = await readTable(
    "products",
    "select=*&deleted_at=is.null"
  );
  return sortProducts(rows.map(mapSupabaseProduct));
}

function normalizeDate(value) {
  if (!value) return new Date().toISOString().slice(0, 10);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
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
