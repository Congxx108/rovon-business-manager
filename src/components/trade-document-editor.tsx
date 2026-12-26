"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRightLeft,
  Ban,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  History,
  PanelRightClose,
  RefreshCw,
  Save,
  Send,
  Sparkles,
} from "lucide-react";
import { detailReturnHref } from "@/components/list-position";
import { milestones } from "@/lib/fulfillment";
import { CatalogPicker } from "@/components/catalog-picker";
import { ExchangeRateStrip } from "@/components/exchange-rate-strip";
import { OrderCombobox, type OrderOption } from "@/components/order-combobox";
import { OrderQuickTrigger } from "@/components/order-quick-drawer";
import { SlideOverDrawer } from "@/components/slide-over-drawer";
import { TradeDocumentItemsTable } from "@/components/trade-document-items-table";
import {
  TradeDocumentLivePreview,
  type PreviewSectionId,
} from "@/components/trade-document-live-preview";
import { TradeDocumentSendPanel } from "@/components/trade-document-send-panel";
import { Badge, Button } from "@/components/ui";
import { compressImageInBrowser } from "@/lib/catalog/browserImage";
import {
  catalogChoiceKey,
  catalogTradeFields,
  suggestTradeUnitPrice,
  type CatalogCurrencyRate,
  type CatalogLine,
  type CatalogOption,
} from "@/lib/catalog/sales-selection";
import type { TradeCustomerOption } from "@/lib/data";
import { estimatePackingLoad } from "@/lib/packing-estimator";
import {
  BankAndTermsSection,
  Field,
  FormSection,
  PackingGroupsSection,
  PartyFieldsSection,
  SelectField,
  tradeInputClassName as inputClassName,
  tradeLabelClassName as labelClassName,
} from "@/components/trade-document-form-parts";
import {
  DEFAULT_CARTON_TEMPLATES,
  TRADE_SELECT_OPTIONS,
  emptyGroup,
  emptyItem,
  localDate,
  resolveSellerProfiles,
  totals,
  type CartonTemplate,
  type DocumentType,
  type Seller,
  type TradeData,
  type TradeDocument,
  type TradeSettings,
  type TradeVersion,
} from "@/lib/trade-documents/model";

async function api(url: string, body: unknown) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await r.json();
  if (!r.ok) throw new Error(json.error || "操作失败");
  return json;
}

const compressImage = (file: File) =>
  compressImageInBrowser(file, {
    allowedTypes: ["image/jpeg", "image/png"],
    invalidTypeMessage: "请上传 PNG 或 JPEG 图片",
    maxInputBytes: 20000000,
    maxInputMessage: "原图片最大 20 MB，请先压缩",
    maxWidth: 1600,
    maxHeight: 1600,
    quality: 0.86,
    maxOutputBytes: 2000000,
    maxOutputMessage: "压缩后图片仍超过 2 MB，请换用较小图片",
  });

const DOC_TYPE_TABS: Array<{ type: DocumentType; label: string }> = [
  { type: "pi", label: "PI" },
  { type: "ci", label: "CI" },
  { type: "packing", label: "装箱单" },
];

type CatalogPickTarget = { mode: "row"; index: number } | { mode: "batch" } | null;

export function TradeDocumentEditor({
  initial,
  initialData,
  type,
  settings,
  orders,
  customers = [],
  versions = [],
  sourceId = null,
  sourceInquiryId = null,
  initialOrderId = "",
  initialCustomerId = null,
  convertedOrder = null,
  catalogAvailable = false,
  initialFactoryImages,
}: {
  initial?: TradeDocument;
  initialData: TradeData;
  type: DocumentType;
  settings: TradeSettings;
  orders: OrderOption[];
  customers?: TradeCustomerOption[];
  versions?: Pick<TradeVersion, "id" | "version" | "document_id" | "document_no" | "created_at">[];
  sourceId?: string | null;
  sourceInquiryId?: string | null;
  initialOrderId?: string;
  initialCustomerId?: string | null;
  convertedOrder?: { id: string; order_no: string; source_pi_version?: number | null; is_refund_or_cancelled?: boolean } | null;
  catalogAvailable?: boolean;
  initialFactoryImages?: Record<string, string>;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [data, setData] = useState(initialData);
  const [no, setNo] = useState(initial?.document_no ?? "");
  const [date, setDate] = useState(initial?.document_date ?? localDate());
  const [orderId, setOrderId] = useState(initial?.order_id ?? initialOrderId);
  const [customerId, setCustomerId] = useState<string | null>(
    initial?.customer_id ?? initialCustomerId,
  );
  const [busy, setBusy] = useState("");
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [previewOpen, setPreviewOpen] = useState(true);
  const [previewMode, setPreviewMode] = useState<"live" | "pdf">("live");
  const [previewVersion, setPreviewVersion] = useState<string>("latest");
  const [ephemeralPdfUrl, setEphemeralPdfUrl] = useState<string>("");
  const [pdfPreviewBusy, setPdfPreviewBusy] = useState(false);
  const [pdfPreviewError, setPdfPreviewError] = useState("");
  const [dirty, setDirty] = useState(!initial);
  const [sellerOpen, setSellerOpen] = useState(false);
  const [bankOpen, setBankOpen] = useState(
    !initialData.bank_profile_id || !!initialData.bank_override,
  );
  const [clausesOpen, setClausesOpen] = useState(false);
  const [sendPanelOpen, setSendPanelOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<PreviewSectionId | null>(null);

  const hasInitialFactoryImages = Boolean(
    initialFactoryImages && Object.values(initialFactoryImages).some(Boolean),
  );
  const [copying, setCopying] = useState(hasInitialFactoryImages ? 1 : 0);
  const [catalogTarget, setCatalogTarget] = useState<CatalogPickTarget>(null);
  const [isWideViewport, setIsWideViewport] = useState(true);
  const importedInitialRef = useRef(false);
  const highlightTimerRef = useRef<number | null>(null);

  const locked = saved?.status === "void";
  const disabled = !!busy || locked;

  // Wide viewport (>= 1280px) defaults to sticky split live preview; narrow uses slide-over drawer.
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const sync = () => {
      setIsWideViewport(mq.matches);
      if (!mq.matches) setPreviewOpen(false);
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  // Revoke any transient PDF blob URL when replaced or unmounted.
  useEffect(() => {
    return () => {
      if (ephemeralPdfUrl) URL.revokeObjectURL(ephemeralPdfUrl);
    };
  }, [ephemeralPdfUrl]);

  // Guard against accidental tab close / refresh with unsaved edits.
  useEffect(() => {
    if (!dirty || locked) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, locked]);

  // Auto-import catalog product images passed from order or inquiry handoff.
  useEffect(() => {
    if (importedInitialRef.current || !initialFactoryImages) return;
    const entries = Object.entries(initialFactoryImages).filter(([, url]) => Boolean(url));
    if (!entries.length) return;
    importedInitialRef.current = true;

    let cursor = 0;
    async function worker() {
      while (cursor < entries.length) {
        const [itemId, factoryImageUrl] = entries[cursor++];
        try {
          const r = await fetch("/api/trade-documents/assets", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ factoryImageUrl }),
          });
          const json = await r.json().catch(() => ({}));
          if (!r.ok || !json.path) continue;
          setData((prev) => ({
            ...prev,
            items: prev.items.map((row) =>
              row.id === itemId && !row.image_path ? { ...row, image_path: json.path } : row,
            ),
          }));
        } catch {
          /* Ignore failed image pre-import; manual upload stays available. */
        }
      }
    }

    void Promise.all(Array.from({ length: Math.min(3, entries.length) }, worker)).finally(() =>
      setCopying((n) => Math.max(0, n - 1)),
    );
  }, [initialFactoryImages]);

  const linkedOrder = useMemo(() => {
    if (convertedOrder) return convertedOrder;
    if (orderId) {
      const found = orders.find((o) => o.id === orderId);
      if (found) return found;
    }
    return null;
  }, [convertedOrder, orderId, orders]);

  function change(next: TradeData) {
    setData(next);
    setDirty(true);
  }
  function patch<K extends keyof TradeData>(key: K, value: TradeData[K]) {
    change({ ...data, [key]: value });
  }
  function party(key: "buyer" | "seller", field: keyof Seller, value: string) {
    patch(key, { ...data[key], [field]: value });
  }
  function updateItem(
    index: number,
    key: Exclude<keyof TradeData["items"][number], "catalog_snapshot">,
    value: string,
  ) {
    patch(
      "items",
      data.items.map((x, i) => (i === index ? { ...x, [key]: value } : x)),
    );
  }

  function handleSelectSellerProfile(profileId: string) {
    const profile = resolveSellerProfiles(settings).find((p) => p.id === profileId);
    if (!profile) return;
    change({
      ...data,
      seller_profile_id: profile.id,
      seller: {
        name: profile.name,
        address: profile.address,
        contact: profile.contact,
        phone: profile.phone,
      },
    });
    setMessage(`已切换卖方抬头为「${profile.label}」。`);
  }

  function handleSelectCustomer(customer: TradeCustomerOption) {
    setCustomerId(customer.id);
    const nextCurrency =
      customer.default_currency &&
      settings.currencies.includes(customer.default_currency.toUpperCase())
        ? customer.default_currency.toUpperCase()
        : data.currency;
    const bank =
      nextCurrency !== data.currency
        ? settings.banks.find((b) => b.currency === nextCurrency)
        : null;

    const nextAddress = customer.default_buyer_address
      ? customer.default_buyer_address
      : customer.country && !data.buyer.address
        ? customer.country
        : data.buyer.address;

    change({
      ...data,
      buyer: {
        name: customer.default_buyer_name || customer.name,
        contact: customer.name,
        phone: customer.contact ?? "",
        address: nextAddress,
      },
      incoterm: customer.default_incoterm || data.incoterm,
      payment_terms: customer.default_payment_terms || data.payment_terms,
      currency: nextCurrency,
      ...(bank
        ? {
            bank_profile_id: bank.id,
            bank: {
              bank_name: bank.bank_name,
              account_name: bank.account_name,
              account_no: bank.account_no,
              swift: bank.swift,
              address: bank.address,
              remark: bank.remark,
            },
            bank_override: "",
          }
        : {}),
    });
    if (bank) setBankOpen(false);
    setMessage(
      `已带入客户「${customer.default_buyer_name || customer.name}」资料${
        bank ? `及 ${nextCurrency} 收款账户` : ""
      }。`,
    );
  }

  function handleFocusPreviewSection(section: PreviewSectionId) {
    setActiveSection(section);
    if (section === "seller") setSellerOpen(true);
    if (section === "bank") setBankOpen(true);
    if (section === "clauses") setClausesOpen(true);

    window.requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(
        `[data-editor-section="${section}"]`,
      );
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
    });

    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setActiveSection(null);
    }, 1800);
  }

  async function importFactoryImage(itemId: string, factoryImageUrl: string, choice: string) {
    try {
      const r = await fetch("/api/trade-documents/assets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factoryImageUrl }),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok || !json.path) return;
      setData((prev) => ({
        ...prev,
        items: prev.items.map((row) =>
          row.id === itemId &&
          !row.image_path &&
          row.catalog_snapshot &&
          catalogChoiceKey(row.catalog_snapshot) === choice
            ? { ...row, image_path: json.path }
            : row,
        ),
      }));
      setDirty(true);
    } catch {
      /* Product data already applied; manual upload remains available if image copy fails. */
    }
  }

  function buildCatalogItem(
    option: CatalogOption,
    currencies: CatalogCurrencyRate[],
    baseRow: TradeData["items"][number],
  ) {
    const cleanLine: CatalogLine = {
      productId: option.productId,
      suffix: option.suffix,
      catalogSku: option.catalogSku,
      orderCode: option.orderCode,
      title: option.title,
      category: option.category,
      categoryEnglish: option.categoryEnglish,
      specification: option.specification,
      referenceCny: option.referenceCny,
    };
    const selected =
      baseRow.catalog_snapshot &&
      catalogChoiceKey(baseRow.catalog_snapshot) === catalogChoiceKey(cleanLine)
        ? baseRow.catalog_snapshot
        : cleanLine;
    const suggested = catalogTradeFields(selected);
    const prior = baseRow.catalog_snapshot ? catalogTradeFields(baseRow.catalog_snapshot) : null;
    const suggestedPrice =
      type !== "packing"
        ? suggestTradeUnitPrice(selected.referenceCny, data.currency, currencies)
        : "";
    const priorPrice =
      type !== "packing" && baseRow.catalog_snapshot
        ? suggestTradeUnitPrice(baseRow.catalog_snapshot.referenceCny, data.currency, currencies)
        : "";
    const suggestedMaterial = option.materialEnglish || option.material || "";
    const nextPrice =
      suggestedPrice && (!baseRow.unit_price || baseRow.unit_price === priorPrice)
        ? suggestedPrice
        : baseRow.unit_price;
    return {
      ...baseRow,
      description:
        !baseRow.description || baseRow.description === prior?.description
          ? suggested.description
          : baseRow.description,
      chinese_name:
        !baseRow.chinese_name || baseRow.chinese_name === prior?.chinese_name
          ? suggested.chinese_name
          : baseRow.chinese_name,
      model: !baseRow.model || baseRow.model === prior?.model ? suggested.model : baseRow.model,
      material:
        type === "packing" && suggestedMaterial && !baseRow.material
          ? suggestedMaterial
          : baseRow.material,
      unit_price: type !== "packing" ? nextPrice : baseRow.unit_price,
      catalog_snapshot: selected,
    };
  }

  function pickCatalogLine(options: CatalogOption[], currencies: CatalogCurrencyRate[] = []) {
    if (!catalogTarget || !options.length) return;

    const isBlankRow = (row: TradeData["items"][number]) =>
      !row.description.trim() &&
      !row.model.trim() &&
      !row.quantity.trim() &&
      !row.unit_price.trim() &&
      !row.catalog_snapshot;

    let rows: TradeData["items"];
    let nextItems: TradeData["items"];

    if (catalogTarget.mode === "row") {
      if (data.items.length + options.length - 1 > 100) return;
      rows = options.map((opt, i) =>
        buildCatalogItem(
          opt,
          currencies,
          i === 0 ? data.items[catalogTarget.index] : emptyItem(crypto.randomUUID()),
        ),
      );
      const copy = [...data.items];
      copy[catalogTarget.index] = rows[0];
      nextItems = [...copy, ...rows.slice(1)];
    } else {
      const replaceFirstBlank = data.items.length === 1 && isBlankRow(data.items[0]);
      const baseCount = replaceFirstBlank ? 0 : data.items.length;
      if (baseCount + options.length > 100) return;
      rows = options.map((opt, i) =>
        buildCatalogItem(
          opt,
          currencies,
          replaceFirstBlank && i === 0 ? data.items[0] : emptyItem(crypto.randomUUID()),
        ),
      );
      nextItems = replaceFirstBlank ? rows : [...data.items, ...rows];
    }

    patch("items", nextItems);
    setMessage(`已带入 ${rows.length} 个规格，请核对数量和成交单价。`);

    let index = 0;
    async function copyImages() {
      while (index < rows.length) {
        const i = index++;
        const url = options[i].imageUrl;
        if (url && !rows[i].image_path) {
          await importFactoryImage(rows[i].id, url, catalogChoiceKey(options[i]));
        }
      }
    }
    setCopying((n) => n + 1);
    void Promise.all(Array.from({ length: Math.min(3, rows.length) }, copyImages)).finally(() =>
      setCopying((n) => n - 1),
    );
    setCatalogTarget(null);
  }

  function duplicateItemRow(index: number) {
    if (data.items.length >= 100) return;
    const cloned = {
      ...structuredClone(data.items[index]),
      id: crypto.randomUUID(),
    };
    const next = [...data.items];
    next.splice(index + 1, 0, cloned);
    patch("items", next);
  }

  function moveItemRow(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= data.items.length) return;
    const next = [...data.items];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    patch("items", next);
  }

  function updateGroup(
    index: number,
    key: keyof TradeData["packing_groups"][number],
    value: string,
  ) {
    patch(
      "packing_groups",
      data.packing_groups.map((x, i) => (i === index ? { ...x, [key]: value } : x)),
    );
  }

  const cartonTemplates: CartonTemplate[] =
    settings.carton_templates && settings.carton_templates.length > 0
      ? settings.carton_templates
      : DEFAULT_CARTON_TEMPLATES;

  function applyCartonTemplate(index: number, templateId: string) {
    const tpl = cartonTemplates.find((t) => t.id === templateId);
    if (!tpl) return;
    patch(
      "packing_groups",
      data.packing_groups.map((g, i) =>
        i === index
          ? {
              ...g,
              label: g.label || tpl.name,
              length: tpl.length || g.length,
              width: tpl.width || g.width,
              height: tpl.height || g.height,
              gross_weight: tpl.gross_weight || g.gross_weight,
              net_weight: tpl.net_weight || g.net_weight,
            }
          : g,
      ),
    );
  }

  const packingEstimate =
    type === "packing"
      ? estimatePackingLoad(
          data.packing_groups.map((g, i) => ({
            id: g.id,
            label: g.label || `装箱组 ${i + 1}`,
            cartons: Number(g.cartons) || 0,
            pcsPerCarton: 0,
            lengthCm: Number(g.length) || 0,
            widthCm: Number(g.width) || 0,
            heightCm: Number(g.height) || 0,
            grossKgPerCarton: Number(g.gross_weight) || 0,
            netKgPerCarton: Number(g.net_weight) || 0,
          })),
        )
      : null;

  function selectBank(id: string, currency = data.currency) {
    const bank = settings.banks.find((b) => b.id === id);
    setBankOpen(!bank);
    change({
      ...data,
      currency,
      bank_profile_id: bank?.id ?? "",
      bank: bank
        ? {
            bank_name: bank.bank_name,
            account_name: bank.account_name,
            account_no: bank.account_no,
            swift: bank.swift,
            address: bank.address,
            remark: bank.remark,
          }
        : {
            bank_name: "",
            account_name: "",
            account_no: "",
            swift: "",
            address: "",
            remark: "",
          },
      bank_override: "",
    });
  }

  async function save(overrideData?: TradeData) {
    const payloadData = overrideData ?? data;
    if (payloadData.combined_order_id && !saved && !window.confirm("确认按整单合开？单据将包含整单数量，可能含尚未出货或已开票的货品。请核对后继续。"))
      throw new Error("已取消整单合开");
    const json = await api("/api/trade-documents", {
      id: saved?.id,
      revision: saved?.revision ?? 0,
      document_type: type,
      document_no: no,
      document_date: date,
      order_id: orderId || null,
      customer_id: customerId,
      source_document_id: sourceId,
      source_inquiry_id: sourceInquiryId,
      data: payloadData,
    });
    const doc = json.document as TradeDocument;
    setSaved(doc);
    setData(doc.data);
    setNo(doc.document_no);
    setDirty(false);
    setPreviewVersion("latest");
    if (!saved) router.replace(`/trade-documents/${doc.id}`);
    return doc;
  }

  async function loadReadOnlyPdfPreview() {
    setPdfPreviewBusy(true);
    setPdfPreviewError("");
    try {
      const r = await fetch("/api/trade-documents/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          document_type: type,
          document_no: no,
          document_date: date,
          data,
        }),
      });
      if (!r.ok) {
        const json = await r.json().catch(() => ({}));
        throw new Error(json.error || "PDF 预览生成失败");
      }
      const blob = await r.blob();
      const nextUrl = URL.createObjectURL(blob);
      setEphemeralPdfUrl(nextUrl);
    } catch (e) {
      setPdfPreviewError(e instanceof Error ? e.message : "PDF 预览生成失败");
    } finally {
      setPdfPreviewBusy(false);
    }
  }

  function openPdfPreviewTab() {
    setPreviewMode("pdf");
    setPreviewVersion("latest");
    setPreviewOpen(true);
    if (!saved || dirty) {
      void loadReadOnlyPdfPreview();
    }
  }

  async function run(action: "save" | "issue" | "void") {
    setBusy(action);
    setMessage("");
    setError("");
    try {
      if (action === "void") {
        if (
          !saved ||
          !window.confirm(
            "作废这份单据？已出具的 PDF 和历史版本会保留，订单不受影响。",
          )
        )
          return;
        const json = await api(`/api/trade-documents/${saved.id}/void`, {
          revision: saved.revision,
        });
        setSaved(json.document);
        setMessage("单据已作废，历史版本已保留。");
        router.refresh();
        return;
      }
      const doc = !dirty && saved ? saved : await save();
      setEphemeralPdfUrl("");
      if (action === "issue") {
        const json = await api(`/api/trade-documents/${doc.id}/issue`, {
          revision: doc.revision,
        });
        setSaved(json.document);
        setPreviewVersion(String(json.document.current_version));
        setPreviewMode("pdf");
        setPreviewOpen(true);
        setMessage(
          `已确认出具第 ${json.document.current_version} 版，正式 PDF 已固定保存。`,
        );
        router.refresh();
      } else {
        setMessage("单据草稿已保存。");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy("");
    }
  }

  async function upload(file: File, index: number) {
    setBusy("upload");
    setUploadingIndex(index);
    setError("");
    try {
      const blob = await compressImage(file);
      const form = new FormData();
      form.append("file", blob, "product.jpg");
      const r = await fetch("/api/trade-documents/assets", {
        method: "POST",
        body: form,
      });
      const json = await r.json();
      if (!r.ok) throw new Error(json.error);
      updateItem(index, "image_path", json.path);
    } catch (e) {
      setError(e instanceof Error ? e.message : "图片上传失败");
    } finally {
      setBusy("");
      setUploadingIndex(null);
    }
  }

  function handleBackToList() {
    if (dirty && !locked) {
      if (!window.confirm("当前单据有尚未保存的更改，确定离开并返回列表？")) {
        return;
      }
    }
    router.push(detailReturnHref("/trade-documents"));
  }

  function handleSwitchType(targetType: DocumentType) {
    if (targetType === type) return;
    if (saved) {
      if (linkedOrder?.is_refund_or_cancelled) return;
      router.push(
        `/trade-documents/new?copy=${saved.id}&type=${targetType}${orderId ? `&order=${orderId}` : ""}`,
      );
      return;
    }
    if (dirty && !window.confirm("切换单据类型将重新载入空白模板，是否继续？")) {
      return;
    }
    const q = new URLSearchParams({ type: targetType });
    if (orderId) q.set("order", orderId);
    if (customerId) q.set("customer", customerId);
    router.push(`/trade-documents/new?${q.toString()}`);
  }

  let total: ReturnType<typeof totals> | null = null;
  try {
    total = totals(data);
  } catch {
    /* Allow incomplete numeric text while typing; server validates on save. */
  }

  const savedPdfUrl = useMemo(() => {
    if (!saved) return "";
    if (previewVersion !== "latest") {
      return `/api/trade-documents/${saved.id}/pdf?version=${previewVersion}`;
    }
    return `/api/trade-documents/${saved.id}/pdf?revision=${saved.revision}`;
  }, [saved, previewVersion]);

  const usingTransientPdf = previewVersion === "latest" && (!saved || dirty);
  const activePdfIframeUrl = usingTransientPdf ? ephemeralPdfUrl : savedPdfUrl;
  const canDownloadSavedPdf = Boolean(
    savedPdfUrl && (previewVersion !== "latest" || !dirty),
  );

  const showSplitPane = previewOpen && isWideViewport;
  const showDrawerPreview = previewOpen && !isWideViewport;

  const previewSummaryBadge = useMemo(() => {
    const label = type === "packing" ? "PL" : type.toUpperCase();
    const docCode = no.trim() || "新建草稿";
    if (!total) return `${label} · ${docCode}`;
    if (type === "packing") {
      return `${label} · ${docCode} · ${total.cartons} 箱 / ${total.cbm} CBM`;
    }
    const amt = Number(total.amount).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return `${label} · ${docCode} · ${data.currency} ${amt}`;
  }, [type, no, total, data.currency]);

  const previewHeader = (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/95 px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <span className="truncate text-xs font-semibold text-slate-700 tabular-nums">
          {previewSummaryBadge}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setPreviewMode("live")}
            className={`inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 transition ${
              previewMode === "live"
                ? "bg-[#0f274a] text-white shadow-xs"
                : "text-slate-600 hover:text-slate-950"
            }`}
          >
            <Sparkles className="size-3" />
            实时预览
          </button>
          <button
            type="button"
            disabled={pdfPreviewBusy}
            onClick={openPdfPreviewTab}
            className={`inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 transition ${
              previewMode === "pdf"
                ? "bg-[#0f274a] text-white shadow-xs"
                : "text-slate-600 hover:text-slate-950"
            }`}
          >
            <FileText className="size-3" />
            {pdfPreviewBusy ? "渲染中…" : "PDF 预览"}
          </button>
        </div>

        {previewMode === "pdf" && versions.length > 0 && saved ? (
          <select
            aria-label="切换预览版本"
            value={previewVersion}
            onChange={(e) => {
              const next = e.target.value;
              setPreviewVersion(next);
              if (next === "latest" && dirty) {
                void loadReadOnlyPdfPreview();
              }
            }}
            className="h-7 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-700"
          >
            <option value="latest">{dirty ? "当前未保存预览" : "当前最新草稿"}</option>
            {versions.map((v) => (
              <option key={v.id} value={String(v.version)}>
                已出具 v{v.version}
              </option>
            ))}
          </select>
        ) : null}

        {canDownloadSavedPdf ? (
          <a
            href={`${savedPdfUrl}${savedPdfUrl.includes("?") ? "&" : "?"}download=1`}
            target="_blank"
            rel="noreferrer"
            title="下载已保存的 PDF"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
          >
            <Download className="size-3.5" />
            下载
          </a>
        ) : saved && dirty ? (
          <span
            title="有未保存修改，请先保存草稿再下载最新 PDF"
            className="inline-flex h-7 cursor-not-allowed items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs font-medium text-slate-400"
          >
            <Download className="size-3.5" />
            需先保存
          </span>
        ) : null}

        {showSplitPane ? (
          <button
            type="button"
            onClick={() => setPreviewOpen(false)}
            title="收起右侧预览（展开全宽录表）"
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
          >
            <PanelRightClose className="size-3.5" />
          </button>
        ) : null}
      </div>
    </div>
  );

  const previewBody =
    previewMode === "pdf" ? (
      <div className="flex min-h-0 flex-1 flex-col bg-slate-100">
        {usingTransientPdf ? (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-blue-100 bg-blue-50/90 px-3.5 py-1.5 text-[11px] text-blue-900">
            <span>临时 PDF 预览（未保存，不会生成单号或占用草稿）。</span>
            <button
              type="button"
              disabled={pdfPreviewBusy}
              onClick={() => void loadReadOnlyPdfPreview()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded bg-white px-2 py-0.5 font-semibold text-blue-800 ring-1 ring-blue-200 hover:bg-blue-100/60 disabled:opacity-50"
            >
              <RefreshCw className={`size-3 ${pdfPreviewBusy ? "animate-spin" : ""}`} />
              刷新预览
            </button>
          </div>
        ) : null}
        {pdfPreviewError ? (
          <div className="m-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-800">
            <div>PDF 预览渲染失败：{pdfPreviewError}</div>
            <button
              type="button"
              onClick={() => void loadReadOnlyPdfPreview()}
              className="mt-2 inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 font-semibold text-rose-700 hover:bg-rose-50"
            >
              重试
            </button>
          </div>
        ) : pdfPreviewBusy && !activePdfIframeUrl ? (
          <div className="flex min-h-0 flex-1 items-center justify-center text-xs text-slate-500">
            正在内存渲染临时 PDF（不保存）…
          </div>
        ) : activePdfIframeUrl ? (
          <iframe
            key={activePdfIframeUrl}
            title="单据 PDF 预览"
            src={activePdfIframeUrl}
            className="min-h-0 w-full flex-1 bg-slate-100"
          />
        ) : (
          <div className="flex min-h-0 flex-1 items-center justify-center text-xs text-slate-500">
            点击「刷新预览」生成 PDF 预览
          </div>
        )}
      </div>
    ) : (
      <div className="min-h-0 flex-1 overflow-y-auto bg-slate-100/85 p-3 sm:p-4">
        <TradeDocumentLivePreview
          type={type}
          documentNo={no}
          documentDate={date}
          status={saved?.status ?? "draft"}
          data={data}
          activeSection={activeSection}
          onFocusSection={handleFocusPreviewSection}
        />
        <p className="mt-2.5 text-center text-[11px] text-slate-400">
          所见即所得实时预览 · 点击纸张任意区块可定位左侧对应字段
        </p>
      </div>
    );

  const sendLogCount = data.send_logs?.length ?? 0;

  return (
    <div className="space-y-3">
      {/* Unified Top Workflow & Document Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/90 bg-white/95 px-3.5 py-2 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {saved ? (
            <Badge
              tone={
                saved.status === "issued"
                  ? "success"
                  : saved.status === "void"
                    ? "danger"
                    : "neutral"
              }
            >
              {saved.status === "draft"
                ? "草稿"
                : saved.status === "issued"
                  ? `已出具 · v${saved.current_version}`
                  : "已作废"}
            </Badge>
          ) : (
            <Badge tone="info">新建草稿</Badge>
          )}

          {dirty && !locked ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200/80">
              <span className="size-1.5 rounded-full bg-amber-500" />
              未保存
            </span>
          ) : null}

          {linkedOrder ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-700">
              <span className="text-slate-400">订单</span>
              <OrderQuickTrigger
                orderId={linkedOrder.id}
                orderNo={linkedOrder.order_no}
                isCancelled={Boolean(linkedOrder.is_refund_or_cancelled)}
              />
              {linkedOrder.is_refund_or_cancelled && <span>取消 / 退款</span>}
              {convertedOrder?.source_pi_version ? (
                <span className="text-[11px] text-slate-400">· PI v{convertedOrder.source_pi_version}</span>
              ) : null}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Document Type Capsules: Switch on new, Derive on saved */}
          {!linkedOrder?.is_refund_or_cancelled ? (
            <div
              className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50/90 p-0.5"
              title={saved ? "点击其他类型一键继承本单内容派生新单据" : "切换单据类型"}
            >
              {DOC_TYPE_TABS.map((tab) => {
                const active = tab.type === type;
                return (
                  <button
                    key={tab.type}
                    type="button"
                    onClick={() => handleSwitchType(tab.type)}
                    className={`h-7 cursor-pointer rounded-md px-2.5 text-xs font-semibold transition ${
                      active
                        ? "bg-[#0f274a] text-white shadow-xs"
                        : "text-slate-600 hover:bg-white hover:text-slate-950"
                    }`}
                  >
                    {saved && !active ? `派生 ${tab.label}` : tab.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          {type === "pi" && <select aria-label="PI 用途" className="rounded-lg border border-slate-200 p-2 text-sm" disabled={!!saved} value={data.document_purpose ?? "bulk"} onChange={e => patch("document_purpose", e.target.value === "sample" ? "sample" : "bulk")}>
            <option value="bulk">大货 PI</option><option value="sample">样品 PI</option>
          </select>}
          {saved && type === "pi" && saved.status !== "void" && data.document_purpose !== "sample" &&
            <Link className="text-sm text-blue-700" href={"/trade-documents/new?type=pi&copy="+saved.id}>复制为新 PI</Link>}
          {saved && data.document_purpose !== "sample" && type === "pi" && saved.status !== "void" && !saved.order_id && !convertedOrder ? (
            <Link
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
              href={`/orders/new?fromDoc=${saved.id}`}
            >
              <ArrowRightLeft className="size-3.5" />
              转为正式订单
            </Link>
          ) : null}

          <button
            type="button"
            onClick={() => setSendPanelOpen((prev) => !prev)}
            className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition ${
              sendPanelOpen
                ? "border-blue-300 bg-blue-50 text-blue-800"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Send className="size-3.5" />
            发客摘要
            {sendLogCount > 0 ? (
              <span className="rounded-full bg-blue-100 px-1.5 text-[10px] font-bold text-blue-800 tabular-nums">
                {sendLogCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => setPreviewOpen((prev) => !prev)}
            className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition ${
              previewOpen
                ? "border-[#0f274a] bg-[#0f274a] text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {previewOpen ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            {previewOpen ? "收起预览" : "实时预览"}
          </button>
        </div>
      </div>

      {sendPanelOpen ? (
        <TradeDocumentSendPanel
          type={type}
          documentNo={no}
          documentDate={date}
          currentVersion={saved?.current_version ?? 0}
          data={data}
          disabled={disabled}
          onAddLog={async (entry) => {
            if (saved?.id) {
              try {
                const res = await fetch(`/api/trade-documents/${saved.id}/send-log`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(entry),
                });
                const json = (await res.json()) as { error?: string; send_logs?: typeof data.send_logs };
                if (!res.ok) throw new Error(json.error || "外发记录保存失败");
                patch("send_logs", json.send_logs ?? [entry, ...(data.send_logs ?? [])].slice(0, 30));
                setMessage("已复制摘要并直接写入外发记录（不影响单据已出具状态）。");
                return;
              } catch (err) {
                setError(err instanceof Error ? err.message : "外发记录保存失败");
                return;
              }
            }
            const nextLogs = [entry, ...(data.send_logs ?? [])].slice(0, 30);
            patch("send_logs", nextLogs);
            setMessage("已复制摘要并暂存外发记录，首次保存单据后永久留痕。");
          }}
          onRemoveLog={(id) => {
            patch(
              "send_logs",
              (data.send_logs ?? []).filter((entry) => entry.id !== id),
            );
          }}
          onClose={() => setSendPanelOpen(false)}
        />
      ) : null}

      {type !== "packing" ? <ExchangeRateStrip /> : null}

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
          {message}
        </div>
      )}

      {/* Main Split-Screen Workspace: Left Form (+ Sticky Action Bar) + Right Full-Height Live Preview */}
      <div
        className={
          showSplitPane
            ? "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(480px,45%)] 2xl:grid-cols-[minmax(0,1.02fr)_minmax(660px,48%)]"
            : ""
        }
      >
        <div className="min-w-0 space-y-3">
          <fieldset disabled={disabled} className="space-y-3 disabled:opacity-80">
            <FormSection
              title="单据与关联"
              sectionId="meta"
              highlighted={activeSection === "meta"}
              description="编号留空自动生成。关联订单仅建立业务关系，不会覆盖已填单据内容。"
            >
              <div
                className={`grid gap-2.5 sm:grid-cols-2 ${
                  showSplitPane
                    ? "lg:grid-cols-3"
                    : type === "pi"
                      ? "xl:grid-cols-5"
                      : "xl:grid-cols-4"
                }`}
              >
                <Field
                  label="单据编号"
                  value={no}
                  onChange={(v) => {
                    setNo(v);
                    setDirty(true);
                  }}
                />
                <Field
                  label="单据日期"
                  type="date"
                  value={date}
                  onChange={(v) => {
                    setDate(v);
                    setDirty(true);
                  }}
                />
                <div className={labelClassName}>
                  <span>关联订单（可选）</span>
                  <OrderCombobox
                    orders={orders}
                    value={orderId}
                    disabled={disabled || !!data.shipment_id || !!data.combined_order_id}
                    onChange={(nextId) => {
                      setOrderId(nextId);
                      setDirty(true);
                    }}
                  />
                </div>
                {data.shipment_id ? <div className="self-center text-sm text-blue-700">出货批次 {data.shipment_label} · 按实发数量</div> : <Field
                  label="出货批次 / 内部标识（可选）"
                  value={data.shipment_label}
                  onChange={(v) => patch("shipment_label", v)}
                />}
                {type === "pi" && (
                  <Field
                    label="有效期（可选）"
                    type="date"
                    value={data.valid_until}
                    onChange={(v) => patch("valid_until", v)}
                  />
                )}
              </div>
            </FormSection>

            <PartyFieldsSection
              data={data}
              settings={settings}
              customers={customers}
              selectedCustomerId={customerId}
              locked={locked}
              sellerOpen={sellerOpen}
              highlightedSection={activeSection}
              onToggleSeller={setSellerOpen}
              onSelectSellerProfile={handleSelectSellerProfile}
              onSelectCustomer={handleSelectCustomer}
              onClearCustomer={() => setCustomerId(null)}
              onPartyChange={party}
              onBuyerReplace={(buyer) => patch("buyer", buyer)}
            />

            <CatalogPicker
              max={
                catalogTarget?.mode === "row"
                  ? 101 - data.items.length
                  : 100 -
                    data.items.length +
                    (data.items.length === 1 && !data.items[0].description ? 1 : 0)
              }
              defaultMultiple={catalogTarget?.mode === "batch"}
              open={catalogTarget !== null}
              onClose={() => setCatalogTarget(null)}
              onPick={pickCatalogLine}
            />

            <TradeDocumentItemsTable
              type={type}
              data={data}
              disabled={disabled}
              compact={showSplitPane}
              highlighted={activeSection === "items"}
              uploadingIndex={uploadingIndex}
              catalogAvailable={catalogAvailable}
              onUpdateItem={updateItem}
              onUploadImage={(file, idx) => void upload(file, idx)}
              onUnlinkCatalog={(idx) =>
                patch(
                  "items",
                  data.items.map((row, index) =>
                    index === idx ? { ...row, catalog_snapshot: undefined } : row,
                  ),
                )
              }
              onOpenCatalogForRow={(idx) => setCatalogTarget({ mode: "row", index: idx })}
              onOpenCatalogBatch={() => setCatalogTarget({ mode: "batch" })}
              onAddEmptyRow={() =>
                patch("items", [...data.items, emptyItem(crypto.randomUUID())])
              }
              onDuplicateRow={duplicateItemRow}
              onMoveRow={moveItemRow}
              onRemoveRow={(idx) => patch("items", data.items.filter((_, j) => j !== idx))}
              totalsSummary={total}
            />

            <FormSection
              title="交易与运输"
              sectionId="terms_bar"
              highlighted={activeSection === "terms_bar"}
            >
              <div
                className={`grid gap-2.5 sm:grid-cols-2 ${
                  type === "packing"
                    ? "lg:grid-cols-5"
                    : "lg:grid-cols-4"
                }`}
              >
                <SelectField
                  label="贸易条款"
                  options={TRADE_SELECT_OPTIONS.incoterms}
                  value={data.incoterm}
                  onChange={(v) => patch("incoterm", v)}
                />
                {type !== "packing" ? (
                  <>
                    <Field
                      label="FOB 城市"
                      value={data.fob_city}
                      onChange={(v) => patch("fob_city", v)}
                    />
                    <label className={labelClassName}>
                      单据币种
                      <select
                        aria-label="单据币种"
                        className={inputClassName}
                        value={data.currency}
                        onChange={(e) => {
                          const currency = e.target.value;
                          const bank = settings.banks.find((b) => b.currency === currency);
                          selectBank(bank?.id ?? "", currency);
                        }}
                      >
                        {[...new Set([...settings.currencies, data.currency])].map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    <SelectField
                      label="付款条款"
                      options={TRADE_SELECT_OPTIONS.payment_terms}
                      value={data.payment_terms}
                      onChange={(v) => patch("payment_terms", v)}
                    />
                    <SelectField
                      label="付款方式"
                      options={TRADE_SELECT_OPTIONS.payment_methods}
                      value={data.payment_method}
                      onChange={(v) => patch("payment_method", v)}
                    />
                    <Field
                      label="费用名称"
                      value={data.fee_label}
                      onChange={(v) => patch("fee_label", v)}
                      className="lg:col-span-2"
                    />
                    <Field
                      label={`费用金额（${data.currency}）`}
                      type="number"
                      value={data.fee}
                      onChange={(v) => patch("fee", v)}
                    />
                    <Field
                      label="抵扣/优惠名称（可选，如样费抵扣）"
                      value={data.discount_label ?? ""}
                      onChange={(v) => patch("discount_label", v)}
                      className="lg:col-span-2"
                    />
                    <Field
                      label={`抵扣/优惠金额（${data.currency}）`}
                      type="number"
                      value={data.discount ?? ""}
                      onChange={(v) => patch("discount", v)}
                    />
                  </>
                ) : (
                  <>
                    <Field
                      label="关联发票编号（可选）"
                      value={data.invoice_reference}
                      onChange={(v) => patch("invoice_reference", v)}
                    />
                    <Field
                      label="运输方式"
                      value={data.delivery}
                      onChange={(v) => patch("delivery", v)}
                    />
                    <Field
                      label="起运地"
                      value={data.departure}
                      onChange={(v) => patch("departure", v)}
                    />
                    <Field
                      label="目的地"
                      value={data.destination}
                      onChange={(v) => patch("destination", v)}
                    />
                  </>
                )}
              </div>
            </FormSection>

            {type === "packing" && (
              <PackingGroupsSection
                data={data}
                cartonTemplates={cartonTemplates}
                packingEstimate={packingEstimate}
                highlighted={activeSection === "packing"}
                onApplyTemplate={applyCartonTemplate}
                onUpdateGroup={updateGroup}
                onChangeData={change}
                onAddGroup={() =>
                  patch("packing_groups", [...data.packing_groups, emptyGroup(crypto.randomUUID())])
                }
              />
            )}

            {type !== "packing" ? (
              <BankAndTermsSection
                data={data}
                settings={settings}
                bankOpen={bankOpen}
                clausesOpen={clausesOpen}
                highlightedSection={activeSection}
                onToggleBank={setBankOpen}
                onToggleClauses={setClausesOpen}
                onSelectBank={(id) => selectBank(id)}
                onPatch={patch}
              />
            ) : (
              <FormSection
                title="备注与声明"
                sectionId="clauses"
                highlighted={activeSection === "clauses"}
              >
                <div className="grid gap-2 md:grid-cols-2">
                  <Field
                    label="备注"
                    value={data.remark}
                    onChange={(v) => patch("remark", v)}
                    wide
                  />
                  <Field
                    label="声明"
                    value={data.declaration}
                    onChange={(v) => patch("declaration", v)}
                    wide
                  />
                </div>
              </FormSection>
            )}

            {type === "pi" && (
              <details
                open={Boolean(
                  data.promised_delivery_date ||
                    data.customization_notes ||
                    data.sample_confirmation,
                )}
                className="min-w-0 rounded-xl border border-slate-200/80 bg-white/95 p-3 shadow-sm sm:p-4"
              >
                <summary className="cursor-pointer text-sm font-semibold text-slate-950">
                  工厂交期与定制 / 打样确认（选填，贴牌改款单使用；标准款可留空）
                </summary>
                <p className="mt-1 text-xs text-slate-500">
                  用于内部排单及转正式订单时带入交期与定制要求，不改变对外 PI PDF 版式。
                </p>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label>交货节点<select className="block w-full rounded-lg border p-2" value={data.delivery_milestone ?? milestones[0]} onChange={e=>patch("delivery_milestone",e.target.value)}>{milestones.map(m=><option key={m}>{m}</option>)}</select></label>
                  <Field
                    label="承诺交期 / 预计出货日"
                    type="date"
                    value={data.promised_delivery_date ?? ""}
                    onChange={(v) => patch("promised_delivery_date", v)}
                  />
                  <Field
                    label="样品版本与客户确认依据"
                    value={data.sample_confirmation ?? ""}
                    onChange={(v) => patch("sample_confirmation", v)}
                    className="sm:col-span-2"
                  />
                  <Field
                    label="贴牌 / 改款定制要求（Logo、材质、颜色、五金或包装要求）"
                    value={data.customization_notes ?? ""}
                    onChange={(v) => patch("customization_notes", v)}
                    wide
                    rows={2}
                    className="sm:col-span-3"
                  />
                </div>
              </details>
            )}
          </fieldset>

          {!!versions.length && (
            <details className="rounded-xl border border-slate-200/80 bg-white/95 p-3 shadow-sm sm:p-4">
              <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-950">
                <History className="size-4 text-slate-400" />
                已出具的历史版本（{versions.length}）
              </summary>
              <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200/80">
                {versions.map((v) => (
                  <div
                    key={v.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-800">
                        v{v.version}
                      </span>
                      <span className="font-mono font-medium text-slate-900">
                        {v.document_no}
                      </span>
                      <span className="text-slate-500">
                        {new Date(v.created_at).toLocaleString("zh-CN", {
                          timeZone: "Asia/Hong_Kong",
                        })}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 font-semibold">
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewVersion(String(v.version));
                          setPreviewMode("pdf");
                          setPreviewOpen(true);
                        }}
                        className="cursor-pointer text-blue-700 hover:underline"
                      >
                        查看 PDF
                      </button>
                      <a
                        className="text-blue-700 hover:underline"
                        href={`/api/trade-documents/${v.document_id}/pdf?version=${v.version}&download=1`}
                      >
                        下载
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}
          {/* Bottom Sticky Action Bar — Scoped to Left Form Column so Right Preview Stays Unobstructed */}
          <div className="sticky bottom-2 z-10 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/90 bg-white/95 px-3.5 py-2.5 shadow-lg shadow-slate-900/10 backdrop-blur">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleBackToList}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-950"
              >
                <ArrowLeft className="size-3.5" />
                返回列表
              </button>
              <div className="h-4 w-px bg-slate-200" aria-hidden />
              <span className="text-sm font-semibold text-slate-800 tabular-nums">
                {total
                  ? type === "packing"
                    ? `${total.quantity} 件 · ${total.cartons} 箱 · ${total.cbm} CBM`
                    : `${total.quantity} 件 · ${data.currency} ${Number(total.amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : "请检查数字输入"}
              </span>
              {copying > 0 && (
                <span role="status" className="text-xs font-medium text-blue-700">
                  正在带入商品图片…
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {saved && !locked && (
                <>
                  {saved.status === "draft" && saved.current_version === 0 ? (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={async () => {
                        if (!window.confirm(`确认永久删除未出具的草稿 ${saved.document_no} 吗？`)) return;
                        setError("");
                        try {
                          const res = await fetch(`/api/trade-documents/${saved.id}/delete`, { method: "POST" });
                          const json = (await res.json().catch(() => ({}))) as { error?: string };
                          if (!res.ok) throw new Error(json.error || "删除草稿失败");
                          router.push("/trade-documents");
                          router.refresh();
                        } catch (err) {
                          setError(err instanceof Error ? err.message : "删除草稿失败");
                        }
                      }}
                      className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-600 transition hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      删除草稿
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => void run("void")}
                    className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Ban className="size-3.5" />
                    作废单据
                  </button>
                  <div className="h-4 w-px bg-slate-200" aria-hidden />
                </>
              )}

              <Button
                variant="secondary"
                className="h-9 gap-1.5 px-3.5 text-xs"
                disabled={disabled || copying > 0 || !dirty}
                onClick={() => void run("save")}
              >
                <Save className="size-3.5" />
                {busy === "save"
                  ? "保存中…"
                  : saved?.current_version
                    ? "保存修订草稿"
                    : "保存草稿"}
              </Button>

              <Button
                variant="primary"
                className="h-9 gap-1.5 px-4 text-xs"
                disabled={disabled || copying > 0 || (!dirty && saved?.status === "issued")}
                onClick={() => void run("issue")}
              >
                <FileCheck2 className="size-3.5" />
                {busy === "issue" ? "正在生成…" : "确认出具 PDF"}
              </Button>
            </div>
          </div>
        </div>

        {/* Wide-Screen Sticky Right Live Preview */}
        {showSplitPane ? (
          <aside className="sticky top-4 flex h-[calc(100vh-32px)] min-h-[680px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-md">
            {previewHeader}
            {previewBody}
          </aside>
        ) : null}
      </div>

      {/* Narrow-Screen Slide-Over Preview Drawer */}
      <SlideOverDrawer
        open={showDrawerPreview}
        title={previewMode === "live" ? "单据实时预览" : `PDF 预览 · ${no || "临时草稿"}`}
        subtitle={previewSummaryBadge}
        widthClass="max-w-3xl"
        onClose={() => setPreviewOpen(false)}
      >
        <div className="-mx-4 -my-3 flex h-[calc(100vh-132px)] min-h-[540px] flex-col">
          {previewHeader}
          {previewBody}
        </div>
      </SlideOverDrawer>
    </div>
  );
}
