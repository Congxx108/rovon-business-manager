"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRightLeft,
  Ban,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  History,
  PanelRightClose,
  Save,
} from "lucide-react";
import { detailReturnHref } from "@/components/list-position";
import { CatalogPicker } from "@/components/catalog-picker";
import { ExchangeRateStrip } from "@/components/exchange-rate-strip";
import { OrderCombobox, type OrderOption } from "@/components/order-combobox";
import { OrderQuickTrigger } from "@/components/order-quick-drawer";
import { SlideOverDrawer } from "@/components/slide-over-drawer";
import { TradeDocumentItemsTable } from "@/components/trade-document-items-table";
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

type CatalogPickTarget = { mode: "row"; index: number } | { mode: "batch" } | null;

export function TradeDocumentEditor({
  initial,
  initialData,
  type,
  settings,
  orders,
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
  versions?: Pick<TradeVersion, "id" | "version" | "document_id" | "document_no" | "created_at">[];
  sourceId?: string | null;
  sourceInquiryId?: string | null;
  initialOrderId?: string;
  initialCustomerId?: string | null;
  convertedOrder?: { id: string; order_no: string; source_pi_version?: number | null; is_refund_or_cancelled?: boolean } | null;
  catalogAvailable?: boolean;
  initialFactoryImages?: Record<string, string>;
}) {
  const router = useRouter(),
    [saved, setSaved] = useState(initial),
    [data, setData] = useState(initialData),
    [no, setNo] = useState(initial?.document_no ?? ""),
    [date, setDate] = useState(initial?.document_date ?? localDate()),
    [orderId, setOrderId] = useState(initial?.order_id ?? initialOrderId),
    [busy, setBusy] = useState(""),
    [uploadingIndex, setUploadingIndex] = useState<number | null>(null),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [preview, setPreview] = useState(
      initial
        ? `/api/trade-documents/${initial.id}/pdf?revision=${initial.revision}`
        : "",
    ),
    [previewOpen, setPreviewOpen] = useState(false),
    [previewVersion, setPreviewVersion] = useState<string>("latest"),
    [dirty, setDirty] = useState(!initial),
    [bankOpen, setBankOpen] = useState(
      !initialData.bank_profile_id || !!initialData.bank_override,
    );
  const hasInitialFactoryImages = Boolean(
    initialFactoryImages && Object.values(initialFactoryImages).some(Boolean),
  );
  const [copying, setCopying] = useState(hasInitialFactoryImages ? 1 : 0);
  const [catalogTarget, setCatalogTarget] = useState<CatalogPickTarget>(null);
  const [isWideViewport, setIsWideViewport] = useState(false);
  const importedInitialRef = useRef(false);

  const locked = saved?.status === "void",
    disabled = !!busy || locked;

  // Detect wide viewport (>= 1280px) to use sticky split preview instead of overlay drawer.
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const sync = () => setIsWideViewport(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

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
          row.id === itemId && !row.image_path && row.catalog_snapshot && catalogChoiceKey(row.catalog_snapshot) === choice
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
      baseRow.catalog_snapshot && catalogChoiceKey(baseRow.catalog_snapshot) === catalogChoiceKey(cleanLine)
        ? baseRow.catalog_snapshot
        : cleanLine;
    const suggested = catalogTradeFields(selected);
    const prior = baseRow.catalog_snapshot ? catalogTradeFields(baseRow.catalog_snapshot) : null;
    const suggestedPrice =
      type !== "packing" ? suggestTradeUnitPrice(selected.referenceCny, data.currency, currencies) : "";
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
      material: type === "packing" && suggestedMaterial && !baseRow.material ? suggestedMaterial : baseRow.material,
      unit_price: type !== "packing" ? nextPrice : baseRow.unit_price,
      catalog_snapshot: selected,
    };
  }

  function pickCatalogLine(options: CatalogOption[], currencies: CatalogCurrencyRate[] = []) {
    if (!catalogTarget || !options.length) return;

    const isBlankRow = (row: TradeData["items"][number]) =>
      !row.description.trim() && !row.model.trim() && !row.quantity.trim() && !row.unit_price.trim() && !row.catalog_snapshot;

    let rows: TradeData["items"];
    let nextItems: TradeData["items"];

    if (catalogTarget.mode === "row") {
      if (data.items.length + options.length - 1 > 100) return;
      rows = options.map((opt, i) =>
        buildCatalogItem(opt, currencies, i === 0 ? data.items[catalogTarget.index] : emptyItem(crypto.randomUUID())),
      );
      const copy = [...data.items];
      copy[catalogTarget.index] = rows[0];
      nextItems = [...copy, ...rows.slice(1)];
    } else {
      const replaceFirstBlank = data.items.length === 1 && isBlankRow(data.items[0]);
      const baseCount = replaceFirstBlank ? 0 : data.items.length;
      if (baseCount + options.length > 100) return;
      rows = options.map((opt, i) =>
        buildCatalogItem(opt, currencies, replaceFirstBlank && i === 0 ? data.items[0] : emptyItem(crypto.randomUUID())),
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
    const source = data.items[index];
    const cloned = {
      ...structuredClone(source),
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

  async function save() {
    const json = await api("/api/trade-documents", {
      id: saved?.id,
      revision: saved?.revision ?? 0,
      document_type: type,
      document_no: no,
      document_date: date,
      order_id: orderId || null,
      customer_id: saved?.customer_id ?? initialCustomerId,
      source_document_id: sourceId,
      source_inquiry_id: sourceInquiryId,
      data,
    });
    const doc = json.document as TradeDocument;
    setSaved(doc);
    setData(doc.data);
    setNo(doc.document_no);
    setDirty(false);
    setPreviewVersion("latest");
    setPreview(`/api/trade-documents/${doc.id}/pdf?revision=${doc.revision}`);
    if (!saved) router.replace(`/trade-documents/${doc.id}`);
    return doc;
  }

  async function run(action: "save" | "preview" | "issue" | "void") {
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
      if (action === "issue") {
        const json = await api(`/api/trade-documents/${doc.id}/issue`, {
          revision: doc.revision,
        });
        setSaved(json.document);
        setPreviewVersion(String(json.document.current_version));
        setPreview(
          `/api/trade-documents/${doc.id}/pdf?version=${json.document.current_version}`,
        );
        setPreviewOpen(true);
        setMessage(
          `已确认出具第 ${json.document.current_version} 版，正式 PDF 已固定保存。`,
        );
        router.refresh();
      } else {
        setPreviewVersion("latest");
        setPreview(
          `/api/trade-documents/${doc.id}/pdf?revision=${doc.revision}`,
        );
        if (action === "preview") {
          setPreviewOpen(true);
          setMessage("已保存并刷新右侧 PDF 预览。");
        } else {
          setMessage("单据草稿已保存。");
        }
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
      const blob = await compressImage(file),
        form = new FormData();
      form.append("file", blob, "product.jpg");
      const r = await fetch("/api/trade-documents/assets", {
          method: "POST",
          body: form,
        }),
        json = await r.json();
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

  let total: ReturnType<typeof totals> | null = null;
  try {
    total = totals(data);
  } catch {
    /* Allow incomplete numeric text while typing; server validates on save. */
  }

  const activePreviewUrl = useMemo(() => {
    if (!saved) return preview;
    if (previewVersion !== "latest") {
      return `/api/trade-documents/${saved.id}/pdf?version=${previewVersion}`;
    }
    return preview || `/api/trade-documents/${saved.id}/pdf?revision=${saved.revision}`;
  }, [saved, preview, previewVersion]);

  const showSplitPane = previewOpen && isWideViewport && Boolean(activePreviewUrl);
  const showDrawerPreview = previewOpen && !isWideViewport && Boolean(activePreviewUrl);

  const downstreamTypes: DocumentType[] =
    type === "pi" ? ["ci", "packing", "pi"] : type === "ci" ? ["packing", "ci", "pi"] : ["ci", "pi", "packing"];

  const previewToolbar = (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3.5 py-2.5">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-slate-900">PDF 实时预览</span>
        {versions.length > 0 && saved ? (
          <select
            aria-label="切换预览版本"
            value={previewVersion}
            onChange={(e) => setPreviewVersion(e.target.value)}
            className="h-7 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-700"
          >
            <option value="latest">{dirty ? "上次保存草稿" : "当前最新内容"}</option>
            {versions.map((v) => (
              <option key={v.id} value={String(v.version)}>
                已出具 v{v.version}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <div className="flex items-center gap-1.5">
        {activePreviewUrl ? (
          <a
            href={`${activePreviewUrl}${activePreviewUrl.includes("?") ? "&" : "?"}download=1`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
          >
            <Download className="size-3.5" />
            下载 PDF
          </a>
        ) : null}
        {showSplitPane ? (
          <button
            type="button"
            onClick={() => setPreviewOpen(false)}
            title="收起右侧预览"
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
          >
            <PanelRightClose className="size-3.5" />
            收起
          </button>
        ) : null}
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {/* Compact Workflow & Status Context Bar */}
      {(saved || linkedOrder) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200/90 bg-white/95 px-3.5 py-2.5 shadow-xs">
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
                有未保存修改
              </span>
            ) : null}

            {linkedOrder ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-700">
                <span className="text-slate-400">关联订单</span>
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
            {saved && type === "pi" && saved.status !== "void" && !saved.order_id && !convertedOrder ? (
              <Link
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                href={`/orders/new?fromDoc=${saved.id}`}
              >
                <ArrowRightLeft className="size-3.5" />
                一键转为正式订单
              </Link>
            ) : null}

            {saved && !linkedOrder?.is_refund_or_cancelled
              ? downstreamTypes.map((t) => {
                  const isPrimaryDerive =
                    (type === "pi" && (t === "ci" || t === "packing")) ||
                    (type === "ci" && t === "packing");
                  const targetLabel = t === "packing" ? "装箱单" : t.toUpperCase();
                  return (
                    <Link
                      key={t}
                      href={`/trade-documents/new?copy=${saved.id}&type=${t}${orderId ? `&order=${orderId}` : ""}`}
                      className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition ${
                        isPrimaryDerive
                          ? "border-blue-200 bg-blue-50/70 text-blue-800 hover:bg-blue-100"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                      }`}
                    >
                      <Copy className="size-3" />
                      {isPrimaryDerive ? `派生 ${targetLabel}` : `复制为 ${targetLabel}`}
                    </Link>
                  );
                })
              : null}

            {activePreviewUrl ? (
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
                {previewOpen ? "收起预览" : "PDF 预览"}
              </button>
            ) : null}
          </div>
        </div>
      )}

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

      {/* Main Content + Optional Split-Screen PDF Preview */}
      <div className={showSplitPane ? "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_520px] 2xl:grid-cols-[minmax(0,1fr)_580px]" : ""}>
        <div className="min-w-0 space-y-3">
          <fieldset disabled={disabled} className="space-y-3 disabled:opacity-80">
            <FormSection
              title="单据与关联"
              description="编号留空自动生成。关联订单仅建立业务关系，不会覆盖已填单据内容。"
            >
              <div
                className={`grid gap-2.5 sm:grid-cols-2 ${
                  showSplitPane
                    ? "xl:grid-cols-2"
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
                    disabled={disabled}
                    onChange={(nextId) => {
                      setOrderId(nextId);
                      setDirty(true);
                    }}
                  />
                </div>
                <Field
                  label="出货批次 / 内部标识（可选）"
                  value={data.shipment_label}
                  onChange={(v) => patch("shipment_label", v)}
                />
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
              locked={locked}
              onPartyChange={party}
              onBuyerReplace={(buyer) => patch("buyer", buyer)}
            />

            <FormSection title="交易与运输">
              <div
                className={`grid gap-2.5 sm:grid-cols-2 ${
                  showSplitPane
                    ? "xl:grid-cols-3"
                    : type === "packing"
                      ? "xl:grid-cols-5"
                      : "xl:grid-cols-4"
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
                          const currency = e.target.value,
                            bank = settings.banks.find((b) => b.currency === currency);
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
                    />
                    <Field
                      label={`费用金额（${data.currency}）`}
                      type="number"
                      value={data.fee}
                      onChange={(v) => patch("fee", v)}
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

            <CatalogPicker
              max={catalogTarget?.mode === "row" ? 101 - data.items.length : 100 - data.items.length + (data.items.length === 1 && !data.items[0].description ? 1 : 0)}
              defaultMultiple={catalogTarget?.mode === "batch"}
              open={catalogTarget !== null}
              onClose={() => setCatalogTarget(null)}
              onPick={pickCatalogLine}
            />

            <TradeDocumentItemsTable
              type={type}
              data={data}
              disabled={disabled}
              uploadingIndex={uploadingIndex}
              catalogAvailable={catalogAvailable}
              onUpdateItem={updateItem}
              onUploadImage={(file, idx) => void upload(file, idx)}
              onUnlinkCatalog={(idx) =>
                patch(
                  "items",
                  data.items.map((row, index) => (index === idx ? { ...row, catalog_snapshot: undefined } : row)),
                )
              }
              onOpenCatalogForRow={(idx) => setCatalogTarget({ mode: "row", index: idx })}
              onOpenCatalogBatch={() => setCatalogTarget({ mode: "batch" })}
              onAddEmptyRow={() => patch("items", [...data.items, emptyItem(crypto.randomUUID())])}
              onDuplicateRow={duplicateItemRow}
              onMoveRow={moveItemRow}
              onRemoveRow={(idx) => patch("items", data.items.filter((_, j) => j !== idx))}
              onUpdateFee={(v) => patch("fee", v)}
              totalsSummary={total}
            />

            {type === "pi" && (
              <details
                open={Boolean(data.promised_delivery_date || data.customization_notes || data.sample_confirmation)}
                className="min-w-0 rounded-2xl border border-slate-200/80 bg-white/95 p-3 shadow-sm sm:p-4"
              >
                <summary className="cursor-pointer text-sm font-semibold text-slate-950">
                  工厂交期与定制 / 打样确认（选填，贴牌改款单使用；标准款可留空）
                </summary>
                <p className="mt-1 text-xs text-slate-500">
                  仅用于内部工厂排单留痕及「一键转为正式订单」带入备注，不改变对外 PI PDF 版式。
                </p>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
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

            {type === "packing" && (
              <PackingGroupsSection
                data={data}
                cartonTemplates={cartonTemplates}
                packingEstimate={packingEstimate}
                onApplyTemplate={applyCartonTemplate}
                onUpdateGroup={updateGroup}
                onChangeData={change}
                onAddGroup={() => patch("packing_groups", [...data.packing_groups, emptyGroup(crypto.randomUUID())])}
              />
            )}

            {type !== "packing" ? (
              <BankAndTermsSection
                data={data}
                settings={settings}
                bankOpen={bankOpen}
                onToggleBank={setBankOpen}
                onSelectBank={(id) => selectBank(id)}
                onPatch={patch}
              />
            ) : (
              <FormSection title="备注与声明">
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
          </fieldset>

          {!!versions.length && (
            <details className="rounded-2xl border border-slate-200/80 bg-white/95 p-3 shadow-sm sm:p-4">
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
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-800">v{v.version}</span>
                      <span className="font-mono font-medium text-slate-900">{v.document_no}</span>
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
                          setPreview(`/api/trade-documents/${v.document_id}/pdf?version=${v.version}`);
                          setPreviewOpen(true);
                        }}
                        className="cursor-pointer text-blue-700 hover:underline"
                      >
                        预览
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
        </div>

        {/* Wide-screen Sticky Split PDF Preview */}
        {showSplitPane ? (
          <aside className="sticky top-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-md">
            {previewToolbar}
            {dirty ? (
              <div className="border-b border-amber-100 bg-amber-50/90 px-3.5 py-1.5 text-[11px] text-amber-800">
                当前显示上次保存的内容，点击「保存并预览」刷新为最新修改。
              </div>
            ) : null}
            <iframe
              key={activePreviewUrl}
              title="单据 PDF 预览"
              src={activePreviewUrl}
              className="h-[calc(100vh-148px)] min-h-[540px] w-full bg-slate-100"
            />
          </aside>
        ) : null}
      </div>

      {/* Narrow-screen Slide-Over PDF Preview Drawer */}
      <SlideOverDrawer
        open={showDrawerPreview}
        title={`PDF 预览 · ${no || "当前草稿"}`}
        subtitle={
          dirty
            ? "当前显示上次保存的内容，保存后更新预览。"
            : saved?.status === "issued"
              ? "已出具版本的正式 PDF。"
              : "草稿预览；确认出具后固定保存正式版本。"
        }
        widthClass="max-w-3xl"
        onClose={() => setPreviewOpen(false)}
        footer={
          activePreviewUrl ? (
            <div className="flex w-full items-center justify-between gap-2">
              {versions.length > 0 && saved ? (
                <select
                  aria-label="切换预览版本"
                  value={previewVersion}
                  onChange={(e) => setPreviewVersion(e.target.value)}
                  className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700"
                >
                  <option value="latest">{dirty ? "上次保存草稿" : "当前最新内容"}</option>
                  {versions.map((v) => (
                    <option key={v.id} value={String(v.version)}>
                      已出具 v{v.version}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-xs text-slate-500">可新窗口下载或打印</span>
              )}
              <a
                href={`${activePreviewUrl}${activePreviewUrl.includes("?") ? "&" : "?"}download=1`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0f274a] px-3 text-xs font-semibold text-white hover:bg-[#16365f]"
              >
                <Download className="size-3.5" />
                下载当前 PDF
              </a>
            </div>
          ) : null
        }
      >
        {activePreviewUrl ? (
          <iframe
            key={activePreviewUrl}
            title="单据 PDF 预览"
            src={activePreviewUrl}
            className="h-[calc(100vh-180px)] min-h-[500px] w-full rounded-xl border border-slate-200 bg-slate-100"
          />
        ) : null}
      </SlideOverDrawer>

      {/* Bottom Sticky Action Bar — Clear Visual Hierarchy & Isolated Danger Action */}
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
            variant="secondary"
            className="h-9 gap-1.5 px-3.5 text-xs"
            disabled={disabled || copying > 0}
            onClick={() => void run("preview")}
          >
            <Eye className="size-3.5" />
            {busy === "preview" ? "刷新中…" : previewOpen && !dirty ? "刷新预览" : "保存并预览"}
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
  );
}
