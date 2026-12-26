import { DeliveryFields } from "@/components/delivery-fields";
import { confirmedSample, fulfillmentEnabled } from "@/lib/sample-server";
import type { Order } from "@/lib/types";
import { catalogEnabled } from "@/lib/catalog/dataSource";
import { getCatalogInquiryById } from "@/lib/catalog/catalogInquiryRepository";
import { inquiryMatcher, normalizeCatalogLine } from "@/lib/catalog/sales-selection";
import { redirect } from "next/navigation";
import { FormField } from "@/components/form-field";
import { CustomerAutocompleteFields, OrderItemsInput, OrderWarehouseHint, PaymentFields } from "@/components/order-form-controls";
import { PageHeader } from "@/components/page-header";
import { TextParseHelper } from "@/components/text-parse-helper";
import { Button, FormSection, inputClassName, labelClassName, textareaClassName } from "@/components/ui";
import { OrderFormShell } from "@/components/order-form-shell";
import { createOrderAction } from "@/app/(admin)/orders/actions";
import { getOrderNumberPreviewAction } from "@/app/(admin)/orders/number-preview-action";
import { OrderNumberFields } from "@/components/order-number-fields";
import { detectCountryFromContact } from "@/lib/country-detection";
import { todayString } from "@/lib/csv";
import { getCustomerById } from "@/lib/data";
import { totals } from "@/lib/trade-documents/model";
import { roundRmb } from "@/lib/payment";
import { SHIPPING_METHOD_OPTIONS, SHIPPING_STATUSES } from "@/lib/shipping";
import { orderCategory, type OrderDraft } from "@/lib/order-lines";
import { readConvertedPiOrder, readDocument, requireUuid } from "@/lib/trade-documents/server";

export default async function NewOrderPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    saved?: string;
    shippingWarning?: string;
    savedOrderNo?: string;
    product?: string;
    suffix?: string;
    customer?: string;
    sample?: string;
    fromDoc?: string;
    fromInquiry?: string;
  }>;
}) {
  const { error, saved, shippingWarning, savedOrderNo, product, suffix, customer: customerId, sample, fromDoc, fromInquiry } = await searchParams;
  const orderDate = todayString();
  const [initialPreview, productLineOptions, selected, enabled] = await Promise.all([
    getOrderNumberPreviewAction(orderDate),
    (await import("@/lib/catalog/sales-selection-server")).orderProductLineOptions(),
    product
      ? (await import("@/lib/catalog/sales-selection-server")).catalogDraftSelection(product, suffix)
      : Promise.resolve(null),
    fulfillmentEnabled(),
  ]);

  let prefillCustomerName = "";
  let prefillContact = "";
  let prefillCountry = "";
  let prefillShippingWarehouse = "";
  let prefillRemark = "";
  let prefillBanner = "";
  let prefillCustomerId: string | null = null;
  let sourcePi: { id: string; revision: number } | null = null;
  let sourceInquiryId: string | null = null;
  let convertedOrderId: string | null = null;
  let prefillItems: OrderDraft[] | undefined =
    selected?.line ? [{ id: "", product_line: orderCategory(selected.line), quantity: 0, unit_price_rmb: selected.line.referenceCny, sales_amount_rmb: 0, catalog_snapshot: selected.line }] : undefined;

  let contract: {currency: string; amount: string} | undefined;
  let delivery: Partial<Order> = {};
  if (fromDoc) {
    try {
      const doc = await readDocument(requireUuid(fromDoc));
      if (doc.document_purpose === "sample" || doc.data.document_purpose === "sample") return <p>样品 PI 不可转正式订单，请从已确认样品生成大货 PI。</p>;
      if (doc.document_type !== "pi" || doc.status === "void") throw new Error("来源须为未作废的 PI");
      convertedOrderId = doc.order_id ?? (await readConvertedPiOrder(doc.id))?.id ?? null;
      sourcePi = { id: doc.id, revision: doc.revision };
      prefillCustomerId = doc.customer_id ?? null;
      const d = doc.data;
      if (/^[A-Z]{3}$/.test(d.currency) && !["RMB","CNY"].includes(d.currency))
        contract = {currency: d.currency, amount: totals(d).amount};
      prefillCustomerName = d.buyer.contact || d.buyer.name || "";
      prefillContact = d.buyer.phone || "";
      prefillCountry = detectCountryFromContact(prefillContact) ?? "";
      if (prefillCustomerId) {
        const { data: customer } = await getCustomerById(prefillCustomerId);
        if (customer) {
          prefillCustomerName = customer.name;
          prefillContact = customer.contact ?? prefillContact;
          prefillCountry = customer.country ?? prefillCountry;
          prefillShippingWarehouse = customer.shipping_warehouse ?? "";
        }
      }

      const currencies = await (await import("@/lib/catalog/sales-selection-server")).catalogSalesCurrencies().catch(() => []);
      const rateRow = currencies.find((c) => c.code === d.currency.toUpperCase() && c.rate > 0);
      const rateToCny = d.currency.toUpperCase() === "CNY" ? 1 : (rateRow?.rate ?? 0);

      prefillItems = d.items.map((item) => {
        const qty = Math.max(0, Math.round(Number(item.quantity || 0)));
        const unitPrice = Number(item.unit_price || 0);
        const estRmb = qty > 0 && unitPrice > 0 && rateToCny > 0 ? roundRmb(qty * unitPrice * rateToCny) : 0;
        return {
          id: "",
          product_line: item.catalog_snapshot ? orderCategory(item.catalog_snapshot) : "",
          manual_code: item.catalog_snapshot ? null : item.model?.slice(0, 100),
          item_description: item.catalog_snapshot ? null : (item.description || item.chinese_name)?.slice(0, 240),
          unit_price_rmb: rateToCny > 0 && unitPrice > 0 && Math.round(roundRmb(unitPrice * rateToCny) * 100) * qty === Math.round(estRmb * 100)
            ? roundRmb(unitPrice * rateToCny) : null,
          quantity: qty,
          sales_amount_rmb: estRmb,
          catalog_snapshot: item.catalog_snapshot ?? null,
        };
      });

      const remarkParts = [`来源单据：${doc.document_no}`];
      delivery = {
        promised_delivery_date:d.promised_delivery_date, delivery_milestone:d.delivery_milestone,
        customization_notes:d.customization_notes, sample_confirmation:d.sample_confirmation,
        source_sample_id:d.source_sample_id, source_sample_revision:d.source_sample_revision,
        fulfillment_mode:d.source_sample_id ? "production" : "spot"
      };
      if (d.remark) remarkParts.push(`单据备注：${d.remark}`);
      prefillRemark = remarkParts.join("\n");
      prefillBanner = rateToCny > 0
        ? `已从 ${doc.document_no}（${d.currency}，参考汇率 1 ${d.currency} = ${rateToCny} CNY）带入客户、货号和商品明细。请核对成交价与人民币折算额，实际到账另行登记。`
        : `已从 ${doc.document_no}（${d.currency}）带入客户与货号，但全局汇率表尚未配置 ${d.currency} 汇率，请手动核对下方人民币金额（或在「系统设置 → 品牌与模板设置」一键填入今日参考汇率）。`;
    } catch {
      prefillBanner = "无法读取来源单据，请手动填写订单。";
      sourcePi = null;
      contract = undefined;
    }
  } else if (fromInquiry) {
    try {
      const inquiry = await getCatalogInquiryById(fromInquiry);
      if (!inquiry) throw new Error("not found");
      sourceInquiryId = inquiry.id;
      if (inquiry.customerId) {
        const { data: customer } = await getCustomerById(inquiry.customerId);
        if (customer) {
          prefillCustomerId = customer.id;
          prefillCustomerName = customer.name;
          prefillContact = customer.contact ?? inquiry.customerContact ?? "";
          prefillCountry = customer.country ?? detectCountryFromContact(prefillContact) ?? inquiry.destination ?? "";
          prefillShippingWarehouse = customer.shipping_warehouse ?? "";
        }
      } else {
        prefillCustomerName = inquiry.customerLabel || "";
        prefillContact = inquiry.customerContact || "";
        prefillCountry = detectCountryFromContact(prefillContact) ?? inquiry.destination ?? "";
      }

      const options = await (await import("@/lib/catalog/sales-selection-server")).catalogSalesOptions(inquiry.items.map((it: { productId: string }) => it.productId)).catch(() => []);
      const match = inquiryMatcher(options);
      const unmatched: string[] = [];
      const isOemInquiry = inquiry.orderMode === "oem";

      const colorNotes: string[] = [];
      prefillItems = (inquiry.items || []).map((it: {
        productId: string;
        suffix?: number;
        orderCode?: string;
        category?: string;
        qty?: number;
        colorNames?: string[];
        referenceCny?: number | null;
      }) => {
        const matched = match(it);
        if (!matched) unmatched.push(it.orderCode || it.productId);
        const snap = matched ? normalizeCatalogLine(matched) : null;
        const qty = Math.max(0, Math.round(Number(it.qty || 0)));
        const refCny = snap?.referenceCny ?? it.referenceCny ?? null;
        const estRmb = qty > 0 && refCny && refCny > 0 ? roundRmb(qty * refCny) : 0;
        const colorText = Array.isArray(it.colorNames) && it.colorNames.length > 0 ? it.colorNames.join(", ") : "";
        if (colorText) {
          colorNotes.push(`#${it.orderCode || snap?.orderCode || ""}: ${colorText}`);
        }
        return {
          id: "",
          product_line: snap ? orderCategory(snap) : "",
          manual_code: snap ? null : it.orderCode,
          unit_price_rmb: refCny,
          quantity: qty,
          sales_amount_rmb: estRmb,
          catalog_snapshot: snap,
          ...(colorText ? { color_breakdown: colorText } : {}),
          ...(isOemInquiry ? { supply_mode: "in_house" as const } : {}),
        };
      });

      if (isOemInquiry) {
        delivery = {
          fulfillment_mode: "production",
          customization_notes: ["OEM 定制 Logo", ...colorNotes].filter(Boolean).join(" · ").slice(0, 1000),
        };
      }

      const remarkParts = [`来源展厅询盘：#${inquiry.shortCode}`];
      remarkParts.push(inquiry.orderMode === "oem" ? "类型：定制 Logo (OEM)" : "类型：现货批发");
      if (inquiry.destination) remarkParts.push(`目的地：${inquiry.destination}`);
      if (colorNotes.length) remarkParts.push(`颜色偏好：${colorNotes.join("；")}`);
      prefillRemark = remarkParts.join("\n");
      prefillBanner = `已从展厅询盘 #${inquiry.shortCode} 自动带入 ${inquiry.totalStyles} 款（共 ${inquiry.totalPcs} 件）及参考人民币金额，请核对最终谈单成交价后保存。`;
      if (unmatched.length) prefillBanner += " 未能匹配以下规格，请手动核对后保存：" + unmatched.join("、");
    } catch {
      prefillBanner = "无法读取来源展厅询盘，请手动填写订单。";
      sourceInquiryId = null;
    }
  } else if (customerId) {
    try {
      const custRes = await getCustomerById(requireUuid(customerId));
      if (custRes.data) {
        prefillCustomerId = custRes.data.id;
        prefillCustomerName = custRes.data.name;
        prefillContact = custRes.data.contact ?? "";
        prefillCountry = custRes.data.country ?? detectCountryFromContact(prefillContact) ?? "";
        prefillShippingWarehouse = custRes.data.shipping_warehouse ?? "";
        prefillBanner = `已带入客户「${custRes.data.name}」资料。`;
      }
    } catch {}
  }
  if (sample && !fromDoc && !fromInquiry) {
    const source = await confirmedSample(sample, prefillCustomerId ?? undefined);
    const line = source.sample.catalog_snapshot;
    prefillItems = [{ id:"", product_line:line ? orderCategory(line) : "", quantity:0,
      item_description:source.sample.sku_summary, catalog_snapshot:line, unit_price_rmb:line?.referenceCny ?? null, sales_amount_rmb:0 }];
    delivery = {...source.fields, fulfillment_mode:"production", owner_email:source.sample.owner_email};
    prefillBanner = source.notice;
  }
  if (convertedOrderId) redirect(`/orders/${convertedOrderId}/edit`);

  return (
    <>
      <PageHeader title="新增订单" description="订单保存后会自动刷新客户统计；取消/退款订单不计入销售、数量和复购统计。" />

      {prefillBanner ? (
        <div className="mb-4 rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          {prefillBanner}
        </div>
      ) : null}
      {saved ? (
        <div className="mb-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 shadow-sm">
          <div className="font-medium">{savedOrderNo ? `订单 ${savedOrderNo} 保存成功，已刷新客户统计。` : "保存成功，已刷新客户统计。"}</div>
          {shippingWarning ? (
            <div className="mt-2 text-amber-800">已标记发货，建议补充物流方式、单号或发货日期，避免后续混淆。</div>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-3">
            <Button href="/orders/new">继续录入下一单</Button>
            <Button href="/orders" variant="secondary">返回订单列表</Button>
          </div>
        </div>
      ) : null}

      <OrderFormShell
        action={createOrderAction}
        initialError={error || selected?.error || null}
        initialCountry={prefillCountry}
        initialShippingWarehouse={prefillShippingWarehouse}
      >
        <input type="hidden" name="submission_id" value={crypto.randomUUID()} />
        {sourcePi && <>
          <input type="hidden" name="source_pi_id" value={sourcePi.id} />
          <input type="hidden" name="source_pi_revision" value={sourcePi.revision} />
        </>}
        {sourceInquiryId && <input type="hidden" name="source_inquiry_id" value={sourceInquiryId} />}
        <FormSection title="基础信息" description="客户名和联系方式至少填写一个，方便后续客户统计和跟进。">
          <div className="mb-3">
            <TextParseHelper mode="order" />
          </div>
          <div className="business-field-grid order-basic-grid">
            <OrderNumberFields key={savedOrderNo ?? "new-order"} initialDate={orderDate} initialPreview={initialPreview} />
            <CustomerAutocompleteFields
              defaultCustomerId={prefillCustomerId}
              key={savedOrderNo || sample || fromDoc || fromInquiry || customerId || "blank-customer"}
              defaultCustomerName={prefillCustomerName}
              defaultContact={prefillContact}
              defaultCountry={prefillCountry}
            />
          </div>
        </FormSection>

        <FormSection title="商品明细">
          <OrderItemsInput
            key={savedOrderNo || sample || (fromDoc ? `doc:${fromDoc}` : fromInquiry ? `inq:${fromInquiry}` : product ? `${product}:${suffix}` : "manual")}
            catalogAvailable={catalogEnabled()}
            defaultItems={prefillItems}
            productLineOptions={productLineOptions}
          />
        </FormSection>

        {enabled && <DeliveryFields order={delivery}/>}
        <FormSection title="付款状态" description="付款和取消/退款信息会保留记录；取消/退款订单不计入销售、数量和客户统计。">
          <div className="business-field-grid order-payment-grid">
            <PaymentFields allowContract contract={contract} defaultPaymentStatus={sourcePi || sample ? "定金" : "已付全款"}>
              <label className="flex h-10 items-center gap-2 self-end rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700">
                <input name="is_refund_or_cancelled" type="checkbox" className="h-4 w-4 rounded border-slate-300" />
                是否取消/退款
              </label>
            </PaymentFields>
          </div>
        </FormSection>

        <FormSection title="发货信息" description="新订单默认未发货，可提前填写物流资料；填写资料不会自动改变发货状态。">
          <OrderWarehouseHint />
          <div className="business-field-grid">
            <SelectField label="发货状态" name="shipping_status" defaultValue="未发货" options={SHIPPING_STATUSES.filter(s => s !== "部分发货")} />
            <SelectField label="物流方式" name="shipping_method" options={SHIPPING_METHOD_OPTIONS} emptyLabel="未填写" />
            <FormField label="物流/快运公司" name="shipping_company" />
            <FormField label="物流单号/货运单号" name="tracking_no" />
            <FormField label="发货日期" name="shipping_date" type="date" />
          </div>
          <div className="mt-3">
            <FormField label="发货备注" name="shipping_remark" textarea rows={3} />
          </div>
        </FormSection>

        <FormSection title="备注">
          <label className={labelClassName}>
            备注
            <textarea name="remark" defaultValue={prefillRemark} className={`${textareaClassName} min-h-[120px]`} />
          </label>
        </FormSection>

        <div className="sticky bottom-0 z-10 -mx-2 mt-6 flex flex-wrap justify-end gap-3 rounded-t-2xl border border-slate-200 bg-white/92 px-3 py-3 shadow-lg shadow-slate-900/5 backdrop-blur">
          <Button href="/orders" variant="secondary">返回订单列表</Button>
          <Button type="submit" name="after_save" value="orders">保存订单</Button>
          <Button type="submit" name="after_save" value="new">保存并继续新增</Button>
        </div>
      </OrderFormShell>
    </>
  );
}

function SelectField({
  label,
  name,
  options,
  defaultValue,
  emptyLabel,
}: {
  label: string;
  name: string;
  options: readonly string[];
  defaultValue?: string;
  emptyLabel?: string;
}) {
  return (
    <label className={labelClassName}>
      {label}
      <select name={name} defaultValue={defaultValue ?? ""} className={inputClassName}>
        {emptyLabel ? <option value="">{emptyLabel}</option> : null}
        {options.map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}
