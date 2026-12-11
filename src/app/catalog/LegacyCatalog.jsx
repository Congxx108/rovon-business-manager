"use client";
import { catalogAssetUrl } from '@/lib/catalog/catalogAssetUrl';
import { catalogFetch as fetch, SESSION_RESTORED } from '@/lib/catalog/catalogSession';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  Eye,
  FileImage,
  GripVertical,
  ImagePlus,
  Loader2,
  LogOut,
  Package,
  Settings,
  Trash2,
  Upload,
  X
} from "lucide-react";
import { createCatalogPdfBlob, generateCatalogPdf } from "@/lib/catalog/pdfCatalog";
import { getPdfThemePreset, THEME_OPTIONS } from "@/lib/catalog/catalogThemes";

const productCategories = ["Handbags"];
const defaultCatalogKey = "handbag";
const catalogOptions = [
  { key: "handbag", label: "尾货女包" }
];
const pdfFontFamilies = ["Helvetica", "Helvetica-Bold", "Times-Roman", "Times-Bold", "Courier", "Courier-Bold"];
const MAX_UPLOAD_IMAGE_BYTES = 3 * 1024 * 1024;
const PRODUCT_COMPRESSION_THRESHOLD_BYTES = 1.2 * 1024 * 1024;
const PRODUCT_UPLOAD_IMAGE_MAX_WIDTH = 1600;
const PRODUCT_UPLOAD_IMAGE_MAX_HEIGHT = 1600;
const PRODUCT_UPLOAD_JPEG_QUALITY = 0.84;
const TEMPLATE_COMPRESSION_THRESHOLD_BYTES = 2 * 1024 * 1024;
const TEMPLATE_UPLOAD_IMAGE_MAX_WIDTH = 1800;
const TEMPLATE_UPLOAD_IMAGE_MAX_HEIGHT = 2600;
const TEMPLATE_UPLOAD_JPEG_QUALITY = 0.85;
const IMAGE_OPTIMIZATION_CONCURRENCY = 2;
const emptyUploadProgress = {
  running: false,
  total: 0,
  started: 0,
  completed: 0,
  succeeded: 0,
  failed: 0
};
const templateSlots = [
  { key: "cover", label: "封面页", fallback: "/catalog-templates/cover.jpg" },
  { key: "about", label: "介绍页", fallback: "/catalog-templates/about.jpg" },
  { key: "backCover", label: "结尾页", fallback: "/catalog-templates/back-cover.jpg" }
];
const noDragTextSelectionStyle = {
  userSelect: "none",
  WebkitUserSelect: "none",
  MozUserSelect: "none",
  msUserSelect: "none"
};
const panelClass = "rounded-2xl border border-slate-200/80 bg-white/95 shadow-sm";
const panelHeaderClass = "border-b border-slate-200/80 bg-slate-50/60 px-4 py-3";
const fieldControlClass = "f-control disabled:cursor-not-allowed disabled:bg-slate-100";
const secondaryButtonClass = "f-button disabled:cursor-not-allowed disabled:opacity-50";
const primaryButtonClass = "f-button primary disabled:cursor-not-allowed disabled:opacity-50";
const iconBoxClass = "flex h-9 w-9 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-blue-700";

const defaultPdfStyle = {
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

const defaultTemplateImages = {
  cover: "/catalog-templates/cover.jpg",
  about: "/catalog-templates/about.jpg",
  backCover: "/catalog-templates/back-cover.jpg"
};

const defaultSettings = {
  catalogYear: "2026",
  themeKey: "classic_handbag",
  coverTitle: "2026 BAG COLLECTION",
  whatsapp: "",
  email: "",
  exchangeRate: 7.2,
  showUsd: true,
  templateImages: defaultTemplateImages,
  pdfStyle: defaultPdfStyle
};

const categoryLabels = {
  Handbags: "手提包",
  Backpacks: "双肩包",
  "Travel Bags": "旅行包",
  "School Bags": "书包"
};

function displayCategory(category) {
  return categoryLabels[category] || category;
}

function getCatalogLabel(catalogKey) {
  return catalogOptions.find((catalog) => catalog.key === catalogKey)?.label || "手提包";
}

function isCatalogSpecificTemplate(imagePath, catalogKey) {
  if (catalogKey === defaultCatalogKey) return true;

  const value = String(imagePath || "");
  if (!value) return false;

  return (
    value.includes(`/catalog-templates/${catalogKey}/`) ||
    value.includes(`/templates/${catalogKey}/`) ||
    value.includes(`templates%2F${catalogKey}%2F`)
  );
}

function formatRmb(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0";
  return Number.isInteger(number) ? String(number) : number.toFixed(2);
}

function calculateUsd(priceRmb, exchangeRate) {
  const rmb = Number(priceRmb);
  const rate = Number(exchangeRate);
  if (!Number.isFinite(rmb) || !Number.isFinite(rate) || rate <= 0) return "0.0";
  return (rmb / rate).toFixed(1);
}

function getMaxRovonNumber(products) {
  return products.reduce((max, product) => {
    const match = String(product.id || "").match(/^ROVON-(\d+)$/);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
}

function formatProductId(number) {
  return `ROVON-${String(number).padStart(3, "0")}`;
}

function sortByRmb(products) {
  return [...products].sort(sortProductsForCatalog);
}

function getManualOrder(product) {
  const number = Number(product.manualOrder);
  if (!Number.isFinite(number) || number <= 0) return null;
  return Math.trunc(number);
}

function sortProductsForCatalog(a, b) {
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
}

function applyManualOrder(products) {
  return products.map((product, index) => ({ ...product, manualOrder: index + 1 }));
}

function normalizeProductId(id) {
  return String(id ?? "").trim();
}

function getProductOrderIdsForSave(orderedProducts) {
  const ids = orderedProducts.map((product) => normalizeProductId(product?.id));
  const uniqueIds = new Set(ids);

  if (ids.some((id) => !id) || uniqueIds.size !== ids.length) {
    return {
      ids: [],
      error: "产品排序数据异常，请刷新页面后重试"
    };
  }

  return { ids, error: "" };
}

function moveProduct(products, draggedId, targetId) {
  const nextProducts = [...products];
  const fromIndex = nextProducts.findIndex((product) => product.id === draggedId);
  const toIndex = nextProducts.findIndex((product) => product.id === targetId);

  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return nextProducts;

  const [draggedProduct] = nextProducts.splice(fromIndex, 1);
  nextProducts.splice(toIndex, 0, draggedProduct);
  return nextProducts;
}

function isInteractiveDragTarget(target) {
  return Boolean(target?.closest?.("button,input,select,textarea,a,label"));
}

function formatFileSize(bytes) {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size <= 0) return "0 MB";
  return `${(size / 1024 / 1024).toFixed(2)} MB`;
}

function getUploadStatus(product) {
  if (product.status === "optimizing") {
    return { label: "图片处理中...", className: "text-blue-700" };
  }

  if (product.status === "uploading") {
    return { label: "上传中...", className: "text-blue-700" };
  }

  if (product.status === "saved") {
    return { label: "已上传", className: "text-emerald-700" };
  }

  if (product.status === "failed") {
    return { label: "失败", className: "text-red-700" };
  }

  if (product.status === "ready") {
    return { label: `已准备 (${formatFileSize(product.file?.size)})`, className: "text-slate-500" };
  }

  return { label: "准备图片中...", className: "text-slate-500" };
}

async function readResponsePayload(response) {
  const text = await response.text();
  if (!text) return {};

  try {
    return JSON.parse(text);
  } catch {
    return { error: text };
  }
}

async function optimizeImageFile(file, options) {
  if (!file.type?.startsWith("image/")) {
    throw new Error("仅支持图片文件。");
  }

  if (file.size <= options.thresholdBytes) {
    return file;
  }

  const image = await loadImageForCanvas(file);

  try {
    const sourceWidth = image.width || image.naturalWidth;
    const sourceHeight = image.height || image.naturalHeight;

    if (!sourceWidth || !sourceHeight) {
      throw new Error("图片无法加载。");
    }

    const widthScale = options.maxWidth ? options.maxWidth / sourceWidth : 1;
    const heightScale = options.maxHeight ? options.maxHeight / sourceHeight : 1;
    const scale = Math.min(1, widthScale, heightScale);
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    const canvas = createCanvasSurface(width, height);
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const blob = await canvasToJpegBlob(canvas, options.quality);

    return new File(
      [blob],
      `${String(file.name || "product").replace(/\.[^.]+$/, "")}.jpg`,
      { type: "image/jpeg", lastModified: Date.now() }
    );
  } finally {
    if (typeof image.close === "function") image.close();
  }
}

async function optimizeProductImage(file) {
  return optimizeImageFile(file, {
    thresholdBytes: PRODUCT_COMPRESSION_THRESHOLD_BYTES,
    maxWidth: PRODUCT_UPLOAD_IMAGE_MAX_WIDTH,
    maxHeight: PRODUCT_UPLOAD_IMAGE_MAX_HEIGHT,
    quality: PRODUCT_UPLOAD_JPEG_QUALITY
  });
}

async function optimizeTemplateImage(file) {
  return optimizeImageFile(file, {
    thresholdBytes: TEMPLATE_COMPRESSION_THRESHOLD_BYTES,
    maxWidth: TEMPLATE_UPLOAD_IMAGE_MAX_WIDTH,
    maxHeight: TEMPLATE_UPLOAD_IMAGE_MAX_HEIGHT,
    quality: TEMPLATE_UPLOAD_JPEG_QUALITY
  });
}

async function loadImageForCanvas(file) {
  if ("createImageBitmap" in window) {
    try {
      return await createImageBitmap(file);
    } catch {
      // Fall back to HTMLImageElement below.
    }
  }

  const sourceUrl = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("图片无法加载。"));
      image.src = sourceUrl;
    });
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

function createCanvasSurface(width, height) {
  if ("OffscreenCanvas" in window) {
    return new OffscreenCanvas(width, height);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

async function canvasToJpegBlob(canvas, quality) {
  if ("convertToBlob" in canvas) {
    return canvas.convertToBlob({ type: "image/jpeg", quality });
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("图片压缩失败。"));
      },
      "image/jpeg",
      quality
    );
  });
}

function normalizeSettings(data) {
  return {
    ...defaultSettings, ...data,
    templateImages: { ...defaultTemplateImages, ...data.templateImages },
    pdfStyle: { ...defaultPdfStyle, ...data.pdfStyle }
  };
}

export default function HomePage({ onWorkspaceState }) {
  const [activeCatalogKey, setActiveCatalogKey] = useState(defaultCatalogKey);
  const [products, setProducts] = useState([]);
  const [pendingProducts, setPendingProducts] = useState([]);
  const [imageOptimization, setImageOptimization] = useState({
    running: false,
    total: 0,
    started: 0,
    completed: 0,
    failed: 0
  });
  const [uploadProgress, setUploadProgress] = useState(emptyUploadProgress);
  const [uniformPrice, setUniformPrice] = useState("");
  const [uniformCategory, setUniformCategory] = useState(productCategories[0]);
  const [settings, setSettings] = useState(defaultSettings);
  const [savedSettings, setSavedSettings] = useState("");
  const [loading, setLoading] = useState(true);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [hasUnsavedOrderChanges, setHasUnsavedOrderChanges] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");
  const [templateVersion, setTemplateVersion] = useState(Date.now());
  const [uploadingTemplate, setUploadingTemplate] = useState("");
  const [draggingProductId, setDraggingProductId] = useState("");
  const [productListDensity, setProductListDensity] = useState("compact");
  const [authUser, setAuthUser] = useState(null);
  const [dataSource, setDataSource] = useState("local");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const pendingOrderRef = useRef([]);
  const previousOrderRef = useRef([]);
  const dropCompletedRef = useRef(false);
  const imageOptimizationRunRef = useRef(0);
  const optimizedImageCacheRef = useRef(new Map());
  const pendingProductsRef = useRef(pendingProducts);
  pendingProductsRef.current = pendingProducts;
  const settingsDirty = settingsLoaded && !!savedSettings && JSON.stringify(settings) !== savedSettings;
  const workspaceBusy = saving || savingSettings || savingOrder || deleting || exporting || previewing || !!uploadingTemplate || imageOptimization.running || uploadProgress.running;
  const workspaceDirty = pendingProducts.length > 0 || hasUnsavedOrderChanges || settingsDirty;

  useLayoutEffect(() => {
    onWorkspaceState?.({ busy: workspaceBusy, dirty: workspaceDirty });
  }, [onWorkspaceState, workspaceBusy, workspaceDirty]);
  useLayoutEffect(() => () => {
    onWorkspaceState?.({ busy: false, dirty: false });
    imageOptimizationRunRef.current += 1;
    for (const product of pendingProductsRef.current) URL.revokeObjectURL(product.previewUrl);
  }, [onWorkspaceState]);

  const sortedProducts = useMemo(() => sortByRmb(products), [products]);
  const isCompactProductList = productListDensity === "compact";
  const hasManualOrder = useMemo(
    () => products.some((product) => getManualOrder(product) !== null),
    [products]
  );
  const hasOptimizingPendingProducts = useMemo(
    () => pendingProducts.some((product) => product.status === "optimizing"),
    [pendingProducts]
  );
  const hasReadyPendingProducts = useMemo(
    () => pendingProducts.some((product) => product.status === "ready"),
    [pendingProducts]
  );
  const hasTemplateFallbacks = useMemo(
    () =>
      activeCatalogKey !== defaultCatalogKey &&
      templateSlots.some((template) =>
        !isCatalogSpecificTemplate(settings.templateImages?.[template.key], activeCatalogKey)
      ),
    [activeCatalogKey, settings.templateImages]
  );

  async function loadInitialData(catalogKey = activeCatalogKey) {
    setLoading(true);
    setSettingsLoaded(false);
    setError("");
    const normalizedCatalogKey = catalogOptions.some((catalog) => catalog.key === catalogKey)
      ? catalogKey
      : defaultCatalogKey;

    try {
      const [productsResponse, settingsResponse] = await Promise.all([
        fetch(`/api/catalog/products?catalogKey=${encodeURIComponent(normalizedCatalogKey)}`, { cache: "no-store" }),
        fetch(`/api/catalog/settings?catalogKey=${encodeURIComponent(normalizedCatalogKey)}`, { cache: "no-store" })
      ]);
      const productsData = await productsResponse.json();
      const settingsData = await settingsResponse.json();

      if (!productsResponse.ok) throw new Error(productsData.error || "产品加载失败。");
      if (!settingsResponse.ok) throw new Error(settingsData.error || "设置加载失败。");

      setProducts(productsData);
      setHasUnsavedOrderChanges(false);
      const nextSettings = normalizeSettings(settingsData);
      setSettings(nextSettings);
      setSavedSettings(JSON.stringify(nextSettings));
      setSettingsLoaded(true);
      return true;
    } catch (loadError) {
      setError(loadError.message);
      setSettingsLoaded(false);
      return false;
    } finally {
      setLoading(false);
    }
  }

  function clearPendingProducts() {
    for (const product of pendingProducts) URL.revokeObjectURL(product.previewUrl);
    imageOptimizationRunRef.current += 1;
    setPendingProducts([]);
    setImageOptimization({
      running: false,
      total: 0,
      started: 0,
      completed: 0,
      failed: 0
    });
  }

  async function handleCatalogChange(nextCatalogKey) {
    if (nextCatalogKey === activeCatalogKey) return;

    if (workspaceBusy) {
      setError("当前仍有保存、图片处理或 PDF 任务，请完成后再切换手册类目。");
      return;
    }

    if (workspaceDirty) {
      const confirmed = window.confirm(
        "当前手册有未保存的产品、设置或排序，切换类目会放弃这些修改。确定切换吗？"
      );

      if (!confirmed) return;
    }

    clearPendingProducts();
    setHasUnsavedOrderChanges(false);
    setDraggingProductId("");
    pendingOrderRef.current = [];
    previousOrderRef.current = [];
    dropCompletedRef.current = false;
    setMessage("");
    setError("");
    setPreviewUrl((currentUrl) => {
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      return "";
    });
    setActiveCatalogKey(nextCatalogKey);
    await loadInitialData(nextCatalogKey);
  }

  useEffect(() => {
    let initialized = false;
    async function loadAuthorizedData() {
      try {
        const response = await fetch("/api/catalog/session", { cache: "no-store" });
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || '请重新登录后继续。');
        }

        setAuthUser(data.user || null);
        setDataSource(data.dataSource || "local");
        initialized = await loadInitialData();
      } catch (authError) {
      setError(authError.message || "登录状态验证失败。");
        setLoading(false);
      }
    }

    const restored = () => { if (!initialized) loadAuthorizedData(); };
    window.addEventListener(SESSION_RESTORED, restored);
    loadAuthorizedData();
    return () => window.removeEventListener(SESSION_RESTORED, restored);
  }, []);

  useEffect(() => {
    const savedDensity = window.localStorage.getItem("rovon_product_list_density");
    if (savedDensity === "comfortable" || savedDensity === "compact") {
      setProductListDensity(savedDensity);
    }
  }, []);

  function updateProductListDensity(nextDensity) {
    if (nextDensity !== "comfortable" && nextDensity !== "compact") return;
    setProductListDensity(nextDensity);
    window.localStorage.setItem("rovon_product_list_density", nextDensity);
  }

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    if (onWorkspaceState || (!workspaceDirty && !workspaceBusy)) return undefined;

    function handleBeforeUnload(event) {
      event.preventDefault();
      event.returnValue = "";
      return "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [onWorkspaceState, workspaceDirty, workspaceBusy]);

  function updateSetting(field, value) {
    setSettings((current) => ({ ...current, [field]: value }));
  }

  function updateThemeKey(themeKey) {
    const themeStyle = getPdfThemePreset(themeKey, activeCatalogKey);
    setSettings((current) => ({
      ...current,
      themeKey,
      pdfStyle: {
        ...defaultPdfStyle,
        ...current.pdfStyle,
        ...themeStyle
      }
    }));
  }

  function updatePdfStyle(field, value) {
    setSettings((current) => ({
      ...current,
      pdfStyle: {
        ...defaultPdfStyle,
        ...current.pdfStyle,
        [field]: value
      }
    }));
  }

  function getPdfOptions(nextSettings = settings) {
    return {
      ...nextSettings,
      catalogKey: activeCatalogKey,
      themeKey: nextSettings.themeKey,
      exchangeRate: Number(nextSettings.exchangeRate),
      pdfStyle: {
        ...defaultPdfStyle,
        ...nextSettings.pdfStyle
      },
      templateImages: {
        ...defaultTemplateImages,
        ...nextSettings.templateImages
      }
    };
  }

  async function saveCatalogSettings(nextSettings = settings, catalogKey = activeCatalogKey) {
    const rate = Number(nextSettings.exchangeRate);
    setMessage("");
    setError("");

    if (!Number.isFinite(rate) || rate <= 0) {
      setError("汇率必须大于 0。");
      return false;
    }

    setSavingSettings(true);
    try {
      const response = await fetch(`/api/catalog/settings?catalogKey=${encodeURIComponent(catalogKey)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...nextSettings,
          catalogKey,
          exchangeRate: rate
        })
      });
      const data = await response.json();

      if (!response.ok) throw new Error(data.error || "目录设置保存失败。");

      const persisted = normalizeSettings(data);
      // Keep edits made while the request was in flight as unsaved changes.
      setSettings(current => JSON.stringify(current) === JSON.stringify(nextSettings) ? persisted : current);
      setSavedSettings(JSON.stringify(persisted));
      setMessage("目录设置已保存。");
      return true;
    } catch (saveError) {
      setError(saveError.message);
      return false;
    } finally {
      setSavingSettings(false);
    }
  }

  function handleImageSelection(files) {
    for (const product of pendingProducts) URL.revokeObjectURL(product.previewUrl);

    const selectedFiles = Array.from(files || []).filter((file) => file.type.startsWith("image/"));
    const runId = imageOptimizationRunRef.current + 1;
    imageOptimizationRunRef.current = runId;
    const startNumber = getMaxRovonNumber(products) + 1;
    const nextPendingProducts = selectedFiles.map((file, index) => ({
      tempId: `${file.name}-${file.lastModified}-${index}`,
      id: formatProductId(startNumber + index),
      file,
      originalFile: file,
      previewUrl: URL.createObjectURL(file),
      priceRmb: uniformPrice,
      category: uniformCategory,
      status: "optimizing",
      error: ""
    }));

    setPendingProducts(nextPendingProducts);
    setImageOptimization({
      running: selectedFiles.length > 0,
      total: selectedFiles.length,
      started: 0,
      completed: 0,
      failed: 0
    });
    setMessage(selectedFiles.length ? "准备图片中..." : "");
    setError("");
    setUploadProgress({ ...emptyUploadProgress });

    if (selectedFiles.length === 0) return;

    optimizeSelectedImages(selectedFiles, runId);
  }

  async function optimizeSelectedImages(files, runId) {
    let nextIndex = 0;

    async function worker() {
      while (nextIndex < files.length) {
        const index = nextIndex;
        nextIndex += 1;

        const file = files[index];
        const tempId = `${file.name}-${file.lastModified}-${index}`;

        try {
          setImageOptimization((current) => ({
            ...current,
            started: Math.max(current.started, index + 1)
          }));

          const optimizedFile = await getOptimizedProductFile(file);
          if (imageOptimizationRunRef.current !== runId) return;

          const failed = optimizedFile.size > MAX_UPLOAD_IMAGE_BYTES;
          setPendingProducts((current) =>
            current.map((product) => {
              if (product.tempId !== tempId) return product;

              const nextPreviewUrl =
                optimizedFile === product.originalFile
                  ? product.previewUrl
                  : URL.createObjectURL(optimizedFile);

              if (nextPreviewUrl !== product.previewUrl) {
                URL.revokeObjectURL(product.previewUrl);
              }

              return {
                ...product,
                file: optimizedFile,
                previewUrl: nextPreviewUrl,
                status: failed ? "failed" : "ready",
                error: failed ? "图片仍然过大，请换一张更小的图片。" : ""
              };
            })
          );
          setImageOptimization((current) => ({
            ...current,
            completed: current.completed + 1,
            failed: current.failed + (failed ? 1 : 0)
          }));
        } catch (optimizeError) {
          if (imageOptimizationRunRef.current !== runId) return;

          setPendingProducts((current) =>
            current.map((product) =>
              product.tempId === tempId
                ? {
                    ...product,
                    status: "failed",
                    error: "图片处理失败，请换一张更小的图片。"
                  }
                : product
            )
          );
          setImageOptimization((current) => ({
            ...current,
            completed: current.completed + 1,
            failed: current.failed + 1
          }));
        }
      }
    }

    const workerCount = Math.min(IMAGE_OPTIMIZATION_CONCURRENCY, files.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    if (imageOptimizationRunRef.current !== runId) return;

    setImageOptimization((current) => ({ ...current, running: false }));
    setMessage("可以上传了。");
  }

  async function getOptimizedProductFile(file) {
    const cacheKey = `${file.name}-${file.size}-${file.lastModified}`;
    const cachedFile = optimizedImageCacheRef.current.get(cacheKey);
    if (cachedFile) return cachedFile;

    const optimizedFile = await optimizeProductImage(file);
    optimizedImageCacheRef.current.set(cacheKey, optimizedFile);
    return optimizedFile;
  }

  function updatePendingCategory(tempId, category) {
    setPendingProducts((current) =>
      current.map((product) => product.tempId === tempId ? { ...product, category } : product)
    );
  }

  function updatePendingPrice(tempId, priceRmb) {
    setPendingProducts((current) =>
      current.map((product) => product.tempId === tempId ? { ...product, priceRmb } : product)
    );
  }

  function removePendingProduct(tempId) {
    setPendingProducts((current) => {
      const product = current.find((item) => item.tempId === tempId);
      if (product) URL.revokeObjectURL(product.previewUrl);
      return current.filter((item) => item.tempId !== tempId);
    });
  }

  function applyUniformPrice() {
    const price = Number(uniformPrice);
    if (!Number.isFinite(price) || price <= 0) {
      setError("统一人民币价格必须大于 0。");
      return;
    }

    setPendingProducts((current) => current.map((product) => ({ ...product, priceRmb: uniformPrice })));
    setMessage("已将统一价格应用到全部待保存产品。");
    setError("");
  }

  function applyUniformCategory() {
    setPendingProducts((current) => current.map((product) => ({ ...product, category: uniformCategory })));
    setMessage("已将分类应用到全部待保存产品。");
    setError("");
  }

  async function savePendingProducts() {
    setMessage("");
    setError("");
    setUploadProgress({ ...emptyUploadProgress });

    const uploadableProducts = pendingProducts.filter((product) => product.status === "ready");

    if (uploadableProducts.length === 0) {
      if (hasOptimizingPendingProducts) {
        setMessage("正在等待图片处理完成...");
        return;
      }

      setError("请先选择产品图片。");
      return;
    }

    const invalidProduct = uploadableProducts.find((product) => {
      const price = Number(product.priceRmb);
      return !Number.isFinite(price) || price <= 0 || !productCategories.includes(product.category);
    });

    if (invalidProduct) {
      setError(`请为 ${invalidProduct.id} 输入有效的人民币价格。`);
      return;
    }

    setSaving(true);
    setUploadProgress({
      running: true,
      total: uploadableProducts.length,
      started: 0,
      completed: 0,
      succeeded: 0,
      failed: 0
    });
    setMessage(`准备上传 ${uploadableProducts.length} 张图片...`);

    try {
      const createdProducts = [];
      const savedTempIds = new Set();
      let failedCount = 0;

      for (let uploadIndex = 0; uploadIndex < uploadableProducts.length; uploadIndex += 1) {
        const product = uploadableProducts[uploadIndex];
        const uploadNumber = uploadIndex + 1;

        setPendingProducts((current) =>
          current.map((item) =>
            item.tempId === product.tempId
              ? { ...item, status: "uploading", error: "" }
              : item
          )
        );
        setUploadProgress((current) => ({
          ...current,
          started: Math.max(current.started, uploadNumber)
        }));
        setMessage(`正在上传第 ${uploadNumber} / ${uploadableProducts.length} 张`);

        try {
          if (product.file.size > MAX_UPLOAD_IMAGE_BYTES) {
            throw new Error("图片仍然过大，请换一张更小的图片。");
          }

          const data = new FormData();
          data.append("image", product.file);
          data.append("priceRmb", product.priceRmb);
          data.append("category", product.category);
          data.append("catalogKey", activeCatalogKey);

          const response = await fetch("/api/catalog/products", { method: "POST", body: data });
          const result = await readResponsePayload(response);

          if (!response.ok) {
            throw new Error(result.error || "上传失败。");
          }

          const createdProduct = Array.isArray(result) ? result[0] : result;
          if (!createdProduct?.id) {
            throw new Error("上传失败。");
          }

          createdProducts.push(createdProduct);
          savedTempIds.add(product.tempId);
          setPendingProducts((current) =>
            current.map((item) =>
              item.tempId === product.tempId
                ? { ...item, status: "saved", error: "已上传" }
                : item
            )
          );
          setUploadProgress((current) => ({
            ...current,
            completed: current.completed + 1,
            succeeded: current.succeeded + 1
          }));
        } catch (uploadError) {
          failedCount += 1;
          setPendingProducts((current) =>
            current.map((item) =>
              item.tempId === product.tempId
                ? {
                    ...item,
                    status: "failed",
                    error: uploadError.message || "上传失败。"
                  }
                : item
            )
          );
          setUploadProgress((current) => ({
            ...current,
            completed: current.completed + 1,
            failed: current.failed + 1
          }));
        }
      }

      setPendingProducts((current) => {
        return current.filter((product) => {
          if (savedTempIds.has(product.tempId)) {
            URL.revokeObjectURL(product.previewUrl);
            return false;
          }

          return true;
        });
      });
      setUniformPrice("");
      setUniformCategory(productCategories[0]);
      if (createdProducts.length) {
        setProducts((current) => sortByRmb([...current, ...createdProducts]));
      }
      setUploadProgress((current) => ({ ...current, running: false }));
      setMessage(
        `上传完成：已保存 ${createdProducts.length} 个产品${failedCount ? `，上传失败 ${failedCount} 张` : ""}${
          hasOptimizingPendingProducts ? "，还有图片正在处理中。" : "。"
        }`
      );
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setUploadProgress((current) => (
        current.running ? { ...current, running: false } : current
      ));
      setSaving(false);
    }
  }

  async function deleteProduct(product) {
    if (workspaceBusy) return;
    const confirmed = window.confirm(`确定删除 ${product.id} 吗？`);
    if (!confirmed) return;

    setError("");
    setMessage("");
    setDeleting(true);

    try {
      const response = await fetch(
        `/api/catalog/products/${encodeURIComponent(product.id)}?catalogKey=${encodeURIComponent(activeCatalogKey)}`,
        { method: "DELETE" }
      );
      const data = await response.json();

      if (!response.ok) throw new Error(data.error || "删除失败。");

      setProducts((current) => current.filter((item) => item.id !== product.id));
      setMessage(`${product.id} 已删除。`);
    } catch (deleteError) {
      setError(deleteError.message);
    } finally {
      setDeleting(false);
    }
  }

  async function exportPdf() {
    setExporting(true);
    setError("");
    setMessage("");

    try {
      const saved = await saveCatalogSettings(settings);
      if (!saved) return;

      await generateCatalogPdf(sortedProducts, {
        ...getPdfOptions(settings),
        fileName: "rovon-bag-catalog.pdf"
      });
      setMessage("PDF 已生成。");
    } catch (exportError) {
      setError(exportError.message || "PDF 生成失败。");
    } finally {
      setExporting(false);
    }
  }

  async function previewPdf() {
    setPreviewing(true);
    setError("");
    setMessage("");

    try {
      const saved = await saveCatalogSettings(settings);
      if (!saved) return;

      const blob = await createCatalogPdfBlob(sortedProducts, getPdfOptions(settings));
      const nextPreviewUrl = URL.createObjectURL(blob);
      setPreviewUrl((currentUrl) => {
        if (currentUrl) URL.revokeObjectURL(currentUrl);
        return nextPreviewUrl;
      });
      setMessage("PDF 预览已刷新。");
    } catch (previewError) {
      setError(previewError.message || "PDF 预览失败。");
    } finally {
      setPreviewing(false);
    }
  }

  async function uploadTemplateImage(slot, file) {
    if (!file) return;

    setUploadingTemplate(slot);
    setError("");
    setMessage("");

    try {
      const optimizedFile = await optimizeTemplateImage(file);
      const data = new FormData();
      data.append("slot", slot);
      data.append("image", optimizedFile);
      data.append("catalogKey", activeCatalogKey);

      const response = await fetch("/api/catalog/templates", { method: "POST", body: data });
      const result = await readResponsePayload(response);

      if (!response.ok) throw new Error(result.error || "模板图片上传失败。");

      const persisted = normalizeSettings(result.settings);
      // Template upload persists images only; preserve other local setting edits.
      setSettings(current => ({ ...current, templateImages: persisted.templateImages }));
      setSavedSettings(JSON.stringify(persisted));
      setTemplateVersion(Date.now());
      setMessage("模板图片已上传。");
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setUploadingTemplate("");
    }
  }

  function handleProductDragStart(event, productId) {
    if (workspaceBusy || isInteractiveDragTarget(event.target)) {
      event.preventDefault();
      return;
    }

    window.getSelection()?.removeAllRanges();
    setDraggingProductId(productId);
    pendingOrderRef.current = sortedProducts;
    previousOrderRef.current = products;
    dropCompletedRef.current = false;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", productId);
  }

  function handleProductRowMouseDown(event) {
    if (isInteractiveDragTarget(event.target)) return;
    window.getSelection()?.removeAllRanges();
  }

  function handleProductDragOver(event, targetId) {
    event.preventDefault();

    if (!draggingProductId || draggingProductId === targetId) return;

    setProducts((current) => {
      const currentOrder = sortByRmb(current);
      const movedProducts = applyManualOrder(moveProduct(currentOrder, draggingProductId, targetId));
      pendingOrderRef.current = movedProducts;
      return movedProducts;
    });
  }

  async function saveProductOrder(orderedProducts = sortedProducts) {
    setMessage("");
    setError("");

    const { ids, error: validationError } = getProductOrderIdsForSave(orderedProducts);

    if (validationError || ids.length !== products.length) {
      console.warn("Product order validation failed before save.", {
        submittedCount: ids.length,
        productCount: products.length,
        submittedIds: ids
      });
      setError("产品排序数据异常，请刷新页面后重试");
      return false;
    }

    setSavingOrder(true);

    try {
      const response = await fetch("/api/catalog/products", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reorder",
          catalogKey: activeCatalogKey,
          ids
        })
      });
      const data = await response.json();

      if (!response.ok) throw new Error(data.error || "产品排序保存失败，请刷新后重试。");

      if (Array.isArray(data)) {
        setProducts(data);
      }
      setHasUnsavedOrderChanges(false);
      setMessage("排序已保存");
      return true;
    } catch (orderError) {
      console.error("Failed to save product order.", orderError);
      setError("排序保存失败，请重试");
      return false;
    } finally {
      setSavingOrder(false);
    }
  }

  function handleProductDrop(event) {
    event.preventDefault();
    dropCompletedRef.current = true;
    const nextOrder = pendingOrderRef.current.length ? pendingOrderRef.current : sortedProducts;
    setDraggingProductId("");
    setProducts(nextOrder);
    setMessage("");
    setError("");
    setHasUnsavedOrderChanges(true);
  }

  function handleProductDragEnd() {
    if (!dropCompletedRef.current && previousOrderRef.current.length) {
      setProducts(previousOrderRef.current);
    }

    setDraggingProductId("");
    pendingOrderRef.current = [];
    previousOrderRef.current = [];
    dropCompletedRef.current = false;
  }

  async function resetManualOrder() {
    setSavingOrder(true);
    setMessage("");
    setError("");
    const previousProducts = products;
    const previousUnsavedOrderChanges = hasUnsavedOrderChanges;
    const nextProducts = sortByRmb(products.map((product) => ({ ...product, manualOrder: null })));
    setProducts(nextProducts);
    setHasUnsavedOrderChanges(false);

    try {
      const response = await fetch("/api/catalog/products", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resetManualOrder", catalogKey: activeCatalogKey })
      });
      const data = await response.json();

      if (!response.ok) throw new Error(data.error || "重置产品排序失败，请刷新后重试。");

      setHasUnsavedOrderChanges(false);
      setMessage("已重置手动排序，产品按人民币价格从高到低排列。");
    } catch (resetError) {
      console.error("Failed to reset product order.", resetError);
      setProducts(previousProducts);
      setHasUnsavedOrderChanges(previousUnsavedOrderChanges);
      setError(resetError.message);
    } finally {
      setSavingOrder(false);
    }
  }

  return (
    <div className="legacy-catalog">
      <fieldset disabled={workspaceBusy || loading} className="m-0 flex w-full min-w-0 flex-col gap-5 border-0 p-0">
        <header className="f-title">
          <div><p>STOCK HANDBAGS</p><h1>尾货女包</h1><span>批量上传产品图片，维护价格和排序，生成 PDF 产品手册。</span></div>
        </header>

        {message ? (
          <section className="flex animate-[fadeIn_180ms_ease-out] items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/90 p-3 text-sm text-emerald-800 shadow-sm">
            <CheckCircle2 className="h-4 w-4" />
            {message}
          </section>
        ) : null}

        {error ? (
          <section className="animate-[fadeIn_180ms_ease-out] rounded-lg border border-red-200 bg-red-50/90 p-3 text-sm text-red-800 shadow-sm">
            {error}
          </section>
        ) : null}

        <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700">当前手册类目</p>
            <h2 className="text-xl font-semibold text-slate-950">产品管理</h2>
            <p className="mt-1 text-sm text-slate-500">
              正在管理：<span className="font-semibold text-slate-700">{getCatalogLabel(activeCatalogKey)}</span>。上传、定价、排序和导出集中在一个工作台里完成。
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:items-end">
            <p className="text-xs font-semibold text-slate-500">切换手册类目</p>
            <div className="flex flex-wrap gap-2">
              {catalogOptions.map((catalog) => {
                const isActive = catalog.key === activeCatalogKey;

                return (
                  <button
                    key={catalog.key}
                    type="button"
                    onClick={() => handleCatalogChange(catalog.key)}
                    disabled={loading || saving || imageOptimization.running}
                    className={`h-9 rounded-lg border px-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                      isActive
                        ? "border-[#0f274a] bg-[#0f274a] text-white shadow-sm"
                        : "border-slate-200 bg-white/80 text-slate-600 hover:border-blue-200 hover:bg-blue-50"
                    }`}
                  >
                    {catalog.label}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-2 text-xs font-medium text-slate-600 sm:justify-end">
              <span className="rounded-full border border-slate-200 bg-white/80 px-3 py-1 shadow-sm">{getCatalogLabel(activeCatalogKey)}：{sortedProducts.length} 个产品</span>
              <span className="rounded-full border border-slate-200 bg-white/80 px-3 py-1 shadow-sm">{pendingProducts.length} 个待保存</span>
            </div>
          </div>
        </div>

        <section className="grid gap-5 xl:grid-cols-[400px_minmax(0,1fr)]">
          <section className={`${panelClass} h-fit overflow-hidden`}>
            <div className={`${panelHeaderClass} flex items-start gap-3`}>
              <div className={iconBoxClass}>
                <ImagePlus className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-950">批量添加产品</h2>
                <p className="mt-1 text-xs leading-5 text-slate-500">建议一次上传 6、12、18 张图片，方便自动分页排版。</p>
                <p className="mt-1 text-xs font-semibold text-blue-700">
                  上传的产品将加入：{getCatalogLabel(activeCatalogKey)}
                </p>
              </div>
            </div>

            <div className="p-4">
              <label className="block text-sm font-medium text-slate-700" htmlFor="images">
                产品图片
              </label>
              <label
                htmlFor="images"
                className="mt-2 flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-3 py-4 text-center text-sm transition hover:border-blue-300 hover:bg-blue-50/40"
              >
                <span className="inline-flex items-center gap-2 font-semibold text-slate-700">
                  <Upload className="h-4 w-4" />
                  选择产品图片
                </span>
                <span className="mt-1 text-xs text-slate-500">支持多选，图片会先在本地压缩后再上传。</span>
              </label>
              <input
                id="images"
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(event) => handleImageSelection(event.target.files)}
                className="sr-only"
              />

              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                  <label className="block">
                    <span className="text-sm font-medium text-slate-700">统一人民币价格</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={uniformPrice}
                  onChange={(event) => setUniformPrice(event.target.value)}
                  placeholder="35"
                      className={fieldControlClass}
                />
              </label>
              <button
                type="button"
                onClick={applyUniformPrice}
                disabled={pendingProducts.length === 0}
                    className={`${secondaryButtonClass} mt-0 sm:mt-7`}
              >
                应用到全部
              </button>
                </div>
            </div>

              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                  <label className="block">
                    <span className="text-sm font-medium text-slate-700">默认分类</span>
                <select
                  value={uniformCategory}
                  onChange={(event) => setUniformCategory(event.target.value)}
                      className={fieldControlClass}
                >
                  {productCategories.map((category) => (
                    <option key={category} value={category}>
                      {displayCategory(category)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={applyUniformCategory}
                disabled={pendingProducts.length === 0}
                    className={`${secondaryButtonClass} mt-0 sm:mt-7`}
              >
                应用分类
              </button>
                </div>
            </div>

            <button
              type="button"
              onClick={savePendingProducts}
              disabled={saving || pendingProducts.length === 0}
                className={`${primaryButtonClass} mt-5 w-full`}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {saving
                ? "上传中..."
                : !hasReadyPendingProducts && hasOptimizingPendingProducts
                  ? "等待图片处理..."
                  : "批量保存产品"}
            </button>
            </div>
          </section>

          <section className={`${panelClass} min-w-0 overflow-hidden`}>
            <div className={panelHeaderClass}>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-950">待保存产品</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    这些产品保存后会进入：{getCatalogLabel(activeCatalogKey)}。
                  </p>
                </div>
                <span className="w-fit rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-600 shadow-sm">
                  {pendingProducts.length} 个待处理
                </span>
              </div>
              {imageOptimization.total > 0 ? (
                <p className="mt-2 text-xs font-medium text-slate-600">
                  {imageOptimization.running
                      ? imageOptimization.completed === 0
                        ? imageOptimization.started > 0
                        ? `正在压缩 ${imageOptimization.started} / ${imageOptimization.total}...`
                        : "准备图片中..."
                      : `正在压缩 ${Math.min(imageOptimization.started, imageOptimization.total)} / ${imageOptimization.total}...`
                    : "可以上传"}
                  <span className="ml-2 text-slate-400">
                    图片处理：{imageOptimization.completed} / {imageOptimization.total}
                    {imageOptimization.failed ? `，${imageOptimization.failed} 个失败` : ""}
                  </span>
                </p>
              ) : null}
              {uploadProgress.total > 0 ? (
                <p className="mt-2 text-xs font-medium text-blue-700">
                  {uploadProgress.running
                    ? uploadProgress.started > 0
                      ? `正在上传第 ${Math.min(uploadProgress.started, uploadProgress.total)} / ${uploadProgress.total} 张`
                      : `准备上传 ${uploadProgress.total} 张图片...`
                    : `上传完成：已上传 ${uploadProgress.succeeded} / ${uploadProgress.total} 张`}
                  <span className="ml-2 text-slate-500">
                    已上传 {uploadProgress.succeeded} / {uploadProgress.total} 张
                    {uploadProgress.failed ? `，上传失败 ${uploadProgress.failed} 张` : ""}
                  </span>
                </p>
              ) : null}
            </div>

            {pendingProducts.length === 0 && imageOptimization.running ? (
              <div className="flex h-48 items-center justify-center px-6 text-center text-sm text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                准备图片中...
              </div>
            ) : pendingProducts.length === 0 ? (
              <div className="flex min-h-72 flex-col items-center justify-center px-6 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-dashed border-blue-200 bg-blue-50 text-blue-700">
                  <ImagePlus className="h-6 w-6" />
                </div>
                <h3 className="mt-4 text-base font-semibold text-slate-950">暂无待保存产品</h3>
                <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">
                  请选择多张产品图片后，在这里统一设置价格和分类；保存后会加入 {getCatalogLabel(activeCatalogKey)}。
                </p>
              </div>
            ) : (
              <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
                {pendingProducts.map((product) => {
                  const uploadStatus = getUploadStatus(product);

                  return (
                    <article key={product.tempId} className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition hover:shadow-md">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-950">{product.id}</h3>
                        <button
                          type="button"
                          onClick={() => removePendingProduct(product.tempId)}
                          disabled={product.status === "uploading"}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                          aria-label="移除待保存产品"
                          title="移除"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <img
                        src={product.previewUrl}
                        alt={product.id}
                        className="mt-3 h-36 w-full rounded-lg border border-slate-100 bg-slate-50 object-contain"
                      />
                      <p className={`mt-2 text-xs font-medium ${uploadStatus.className}`}>
                        {uploadStatus.label}
                      </p>
                      {product.error ? (
                        <p className="mt-1 text-xs leading-5 text-slate-500">{product.error}</p>
                      ) : null}
                      <label className="mt-3 block text-sm font-medium text-slate-700">
                        分类
                        <select
                          value={product.category}
                          onChange={(event) => updatePendingCategory(product.tempId, event.target.value)}
                          disabled={product.status === "uploading"}
                          className={fieldControlClass}
                        >
                          {productCategories.map((category) => (
                            <option key={category} value={category}>
                              {displayCategory(category)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="mt-3 block text-sm font-medium text-slate-700">
                        人民币价格
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={product.priceRmb}
                          onChange={(event) => updatePendingPrice(product.tempId, event.target.value)}
                          placeholder="35"
                          disabled={product.status === "uploading"}
                          className={fieldControlClass}
                        />
                      </label>
                      {settings.showUsd ? (
                        <p className="mt-2 text-sm text-slate-500">
                          USD ${calculateUsd(product.priceRmb, settings.exchangeRate)}
                        </p>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </section>

        <section className={`${panelClass} overflow-hidden`}>
          <div className={`${panelHeaderClass} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
            <div className="flex items-center gap-3">
              <div className={iconBoxClass}>
                <Package className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-slate-950">产品预览</h2>
                <div className="mt-1 flex flex-wrap gap-2 text-xs font-medium">
                  <span className="rounded-full bg-white px-2.5 py-1 text-slate-600 shadow-sm">
                    当前显示：{getCatalogLabel(activeCatalogKey)}产品，共 {sortedProducts.length} 个
                  </span>
                  <span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-700">
                    当前排序：{hasManualOrder ? "手动排序" : "价格从高到低"}
                  </span>
                  {hasUnsavedOrderChanges ? (
                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">
                      排序未保存
                    </span>
                  ) : null}
                  {savingOrder ? (
                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">正在保存排序...</span>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:items-end">
              <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 text-xs font-semibold text-slate-500 shadow-sm">
                <span className="px-2">列表密度</span>
                {[
                  { key: "comfortable", label: "舒适" },
                  { key: "compact", label: "紧凑" }
                ].map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => updateProductListDensity(option.key)}
                    className={`h-7 rounded-md px-2.5 transition ${
                      productListDensity === option.key
                        ? "bg-[#0f274a] text-white shadow-sm"
                        : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => saveProductOrder(sortedProducts)}
                disabled={!hasUnsavedOrderChanges || savingOrder || loading || sortedProducts.length === 0}
                className={primaryButtonClass}
              >
                {savingOrder ? "保存中..." : "保存当前排序"}
              </button>
              <button
                type="button"
                onClick={resetManualOrder}
                disabled={!hasManualOrder || savingOrder}
                className={secondaryButtonClass}
              >
                重置手动排序
              </button>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              正在加载产品
            </div>
          ) : sortedProducts.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center px-6 text-center text-sm text-slate-500">
              <Package className="mb-3 h-7 w-7 text-slate-300" />
              <p className="font-medium text-slate-700">当前类目还没有产品，请先上传产品图片。</p>
              <p className="mt-1 text-xs text-slate-400">当前显示：{getCatalogLabel(activeCatalogKey)}产品</p>
            </div>
          ) : (
            <div className="grid gap-0 divide-y divide-slate-100 bg-slate-50/40">
              {sortedProducts.map((product) => (
                <article
                  key={product.id}
                  draggable={!savingOrder}
                  style={noDragTextSelectionStyle}
                  onMouseDown={handleProductRowMouseDown}
                  onPointerDown={handleProductRowMouseDown}
                  onDragStart={(event) => handleProductDragStart(event, product.id)}
                  onDragOver={(event) => handleProductDragOver(event, product.id)}
                  onDrop={handleProductDrop}
                  onDragEnd={handleProductDragEnd}
                  className={`group grid transition sm:items-center ${
                    isCompactProductList
                      ? "gap-2 px-3 py-2 sm:grid-cols-[32px_72px_minmax(0,1fr)_40px]"
                      : "gap-3 px-4 py-3 sm:grid-cols-[36px_88px_minmax(0,1fr)_44px]"
                  } ${
                    draggingProductId === product.id
                      ? "relative z-10 cursor-grabbing bg-white opacity-95 shadow-[0_16px_36px_rgba(15,23,42,0.14)] ring-1 ring-blue-200"
                      : "cursor-grab bg-white hover:bg-blue-50/35 hover:shadow-sm"
                  }`}
                >
                  <div
                    style={noDragTextSelectionStyle}
                    className={`hidden items-center justify-center rounded-lg border border-transparent text-slate-300 transition group-hover:border-blue-100 group-hover:bg-white group-hover:text-blue-700 sm:flex ${
                      isCompactProductList ? "h-8 w-8" : "h-9 w-9"
                    }`}
                    title="拖拽排序"
                  >
                    <GripVertical className={isCompactProductList ? "h-4 w-4" : "h-5 w-5"} />
                  </div>
                  <ProductImage
                    src={catalogAssetUrl(product.image)}
                    alt={product.id}
                    style={noDragTextSelectionStyle}
                    className={`rounded-lg border border-slate-200 bg-slate-50 object-contain shadow-sm ${
                      isCompactProductList ? "h-20 w-20 sm:h-16 sm:w-16" : "h-24 w-24 sm:h-20 sm:w-20"
                    }`}
                  />
                  <div className="min-w-0" style={noDragTextSelectionStyle}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3
                        className={`break-all font-semibold text-slate-950 ${
                          isCompactProductList ? "text-sm" : "text-sm"
                        }`}
                        style={noDragTextSelectionStyle}
                      >
                        {product.id}
                      </h3>
                      <span
                        className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600"
                        style={noDragTextSelectionStyle}
                      >
                        {displayCategory(product.category)}
                      </span>
                    </div>
                    <div
                      className={`flex flex-wrap items-center text-slate-600 ${
                        isCompactProductList ? "mt-1 gap-x-3 gap-y-0.5 text-xs" : "mt-2 gap-x-4 gap-y-1 text-sm"
                      }`}
                      style={noDragTextSelectionStyle}
                    >
                      <span
                        className={isCompactProductList ? "text-sm font-bold" : "font-bold"}
                        style={{
                          ...noDragTextSelectionStyle,
                          color: settings.pdfStyle?.rmbPriceColor || defaultPdfStyle.rmbPriceColor
                        }}
                      >
                        RMB {"\u00a5"}{formatRmb(product.priceRmb)}
                      </span>
                      {settings.showUsd ? (
                        <span style={noDragTextSelectionStyle}>
                          USD ${calculateUsd(product.priceRmb, settings.exchangeRate)}
                        </span>
                      ) : null}
                      <span className="text-slate-400" style={noDragTextSelectionStyle}>
                        添加日期：{product.createdAt}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    draggable={false}
                    onMouseDown={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                    onDragStart={(event) => event.preventDefault()}
                    onClick={() => deleteProduct(product)}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-transparent text-slate-400 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                    aria-label="删除"
                    title="删除"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className={`${panelClass} overflow-hidden`}>
          <div className={`${panelHeaderClass} flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between`}>
            <div>
              <h2 className="text-base font-semibold text-slate-950">PDF 预览 / 导出</h2>
              <p className="mt-1 text-xs text-slate-500">
                预览会使用当前 {getCatalogLabel(activeCatalogKey)} 产品、排序、汇率、模板图片和样式设置。
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={previewPdf}
                disabled={previewing || sortedProducts.length === 0}
                className={secondaryButtonClass}
              >
                {previewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
                预览 PDF
              </button>
              <button
                type="button"
                onClick={exportPdf}
                disabled={exporting || sortedProducts.length === 0}
                className={primaryButtonClass}
              >
                {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                生成 / 下载 PDF
              </button>
            </div>
          </div>
          <div className="p-4">
            {previewUrl ? (
              <iframe
                src={previewUrl}
                title="PDF 预览"
                className="h-[720px] w-full rounded-lg border border-slate-200 bg-slate-50"
              />
            ) : (
              <div className="flex h-72 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50/80 px-6 text-center">
                <Eye className="h-7 w-7 text-slate-300" />
                <p className="mt-3 text-sm text-slate-500">点击“预览 PDF”后，这里会显示最新目录。</p>
              </div>
            )}
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-blue-700" />
            <h2 className="text-lg font-semibold text-slate-950">目录设置</h2>
          </div>

          <SettingsCard title={`${getCatalogLabel(activeCatalogKey)}基础设置`}>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Field label="目录年份" value={settings.catalogYear} onChange={(value) => updateSetting("catalogYear", value)} placeholder="2026" />
              <Field label="封面标题" value={settings.coverTitle} onChange={(value) => updateSetting("coverTitle", value)} placeholder="2026 BAG COLLECTION" />
              <Field label="汇率" type="number" value={settings.exchangeRate} onChange={(value) => updateSetting("exchangeRate", value)} placeholder="7.20" />
              <Field label="WhatsApp" value={settings.whatsapp} onChange={(value) => updateSetting("whatsapp", value)} placeholder="+86" />
              <Field label="Email" value={settings.email} onChange={(value) => updateSetting("email", value)} placeholder="sales@example.com" />
              <label className="block">
                <span className="text-sm font-medium text-slate-700">产品页风格</span>
                <select
                  value={settings.themeKey || "classic_handbag"}
                  onChange={(event) => updateThemeKey(event.target.value)}
                  className={fieldControlClass}
                >
                  {THEME_OPTIONS.map((theme) => (
                    <option key={theme.key} value={theme.key}>
                      {theme.label}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  产品页风格只影响中间产品页，不影响封面、介绍页和结尾页。
                </p>
              </label>
              <CheckboxField
                label="显示美元价格"
                checked={Boolean(settings.showUsd)}
                onChange={(checked) => updateSetting("showUsd", checked)}
              />
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => saveCatalogSettings(settings)}
                disabled={savingSettings}
                className={primaryButtonClass}
              >
                {savingSettings ? "保存中..." : "保存设置"}
              </button>
            </div>
          </SettingsCard>
        </section>

        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <FileImage className="h-5 w-5 text-blue-700" />
            <h2 className="text-lg font-semibold text-slate-950">{getCatalogLabel(activeCatalogKey)}模板页</h2>
          </div>

          <SettingsCard title={`${getCatalogLabel(activeCatalogKey)}模板页设置`}>
            {hasTemplateFallbacks ? (
              <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                当前类目暂未上传完整独立模板，正在使用默认模板。
              </div>
            ) : activeCatalogKey !== defaultCatalogKey && settingsLoaded ? (
              <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                当前类目已使用独立模板。
              </div>
            ) : null}
            {!settingsLoaded ? (
              <div className="grid gap-4 md:grid-cols-3">
                {templateSlots.map((template) => (
                  <TemplateSkeleton key={template.key} label={template.label} />
                ))}
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-3">
                {templateSlots.map((template) => (
                  <TemplateUploader
                    key={template.key}
                    template={template}
                    imagePath={settings.templateImages?.[template.key] || ""}
                    isUsingFallback={
                      activeCatalogKey !== defaultCatalogKey &&
                      !isCatalogSpecificTemplate(settings.templateImages?.[template.key], activeCatalogKey)
                    }
                    dataSource={dataSource}
                    version={templateVersion}
                    uploading={uploadingTemplate === template.key}
                    onUpload={uploadTemplateImage}
                  />
                ))}
              </div>
            )}
          </SettingsCard>
        </section>

        <details className="space-y-4">
          <summary className={`${panelClass} cursor-pointer list-none p-4 text-base font-semibold text-slate-950 transition hover:border-blue-200 hover:bg-blue-50/30 marker:hidden`}>
            高级 PDF 样式设置
          </summary>
          <div className="grid gap-4 xl:grid-cols-2">
            <SettingsCard title="产品编号设置">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <CheckboxField
                  label="显示产品编号"
                  checked={settings.pdfStyle?.showProductNumber !== false}
                  onChange={(checked) => updatePdfStyle("showProductNumber", checked)}
                />
                <FontFamilyField
                  label="产品编号字体"
                  value={settings.pdfStyle?.productNumberFontFamily}
                  onChange={(value) => updatePdfStyle("productNumberFontFamily", value)}
                />
                <Field label="产品编号字号" type="number" value={settings.pdfStyle?.productNumberFontSize} onChange={(value) => updatePdfStyle("productNumberFontSize", value)} placeholder="10" />
                <ColorField label="产品编号颜色" value={settings.pdfStyle?.productNumberColor} onChange={(value) => updatePdfStyle("productNumberColor", value)} />
                <FontWeightField
                  label="产品编号字重"
                  value={settings.pdfStyle?.productNumberFontWeight}
                  onChange={(value) => updatePdfStyle("productNumberFontWeight", value)}
                />
              </div>
            </SettingsCard>

            <SettingsCard title="价格样式设置">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <ColorField label="人民币价格颜色" value={settings.pdfStyle?.rmbPriceColor} onChange={(value) => updatePdfStyle("rmbPriceColor", value)} />
                <FontFamilyField
                  label="人民币字体"
                  value={settings.pdfStyle?.rmbFontFamily}
                  onChange={(value) => updatePdfStyle("rmbFontFamily", value)}
                />
                <Field label="人民币字号" type="number" value={settings.pdfStyle?.rmbPriceFontSize} onChange={(value) => updatePdfStyle("rmbPriceFontSize", value)} placeholder="24" />
                <FontWeightField
                  label="人民币字重"
                  value={settings.pdfStyle?.rmbFontWeight}
                  onChange={(value) => updatePdfStyle("rmbFontWeight", value)}
                />
                <ColorField label="美元价格颜色" value={settings.pdfStyle?.usdPriceColor} onChange={(value) => updatePdfStyle("usdPriceColor", value)} />
                <FontFamilyField
                  label="美元字体"
                  value={settings.pdfStyle?.usdFontFamily}
                  onChange={(value) => updatePdfStyle("usdFontFamily", value)}
                />
                <Field label="美元字号" type="number" value={settings.pdfStyle?.usdPriceFontSize} onChange={(value) => updatePdfStyle("usdPriceFontSize", value)} placeholder="12" />
                <FontWeightField
                  label="美元字重"
                  value={settings.pdfStyle?.usdFontWeight}
                  onChange={(value) => updatePdfStyle("usdFontWeight", value)}
                />
              </div>
            </SettingsCard>

            <SettingsCard title="产品页样式设置">
              <div className="grid gap-4 md:grid-cols-3">
                <ColorField label="产品页背景" value={settings.pdfStyle?.productPageBackgroundColor} onChange={(value) => updatePdfStyle("productPageBackgroundColor", value)} />
                <ColorField label="产品卡片背景" value={settings.pdfStyle?.productCardBackgroundColor} onChange={(value) => updatePdfStyle("productCardBackgroundColor", value)} />
                <ColorField label="产品卡片边框" value={settings.pdfStyle?.productCardBorderColor} onChange={(value) => updatePdfStyle("productCardBorderColor", value)} />
              </div>
            </SettingsCard>

            <SettingsCard title="页眉页脚设置">
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="页眉文字" value={settings.pdfStyle?.headerText} onChange={(value) => updatePdfStyle("headerText", value)} placeholder="CASON HANDBAG COLLECTION" />
                <ColorField label="页眉文字颜色" value={settings.pdfStyle?.headerTextColor} onChange={(value) => updatePdfStyle("headerTextColor", value)} />
                <Field label="页眉字号" type="number" value={settings.pdfStyle?.headerFontSize} onChange={(value) => updatePdfStyle("headerFontSize", value)} placeholder="10" />
                <ColorField label="页脚文字颜色" value={settings.pdfStyle?.footerTextColor} onChange={(value) => updatePdfStyle("footerTextColor", value)} />
              </div>
            </SettingsCard>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => saveCatalogSettings(settings)}
              disabled={savingSettings}
              className={primaryButtonClass}
            >
              {savingSettings ? "保存中..." : settingsDirty ? "保存高级设置（未保存）" : "保存高级设置"}
            </button>
          </div>
        </details>
      </fieldset>
    </div>
  );
}

function SettingsCard({ title, children, icon }) {
  return (
    <section className={`${panelClass} p-4 transition hover:shadow-md`}>
      <div className="mb-4 flex items-center gap-2">
        {icon}
        <h3 className="text-base font-semibold text-slate-950">{title}</h3>
      </div>
      {children}
    </section>
  );
}

function CheckboxField({ label, checked, onChange }) {
  return (
    <label className="flex h-10 items-center gap-3 self-end rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 shadow-sm transition hover:border-blue-200">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
      />
      {label}
    </label>
  );
}

function Field({ label, value, onChange, placeholder, type = "text" }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <input
        type={type}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className={fieldControlClass}
      />
    </label>
  );
}

function ColorField({ label, value, onChange }) {
  const color = value || "#000000";

  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <div className="mt-2 grid grid-cols-[44px_minmax(0,1fr)] gap-2">
        <input
          type="color"
          value={color}
          onChange={(event) => onChange(event.target.value)}
          className="h-10 w-11 rounded-lg border border-slate-200 bg-white p-1 shadow-sm"
          aria-label={label}
        />
        <input
          type="text"
          value={color}
          onChange={(event) => onChange(event.target.value)}
          className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm uppercase outline-none transition focus:border-blue-600 focus:ring-[3px] focus:ring-blue-100"
        />
      </div>
    </label>
  );
}

function FontFamilyField({ label, value, onChange }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <select
        value={value || "Helvetica"}
        onChange={(event) => onChange(event.target.value)}
        className={fieldControlClass}
      >
        {pdfFontFamilies.map((fontFamily) => (
          <option key={fontFamily} value={fontFamily}>
            {fontFamily}
          </option>
        ))}
      </select>
    </label>
  );
}

function FontWeightField({ label, value, onChange }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <select
        value={value || 400}
        onChange={(event) => onChange(Number(event.target.value))}
        className={fieldControlClass}
      >
        <option value={400}>400</option>
        <option value={600}>600</option>
        <option value={700}>700</option>
      </select>
    </label>
  );
}

function ProductImage({ src, alt, className, style }) {
  const [missing, setMissing] = useState(!src);

  if (missing) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-slate-50 px-2 text-center text-xs font-medium text-slate-400`}
        style={style}
      >
        图片缺失
      </div>
    );
  }

  return (
    <img
      src={catalogAssetUrl(src)}
      alt={alt}
      className={className}
      draggable={false}
      style={style}
      onError={() => setMissing(true)}
    />
  );
}

function TemplateSkeleton({ label }) {
  return (
    <article className="flex min-h-[360px] flex-col rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <h3 className="text-sm font-semibold text-slate-950">{label}</h3>
      <div className="mt-3 aspect-[1/1.414] animate-pulse rounded-lg border border-slate-200 bg-slate-100" />
      <div className="mt-3 h-10 animate-pulse rounded-lg bg-slate-100" />
      <p className="mt-2 text-xs text-slate-400">正在加载模板...</p>
    </article>
  );
}

function TemplateUploader({ template, imagePath, isUsingFallback = false, dataSource, version, uploading, onUpload }) {
  const isSupabaseLocalFallback = dataSource === "supabase" && String(imagePath || "").startsWith("/catalog-templates/");
  const normalizedImagePath = isSupabaseLocalFallback ? "" : String(imagePath || "").trim();
  const [missing, setMissing] = useState(!normalizedImagePath);
  const imageSrc = normalizedImagePath ? `${normalizedImagePath}?v=${version}` : "";
  const fileName = getTemplateFileName(normalizedImagePath);
  const inputId = `template-${template.key}-upload`;

  useEffect(() => {
    setMissing(!normalizedImagePath);
  }, [normalizedImagePath, version]);

  const status = uploading
    ? "上传中..."
    : !normalizedImagePath
      ? "未设置"
      : missing
        ? "缺失"
        : isUsingFallback
          ? "使用默认模板"
          : "已上传";

  return (
    <article className="flex min-h-[360px] flex-col rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition hover:shadow-md">
      <h3 className="text-sm font-semibold text-slate-950">{template.label}</h3>
      <div className="mt-3 aspect-[1/1.414] overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
        {imageSrc && !missing ? (
          <img
            src={catalogAssetUrl(imageSrc)}
            alt={template.label}
            className="h-full w-full object-contain"
            onError={() => setMissing(true)}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center px-4 text-center text-xs font-medium text-slate-400">
            {missing && normalizedImagePath ? "图片缺失" : "暂无模板图片"}
          </div>
        )}
      </div>
      <label className="mt-3 block" htmlFor={inputId}>
        <span className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-blue-200 hover:bg-blue-50">
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {uploading ? "上传中..." : "上传 / 替换模板"}
        </span>
        <input
          id={inputId}
          type="file"
          accept="image/jpeg,image/png"
          disabled={uploading}
          onChange={(event) => onUpload(template.key, event.target.files?.[0])}
          className="sr-only"
        />
      </label>
      <div className="mt-auto pt-2">
        <p className={`text-xs font-medium ${isUsingFallback && !missing ? "text-amber-700" : "text-slate-500"}`}>
          {status}
        </p>
        {fileName ? (
          <p className="mt-1 truncate text-xs text-slate-400" title={fileName}>
            {fileName}
          </p>
        ) : null}
      </div>
    </article>
  );
}

function getTemplateFileName(imagePath) {
  if (!imagePath) return "";

  try {
    const parsedUrl = new URL(imagePath, "http://localhost");
    const pathname = parsedUrl.pathname;
    return decodeURIComponent(pathname.split("/").filter(Boolean).pop() || "");
  } catch {
    return String(imagePath).split("/").filter(Boolean).pop() || "";
  }
}
