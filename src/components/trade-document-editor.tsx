"use client";

import { CatalogPicker } from "@/components/catalog-picker";
import { ExchangeRateStrip } from "@/components/exchange-rate-strip";
import { estimatePackingLoad } from "@/lib/packing-estimator";
import {
  catalogChoiceKey,
  catalogTradeFields,
  suggestTradeUnitPrice,
  type CatalogCurrencyRate,
  type CatalogLine,
  type CatalogOption,
} from "@/lib/catalog/sales-selection";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { compressImageInBrowser } from "@/lib/catalog/browserImage";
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
type OrderOption = { id: string; order_no: string; customer_name: string };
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
  convertedOrder?: { id: string; order_no: string; source_pi_version?: number | null } | null;
  catalogAvailable?: boolean;
}) {
  const router = useRouter(),
    [saved, setSaved] = useState(initial),
    [data, setData] = useState(initialData),
    [no, setNo] = useState(initial?.document_no ?? ""),
    [date, setDate] = useState(initial?.document_date ?? localDate()),
    [orderId, setOrderId] = useState(initial?.order_id ?? initialOrderId),
    [busy, setBusy] = useState(""),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [preview, setPreview] = useState(
      initial
        ? `/api/trade-documents/${initial.id}/pdf?revision=${initial.revision}`
        : "",
    ),
    [dirty, setDirty] = useState(!initial),
    [bankOpen, setBankOpen] = useState(
      !initialData.bank_profile_id || !!initialData.bank_override,
    );
  const [copying, setCopying] = useState(0);
  const [catalogIndex, setCatalogIndex] = useState<number | null>(null);
  const locked = saved?.status === "void",
    disabled = !!busy || locked;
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
          row.id === itemId && !row.image_path && row.catalog_snapshot && catalogChoiceKey(row.catalog_snapshot) === choice ? { ...row, image_path: json.path } : row,
        ),
      }));
      setDirty(true);
    } catch {
      /* Product data already applied; manual upload remains available if image copy fails. */
    }
  }
  function pickCatalogLine(options: CatalogOption[], currencies: CatalogCurrencyRate[] = []) {
    if (catalogIndex === null || data.items.length + options.length - 1 > 100) return;
    const rows = options.map((option, i) => {
      const old = i ? emptyItem(crypto.randomUUID()) : data.items[catalogIndex];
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
      const selected = old.catalog_snapshot && catalogChoiceKey(old.catalog_snapshot) === catalogChoiceKey(cleanLine)
        ? old.catalog_snapshot : cleanLine;
      const suggested = catalogTradeFields(selected);
      const prior = old.catalog_snapshot ? catalogTradeFields(old.catalog_snapshot) : null;
      const suggestedPrice = type !== "packing"
        ? suggestTradeUnitPrice(selected.referenceCny, data.currency, currencies)
        : "";
      const priorPrice = type !== "packing" && old.catalog_snapshot
        ? suggestTradeUnitPrice(old.catalog_snapshot.referenceCny, data.currency, currencies)
        : "";
      const suggestedMaterial = option.materialEnglish || option.material || "";
      const nextPrice = suggestedPrice && (!old.unit_price || old.unit_price === priorPrice)
        ? suggestedPrice
        : old.unit_price;
      return {
        ...old,
        description: !old.description || old.description === prior?.description ? suggested.description : old.description,
        chinese_name: !old.chinese_name || old.chinese_name === prior?.chinese_name ? suggested.chinese_name : old.chinese_name,
        model: !old.model || old.model === prior?.model ? suggested.model : old.model,
        material: type === "packing" && suggestedMaterial && !old.material ? suggestedMaterial : old.material,
        unit_price: type !== "packing" ? nextPrice : old.unit_price,
        catalog_snapshot: selected,
      };
    });
    const items = [...data.items];
    items[catalogIndex] = rows[0];
    patch("items", [...items, ...rows.slice(1)]);
    setMessage("已带入 " + rows.length + " 个规格，请核对数量和价格。");
    let index = 0;
    async function copyImages() {
      while (index < rows.length) {
        const i = index++;
        const url = options[i].imageUrl;
        if (url && !rows[i].image_path) await importFactoryImage(rows[i].id, url, catalogChoiceKey(options[i]));
      }
    }
    setCopying(n => n + 1);
    void Promise.all(Array.from({ length: Math.min(3, rows.length) }, copyImages))
      .finally(() => setCopying(n => n - 1));
    setCatalogIndex(null);
  }
  function updateGroup(
    index: number,
    key: keyof TradeData["packing_groups"][number],
    value: string,
  ) {
    patch(
      "packing_groups",
      data.packing_groups.map((x, i) =>
        i === index ? { ...x, [key]: value } : x,
      ),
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
        setMessage("单据已作废，历史版本已保留");
        router.refresh();
        return;
      }
      const doc = !dirty && saved ? saved : await save();
      if (action === "issue") {
        const json = await api(`/api/trade-documents/${doc.id}/issue`, {
          revision: doc.revision,
        });
        setSaved(json.document);
        setPreview(
          `/api/trade-documents/${doc.id}/pdf?version=${json.document.current_version}`,
        );
        setMessage(
          `已确认出具第 ${json.document.current_version} 版，历史 PDF 已固定保存`,
        );
        router.refresh();
      } else {
        setPreview(
          `/api/trade-documents/${doc.id}/pdf?revision=${doc.revision}`,
        );
        setMessage(
          action === "preview" ? "已保存，正在载入 PDF 预览" : "单据已保存",
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy("");
    }
  }
  async function upload(file: File, index: number) {
    setBusy("upload");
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
    }
  }
  let total: ReturnType<typeof totals> | null = null;
  try {
    total = totals(data);
  } catch {
    /* Allow incomplete numeric text while typing; server validates on save. */
  }
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-sm leading-5 text-blue-900">
        客户需要时才制作。单据可以不关联订单，PI
        未成单可保留；保存、出具或作废均不改变订单与经营统计。
      </div>
      {type !== "packing" ? <ExchangeRateStrip /> : null}
      {error && (
        <div
          role="alert"
          className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}
      {message && (
        <div
          role="status"
          className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"
        >
          {message}
        </div>
      )}
      {saved && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
          <span>
            {saved.status === "draft"
              ? "草稿"
              : saved.status === "issued"
                ? "已出具"
                : "已作废"}{" "}
            · 已出具 {saved.current_version} 版
          </span>
          {(["pi", "ci", "packing"] as DocumentType[]).map((t) => (
            <Link
              key={t}
              className="text-blue-700 hover:underline"
              href={`/trade-documents/new?copy=${saved.id}&type=${t}`}
            >
              复制为 {t === "packing" ? "装箱单" : t.toUpperCase()}
            </Link>
          ))}
          {convertedOrder && (
            <Link className="text-blue-700 underline" href={`/orders/${convertedOrder.id}/edit`}>
              已转订单 {convertedOrder.order_no}{convertedOrder.source_pi_version ? ` · PI 第 ${convertedOrder.source_pi_version} 版` : ""}
            </Link>
          )}
          {type === "pi" && saved.status !== "void" && !saved.order_id && !convertedOrder && (
            <Link
              className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              href={`/orders/new?fromDoc=${saved.id}`}
            >
              一键转为正式订单
            </Link>
          )}
        </div>
      )}
      <fieldset disabled={disabled} className="space-y-3 disabled:opacity-80">
        <FormSection
          title="单据与关联"
          description="编号留空自动生成。关联订单只建立关系，不会覆盖单据内容。"
        >
          <div
            className={`grid gap-2 sm:grid-cols-2 ${type === "pi" ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}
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
            <label className={labelClassName}>
              关联订单（可选）
              <select
                aria-label="关联订单（可选）"
                className={inputClassName}
                value={orderId}
                onChange={(e) => {
                  setOrderId(e.target.value);
                  setDirty(true);
                }}
              >
                <option value="">不关联订单</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.order_no} · {o.customer_name}
                  </option>
                ))}
              </select>
            </label>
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
            className={`grid gap-2 sm:grid-cols-2 ${type === "packing" ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}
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
                        bank = settings.banks.find(
                          (b) => b.currency === currency,
                        );
                      selectBank(bank?.id ?? "", currency);
                    }}
                  >
                    {[...new Set([...settings.currencies, data.currency])].map(
                      (c) => (
                        <option key={c}>{c}</option>
                      ),
                    )}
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
        <FormSection
          title="商品明细"
          description={
            type === "packing"
              ? "混箱商品可选择同一装箱组，箱数、重量和体积只计算一次。"
              : "成交单价按本单填写；从订单带入的资料需要补充英文描述、规格与单价。"
          }
        >
          <CatalogPicker max={101 - data.items.length} open={catalogIndex !== null} onClose={() => setCatalogIndex(null)} onPick={pickCatalogLine} />
          <div className="space-y-4">
            {data.items.map((item, i) => (
              <div
                key={item.id}
                className="rounded-lg border border-slate-200 bg-slate-50/60 p-3"
              >
                <div className="mb-2 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold">商品 {i + 1}</h3>
                    {item.catalog_snapshot && <p className="mt-1 text-xs text-slate-600"><strong>{item.catalog_snapshot.orderCode}</strong> {item.catalog_snapshot.specification}{type !== "packing" && item.catalog_snapshot.referenceCny !== null && " · 参考 ¥" + item.catalog_snapshot.referenceCny + " / 件"}</p>}
                  </div>
                  <div className="flex flex-wrap justify-end gap-1">
                    {catalogAvailable && <Button type="button" variant="secondary" onClick={() => setCatalogIndex(i)}>{item.catalog_snapshot ? "换款" : "从产品库选款"}</Button>}
                    {item.catalog_snapshot && <Button type="button" variant="ghost" onClick={() => patch("items", data.items.map((row, index) => index === i ? { ...row, catalog_snapshot: undefined } : row))}>取消关联</Button>}
                  <Button
                    variant="ghost"
                    disabled={data.items.length === 1}
                    onClick={() =>
                      patch(
                        "items",
                        data.items.filter((_, j) => j !== i),
                      )
                    }
                  >
                    移除
                  </Button>
                  </div>
                </div>
                {type !== "packing" ? (
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_auto]">
                    <Field
                      label="英文描述"
                      value={item.description}
                      onChange={(v) => updateItem(i, "description", v)}
                      wide
                      className="sm:col-span-2 xl:col-span-1"
                    />
                    <Field
                      label="规格 / 型号"
                      value={item.model}
                      onChange={(v) => updateItem(i, "model", v)}
                      className="sm:col-span-2 xl:col-span-1"
                    />
                    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1.2fr)] gap-2 sm:col-span-2 xl:col-span-1 xl:w-[21rem]">
                      <Field
                        label="单位"
                        value={item.unit}
                        onChange={(v) => updateItem(i, "unit", v)}
                      />
                      <Field
                        label="数量（件）"
                        type="number"
                        value={item.quantity}
                        onChange={(v) => updateItem(i, "quantity", v)}
                      />
                      <Field
                        label={`成交单价（${data.currency}）`}
                        type="number"
                        value={item.unit_price}
                        onChange={(v) => updateItem(i, "unit_price", v)}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 xl:grid-cols-12">
                    <Field
                      label="英文描述"
                      value={item.description}
                      onChange={(v) => updateItem(i, "description", v)}
                      wide
                      className="col-span-2 xl:col-span-4"
                    />
                    <Field
                      label="中文品名"
                      value={item.chinese_name}
                      onChange={(v) => updateItem(i, "chinese_name", v)}
                      className="xl:col-span-2"
                    />
                    <Field
                      label="材质"
                      value={item.material}
                      onChange={(v) => updateItem(i, "material", v)}
                      className="xl:col-span-2"
                    />
                    <Field
                      label="HS Code"
                      value={item.hs_code}
                      onChange={(v) => updateItem(i, "hs_code", v)}
                      className="xl:col-span-2"
                    />
                    <Field
                      label="数量（件）"
                      type="number"
                      value={item.quantity}
                      onChange={(v) => updateItem(i, "quantity", v)}
                      className="xl:col-span-2"
                    />
                    <Field
                      label="品牌信息"
                      value={item.brand}
                      onChange={(v) => updateItem(i, "brand", v)}
                      className="xl:col-span-2"
                    />
                    <Field
                      label="电池信息"
                      value={item.battery}
                      onChange={(v) => updateItem(i, "battery", v)}
                      className="xl:col-span-2"
                    />
                    <label
                      className={`${labelClassName} col-span-2 xl:col-span-8`}
                    >
                      装箱组
                      <select
                        aria-label="装箱组"
                        className={inputClassName}
                        value={item.packing_group}
                        onChange={(e) =>
                          updateItem(i, "packing_group", e.target.value)
                        }
                      >
                        <option value="">请选择</option>
                        {data.packing_groups.map((g, j) => (
                          <option key={g.id} value={g.id}>
                            {g.label || `装箱组 ${j + 1}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="text-sm text-slate-600">
                    商品图片
                    <input
                      aria-label={`商品 ${i + 1} 图片`}
                      className="ml-2 max-w-[220px] text-xs"
                      type="file"
                      accept="image/jpeg,image/png"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void upload(file, i);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {item.image_path && (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/trade-documents/assets?path=${encodeURIComponent(item.image_path)}`}
                        alt={item.description || `商品 ${i + 1}`}
                        className="h-10 w-10 rounded border border-slate-200 bg-white object-contain"
                      />
                      <a
                        className="text-sm text-blue-700"
                        target="_blank"
                        rel="noreferrer"
                        href={`/api/trade-documents/assets?path=${encodeURIComponent(item.image_path)}`}
                      >
                        查看图片
                      </a>
                      <Button
                        variant="ghost"
                        onClick={() => updateItem(i, "image_path", "")}
                      >
                        清除图片
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
          <Button
            className="mt-4"
            variant="secondary"
            disabled={data.items.length >= 100}
            onClick={() =>
              patch("items", [...data.items, emptyItem(crypto.randomUUID())])
            }
          >
            添加商品
          </Button>
        </FormSection>
        {type === "pi" && (
          <details
            open={Boolean(data.promised_delivery_date || data.customization_notes || data.sample_confirmation)}
            className="min-w-0 rounded-xl border border-slate-200/80 bg-white/95 p-3 shadow-sm sm:p-4"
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
      <div className="sticky bottom-2 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur [&_button]:h-9 [&_a]:h-9">
        <span className="mr-auto text-sm text-slate-700">
          {total
            ? type === "packing"
              ? `${total.quantity} 件 · ${total.cartons} 箱 · ${total.cbm} CBM`
              : `${total.quantity} 件 · ${data.currency} ${total.amount}`
            : "请检查数字输入"}
          {dirty ? " · 未保存" : ""}
        </span>
        {copying > 0 && <span role="status" className="text-sm text-slate-600">正在带入商品图片…</span>}
        <Button disabled={disabled || copying > 0 || !dirty} onClick={() => void run("save")}>
          {busy === "save"
            ? "保存中…"
            : saved?.current_version
              ? "保存修订草稿"
              : "保存草稿"}
        </Button>
        <Button
          variant="secondary"
          disabled={disabled || copying > 0}
          onClick={() => void run("preview")}
        >
          保存并预览
        </Button>
        <Button
          disabled={disabled || copying > 0 || (!dirty && saved?.status === "issued")}
          onClick={() => void run("issue")}
        >
          {busy === "issue" ? "正在生成…" : "确认出具 PDF"}
        </Button>
        {saved && (
          <Button
            variant="danger"
            disabled={disabled}
            onClick={() => void run("void")}
          >
            作废
          </Button>
        )}
        <Button href="/trade-documents" variant="ghost">
          返回列表
        </Button>
      </div>
      {preview && (
        <FormSection
          title="PDF 预览"
          description={
            dirty
              ? "当前显示上次保存的内容，保存后更新预览。"
              : saved?.status === "draft"
                ? "草稿预览；确认出具后固定保存正式 PDF。"
                : "已出具版本的 PDF，不受后续设置变化影响。"
          }
        >
          <a
            className="text-sm font-semibold text-blue-700 hover:underline"
            href={`${preview}&download=1`}
            target="_blank"
            rel="noreferrer"
          >
            下载当前 PDF
          </a>
          <iframe
            title="单据 PDF 预览"
            src={preview}
            className="mt-3 h-[650px] w-full rounded-lg border border-slate-200"
          />
        </FormSection>
      )}
      {!!versions.length && (
        <FormSection title="已出具的历史版本">
          <div className="space-y-2">
            {versions.map((v) => (
              <div
                key={v.id}
                className="flex flex-wrap items-center gap-3 text-sm"
              >
                <span>
                  第 {v.version} 版 · {v.document_no} ·{" "}
                  {new Date(v.created_at).toLocaleString("zh-CN", {
                    timeZone: "Asia/Hong_Kong",
                  })}
                </span>
                <a
                  className="text-blue-700"
                  target="_blank"
                  rel="noreferrer"
                  href={`/api/trade-documents/${v.document_id}/pdf?version=${v.version}`}
                >
                  预览
                </a>
                <a
                  className="text-blue-700"
                  href={`/api/trade-documents/${v.document_id}/pdf?version=${v.version}&download=1`}
                >
                  下载
                </a>
              </div>
            ))}
          </div>
        </FormSection>
      )}
    </div>
  );
}
