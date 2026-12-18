"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { compressImageInBrowser } from "@/lib/catalog/browserImage";
import { catalogFetch as fetch, setCatalogWorkspaceUser } from "@/lib/catalog/catalogSession";
import { emptyProduct } from "@/lib/catalog/factoryCatalog";
import { factoryProductLabel, factorySkuReserved } from "@/lib/catalog/factorySku";
import {
  clearFactorySelection,
  persistFactorySelection,
  restoreFactorySelection,
  SELECTION_STORAGE_KEY,
} from "@/lib/catalog/factorySelection";
import { normalizeWhatsAppChannels } from "@/lib/catalog/whatsappChannels";

export async function catalogApi(url: string, options?: RequestInit) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(data.error || "操作失败，请重试。"), {
      status: response.status,
      errors: data.errors,
      warnings: data.warnings,
    });
  }
  return data;
}

export const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const prepareFactoryImage = (file: File) =>
  compressImageInBrowser(file, {
    allowedTypes: ["image/jpeg", "image/png", "image/webp"],
    invalidTypeMessage: "请选择 20MB 内 JPG、PNG 或 WebP 原图。",
    maxInputBytes: 20 * 1024 * 1024,
    maxWidth: 1600,
    maxHeight: 1600,
    quality: 0.9,
    maxOutputBytes: 3 * 1024 * 1024,
    maxOutputMessage: "图片压缩后仍超过 3MB，请使用较小图片。",
    fileName: "product.jpg",
  });

export async function uploadCompressedFactoryImage(file: File) {
  const form = new FormData();
  form.set("image", await prepareFactoryImage(file));
  return catalogApi("/api/catalog/factory/images", { method: "POST", body: form });
}

export function downloadPdfFile(pdf: { url: string; fileName: string }) {
  const a = document.createElement("a");
  a.href = pdf.url;
  a.download = pdf.fileName;
  a.click();
}

export async function streamFactoryPdfs({
  body,
  catalogLabel,
  source,
  onProgress,
}: {
  body: Record<string, unknown>;
  catalogLabel: (category: string) => string;
  source: string;
  onProgress: (text: string) => void;
}) {
  onProgress("正在检查资料和读取图片…");
  const r = await fetch("/api/catalog/factory/pdf", jsonBody("POST", body));
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new Error(
      [
        e.error,
        ...(e.errors || []).map((x: { sku: string; message: string }) => `${x.sku}: ${x.message}`),
        ...(e.warnings || []).map((x: { sku: string; message: string }) => `${x.sku}: ${x.message}`),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  if (!r.body) throw new Error("PDF 流不可用，请重试。");
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  const chunks = new Map<string, Uint8Array[]>();
  const files: Array<{ source: string; category: string; fileName: string; currencyPlan: unknown; url: string }> = [];
  let buffer = "";
  let complete = false;
  let currencyPlan: unknown;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let end: number;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const event = JSON.parse(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (event.type === "currencies") currencyPlan = event.plan;
        if (event.type === "progress") {
          onProgress(`${catalogLabel(event.category)}：已排版 ${event.done} / ${event.total} 款`);
        }
        if (event.type === "chunk") {
          if (!chunks.has(event.category)) chunks.set(event.category, []);
          chunks.get(event.category)!.push(Uint8Array.from(atob(event.data), (c) => c.charCodeAt(0)));
        }
        if (event.type === "error") throw new Error(event.message);
        if (event.type === "done") {
          const parts = (chunks.get(event.category) || []) as BlobPart[];
          files.push({
            source,
            category: event.category,
            fileName: event.fileName,
            currencyPlan,
            url: URL.createObjectURL(new Blob(parts, { type: "application/pdf" })),
          });
          chunks.delete(event.category);
        }
        if (event.type === "complete") complete = event.count === files.length;
      }
    }
    if (!complete || !files.length) throw new Error("PDF 生成中断，请重试。");
    return files;
  } catch (e) {
    for (const file of files) URL.revokeObjectURL(file.url);
    try {
      await reader.cancel();
    } catch {}
    throw e;
  }
}

const COPY_WA_STORAGE_KEY = "rovon_catalog_copy_wa_code";
const COPY_WA_EVENT = "rovon-catalog-copy-wa-change";

const subscribeCopyWa = (onStoreChange: () => void) => {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === COPY_WA_STORAGE_KEY) onStoreChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(COPY_WA_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(COPY_WA_EVENT, onStoreChange);
  };
};

const readCopyWaSnapshot = () => {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(COPY_WA_STORAGE_KEY) || "";
  } catch {
    return "";
  }
};

export function useCopyWaCode(settings: unknown) {
  const copyWaCode = useSyncExternalStore(subscribeCopyWa, readCopyWaSnapshot, () => "");
  const changeCopyWaCode = useCallback((code: string) => {
    try {
      if (code) window.localStorage.setItem(COPY_WA_STORAGE_KEY, code);
      else window.localStorage.removeItem(COPY_WA_STORAGE_KEY);
      window.dispatchEvent(new Event(COPY_WA_EVENT));
    } catch {}
  }, []);
  const savedWhatsAppChannels = useMemo(() => normalizeWhatsAppChannels(settings || {}), [settings]);
  const activeCopyWaCode = useMemo(
    () => (savedWhatsAppChannels.some((c: { code: string }) => c.code === copyWaCode) ? copyWaCode : ""),
    [savedWhatsAppChannels, copyWaCode],
  );
  return { savedWhatsAppChannels, activeCopyWaCode, changeCopyWaCode };
}

const SELECTION_CHANGE_EVENT = "rovon-factory-selection-change";

const subscribeSelection = (onStoreChange: () => void) => {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === SELECTION_STORAGE_KEY) onStoreChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(SELECTION_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(SELECTION_CHANGE_EVENT, onStoreChange);
  };
};

export function useFactorySelectionStorage(userId: string) {
  const [storageError, setStorageError] = useState(false);
  const raw = useSyncExternalStore(
    subscribeSelection,
    () => {
      if (typeof window === "undefined") return "";
      try {
        return window.sessionStorage.getItem(SELECTION_STORAGE_KEY) || "";
      } catch {
        return "";
      }
    },
    () => "",
  );
  const exportIds = useMemo<string[]>(() => {
    if (typeof window === "undefined" || !raw) return [];
    try {
      return restoreFactorySelection(window.sessionStorage, userId);
    } catch {
      return [];
    }
  }, [raw, userId]);

  const writeIds = useCallback(
    (nextIds: string[]) => {
      if (typeof window === "undefined") return;
      try {
        const ok = persistFactorySelection(window.sessionStorage, userId, nextIds);
        setStorageError(!ok);
        window.dispatchEvent(new Event(SELECTION_CHANGE_EVENT));
      } catch {
        setStorageError(true);
      }
    },
    [userId],
  );

  const clearIds = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      clearFactorySelection(window.sessionStorage);
      setStorageError(false);
      window.dispatchEvent(new Event(SELECTION_CHANGE_EVENT));
    } catch {
      setStorageError(true);
    }
  }, []);

  return { exportIds, setExportIds: writeIds, clearExportIds: clearIds, storageError };
}

export function useCatalogUser(userId: string) {
  useEffect(() => {
    setCatalogWorkspaceUser(userId);
  }, [userId]);
}

export function useBeforeUnloadGuard(shouldBlock: boolean) {
  useEffect(() => {
    if (!shouldBlock) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [shouldBlock]);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function useFactoryProductEditor({
  registry,
  busyRef,
  setBusy,
  setProducts,
  setNotice,
  setError,
  onSaved,
}: {
  registry: { categories: any[]; materials: any[] };
  busyRef: React.MutableRefObject<boolean>;
  setBusy: (value: boolean) => void;
  setProducts: React.Dispatch<React.SetStateAction<any[]>>;
  setNotice: (text: string) => void;
  setError: (text: string) => void;
  onSaved?: (id: string) => void;
}) {
  const [draft, setDraft] = useState<any>(null);
  const [baseline, setBaseline] = useState("");
  const [creatingProduct, setCreatingProduct] = useState(false);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const editorReturnRef = useRef<{ x: number; y: number; focus: Element | null } | null>(null);
  const issueRequestRef = useRef<string | null>(null);
  const issueReceiptRef = useRef<string | null>(null);

  const dirty = Boolean(draft) && JSON.stringify(draft) !== baseline;
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  const openEditor = useCallback(
    (product?: any) => {
      const firstCategory = registry.categories.find((c) => c.active)?.key || registry.categories[0]?.key || "travel";
      const firstMaterial = registry.materials.find((m) => m.active)?.key || registry.materials[0]?.key || "pu";
      const value = structuredClone(product || emptyProduct(firstCategory, firstMaterial));
      issueRequestRef.current = null;
      editorReturnRef.current = { x: window.scrollX, y: window.scrollY, focus: document.activeElement };
      setCreatingProduct(!product);
      setDraft(value);
      setBaseline(JSON.stringify(value));
      setError("");
    },
    [registry, setError],
  );

  const closeEditor = useCallback(() => {
    if (busyRef.current) return;
    if (dirtyRef.current && !window.confirm("有未保存修改，确认放弃这些修改？")) return;
    setDraft(null);
  }, [busyRef]);

  useLayoutEffect(() => {
    const returnTo = editorReturnRef.current;
    if (!draft) {
      if (returnTo) {
        if (returnTo.focus && (returnTo.focus as HTMLElement).isConnected) {
          (returnTo.focus as HTMLElement).focus({ preventScroll: true });
        }
        window.scrollTo({ left: returnTo.x, top: returnTo.y, behavior: "instant" as ScrollBehavior });
        editorReturnRef.current = null;
      }
      return;
    }
    const previousOverflow = document.body.style.overflow;
    const previousAnchor = document.documentElement.style.overflowAnchor;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflowAnchor = "none";
    editorRef.current?.querySelector<HTMLInputElement>('input[type="text"]')?.focus({ preventScroll: true });
    if (returnTo) window.scrollTo({ left: returnTo.x, top: returnTo.y, behavior: "instant" as ScrollBehavior });
    return () => {
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflowAnchor = previousAnchor;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(draft)]);

  useLayoutEffect(() => {
    if (!draft?.numbered || issueReceiptRef.current !== draft.id) return;
    issueReceiptRef.current = null;
    const editor = editorRef.current;
    const body = editor?.querySelector(".f-editor-body");
    const sku = editor?.querySelector<HTMLElement>("[data-editor-sku]");
    if (!body || !sku) return;
    body.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    const bounds = sku.parentElement!.getBoundingClientRect();
    const viewport = body.getBoundingClientRect();
    if (bounds.bottom > viewport.bottom || bounds.top < viewport.top) {
      const top = Math.max(0, body.scrollTop + bounds.top - viewport.top - 16);
      body.scrollTo({ top, behavior: "instant" as ScrollBehavior });
    }
    sku.focus({ preventScroll: true });
  }, [draft?.id, draft?.numbered, draft?.sku]);

  useEffect(() => {
    if (!draft) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeEditor();
      }
      if (e.key === "Tab") {
        const nodes = Array.from(
          editorRef.current?.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input:not(:disabled),select:not(:disabled)",
          ) || [],
        );
        if (e.shiftKey && document.activeElement === nodes[0]) {
          e.preventDefault();
          nodes.at(-1)?.focus();
        }
        if (!e.shiftKey && document.activeElement === nodes.at(-1)) {
          e.preventDefault();
          nodes[0]?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(draft), closeEditor]);

  const change = useCallback((field: string, value: unknown) => {
    setDraft((d: any) => ({ ...d, [field]: value }));
  }, []);

  const variant = useCallback((index: number, field: string, value: unknown) => {
    setDraft((d: any) => ({
      ...d,
      variants: d.variants.map((v: any, i: number) => (i === index ? { ...v, [field]: value } : v)),
    }));
  }, []);

  const moveColor = useCallback(
    (index: number, offset: number) => {
      setDraft((d: any) => {
        const colors = [...d.colors];
        [colors[index], colors[index + offset]] = [colors[index + offset], colors[index]];
        return { ...d, colors };
      });
    },
    [],
  );

  const uploadProductImages = useCallback(
    async (files: File[]) => {
      if (busyRef.current || !files.length || !draft) return;
      if (draft.images.length + files.length > 8) {
        setError(`每款最多 8 张图，本次还可添加 ${8 - draft.images.length} 张。`);
        return;
      }
      busyRef.current = true;
      setBusy(true);
      setError("");
      const uploaded: string[] = [];
      const failed: string[] = [];
      try {
        for (const file of files) {
          try {
            const { url } = await uploadCompressedFactoryImage(file);
            uploaded.push(url);
          } catch (error) {
            failed.push(`${file.name}（${error instanceof Error ? error.message : "上传失败"}）`);
          }
        }
        if (uploaded.length) {
          setDraft((current: any) => ({
            ...current,
            images: [...current.images, ...uploaded],
            mainImage: current.mainImage || uploaded[0],
          }));
        }
        if (failed.length) setError(`上传失败，可单独重试：${failed.join("、")}`);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [busyRef, draft, setBusy, setError],
  );

  const save = useCallback(
    async (mode?: string) => {
      if (busyRef.current || !draft) return;
      busyRef.current = true;
      setBusy(true);
      setError("");
      try {
        const value: any = { ...draft, listed: mode === "list" ? true : draft.listed, issueSku: mode === "issue" };
        if (value.issueSku && !draft.id) {
          issueRequestRef.current ??= crypto.randomUUID();
          value.issueRequestId = issueRequestRef.current;
        }
        const p = await catalogApi(
          draft.id ? `/api/catalog/factory/products/${draft.id}` : "/api/catalog/factory/products",
          jsonBody(draft.id ? "PATCH" : "POST", value),
        );
        setProducts((items) => (items.some((x) => x.id === p.id) ? items.map((x) => (x.id === p.id ? p : x)) : [p, ...items]));
        onSaved?.(p.id);
        const resultText = mode === "issue" ? (factorySkuReserved(p) ? " 已预留货号" : " 已发放正式货号") : " 已保存";
        setNotice(`${factoryProductLabel(p, registry)}${resultText}${p.listed ? "，目录已上架" : "，目录未上架"}。`);
        if (mode === "next") {
          const category = registry.categories.some((c) => c.key === p.category && c.active)
            ? p.category
            : registry.categories.find((c) => c.active)?.key || "travel";
          const material = registry.materials.some((m) => m.key === p.material && m.active)
            ? p.material
            : registry.materials.find((m) => m.active)?.key || "pu";
          const next = { ...emptyProduct(category, material, p.listed), gender: p.gender };
          issueRequestRef.current = null;
          setCreatingProduct(true);
          setDraft(next);
          setBaseline(JSON.stringify(next));
        } else if (mode === "keep" || mode === "issue") {
          const next = mode === "issue" ? { ...p, listed: value.listed } : p;
          if (mode === "issue") issueReceiptRef.current = p.id;
          setDraft(next);
          setBaseline(JSON.stringify(next));
        } else {
          setDraft(null);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "保存失败，请重试。");
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [busyRef, draft, onSaved, registry, setBusy, setError, setNotice, setProducts],
  );

  return {
    draft,
    dirty,
    creatingProduct,
    editorRef,
    openEditor,
    closeEditor,
    change,
    variant,
    moveColor,
    uploadProductImages,
    save,
  };
}
