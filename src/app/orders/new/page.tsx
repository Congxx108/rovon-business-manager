import { catalogEnabled } from "@/lib/catalog/dataSource";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { FormField } from "@/components/form-field";
import { CustomerAutocompleteFields, OrderItemsInput, PaymentFields } from "@/components/order-form-controls";
import { PageHeader } from "@/components/page-header";
import { TextParseHelper } from "@/components/text-parse-helper";
import { Button, FormSection, inputClassName, labelClassName, textareaClassName } from "@/components/ui";
import { createOrder } from "@/app/orders/actions";
import { getOrderNumberPreviewAction } from "@/app/orders/number-preview-action";
import { OrderNumberFields } from "@/components/order-number-fields";
import { detectCountryFromContact } from "@/lib/country-detection";
import { todayString } from "@/lib/csv";
import { getCustomerById } from "@/lib/data";
import { roundRmb } from "@/lib/payment";
import { SHIPPING_METHODS, SHIPPING_STATUSES } from "@/lib/shipping";
import type { OrderItem } from "@/lib/types";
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
    fromDoc?: string;
  }>;
}) {
  const { error, saved, shippingWarning, savedOrderNo, product, suffix, customer: customerId, fromDoc } = await searchParams;
  const orderDate = todayString();
  const initialPreview = await getOrderNumberPreviewAction(orderDate);
  const selected = product
    ? await (await import("@/lib/catalog/sales-selection-server")).catalogDraftSelection(product, suffix)
    : null;

  let prefillCustomerName = "";
  let prefillContact = "";
  let prefillCountry = "";
  let prefillRemark = "";
  let prefillBanner = "";
  let prefillCustomerId: string | null = null;
  let sourcePi: { id: string; revision: number } | null = null;
  let convertedOrderId: string | null = null;
  let prefillItems: Array<Pick<OrderItem, "id" | "product_line" | "quantity" | "sales_amount_rmb" | "catalog_snapshot">> | undefined =
    selected?.line ? [{ id: "", product_line: "", quantity: 0, sales_amount_rmb: 0, catalog_snapshot: selected.line }] : undefined;

  if (fromDoc) {
    try {
      const doc = await readDocument(requireUuid(fromDoc));
      if (doc.document_type !== "pi" || doc.status === "void") throw new Error("来源须为未作废的 PI");
      convertedOrderId = doc.order_id ?? (await readConvertedPiOrder(doc.id))?.id ?? null;
      sourcePi = { id: doc.id, revision: doc.revision };
      prefillCustomerId = doc.customer_id ?? null;
      const d = doc.data;
      prefillCustomerName = d.buyer.contact || d.buyer.name || "";
      prefillContact = d.buyer.phone || "";
      prefillCountry = detectCountryFromContact(prefillContact) ?? "";
      if (prefillCustomerId) {
        const { data: customer } = await getCustomerById(prefillCustomerId);
        if (customer) {
          prefillCustomerName = customer.name;
          prefillContact = customer.contact ?? prefillContact;
          prefillCountry = customer.country ?? prefillCountry;
        }
      }

      const currencies = await (await import("@/lib/catalog/sales-selection-server")).catalogSalesCurrencies().catch(() => []);
      const rateRow = currencies.find((c) => c.code === d.currency.toUpperCase() && c.rate > 0);
      const rateToCny = d.currency.toUpperCase() === "CNY" ? 1 : (rateRow?.rate ?? 0);

      prefillItems = d.items.map((item) => {
        const qty = Math.max(0, Math.round(Number(item.quantity || 0)));
        const unitPrice = Number(item.unit_price || 0);
        const estRmb = qty > 0 && unitPrice > 0 && rateToCny > 0 ? roundRmb(qty * unitPrice * rateToCny) : 0;
        const lineGuess = item.catalog_snapshot?.category?.includes("书包")
          ? "书包"
          : item.catalog_snapshot?.category?.includes("男")
            ? "男包"
            : "";
        return {
          id: "",
          product_line: lineGuess,
          quantity: qty,
          sales_amount_rmb: estRmb,
          catalog_snapshot: item.catalog_snapshot ?? null,
        };
      });

      const remarkParts = [`来源单据：${doc.document_no}`];
      if (d.promised_delivery_date) remarkParts.push(`承诺交期：${d.promised_delivery_date}`);
      if (d.customization_notes) remarkParts.push(`定制要求：${d.customization_notes}`);
      if (d.sample_confirmation) remarkParts.push(`样品确认：${d.sample_confirmation}`);
      if (d.remark) remarkParts.push(`单据备注：${d.remark}`);
      prefillRemark = remarkParts.join("\n");
      prefillBanner = `已从 ${doc.document_no}（${d.currency}）带入客户、货号和商品明细。请核对成交价与人民币折算额，实际到账另行登记。`;
    } catch {
      prefillBanner = "无法读取来源单据，请手动填写订单。";
      sourcePi = null;
    }
  } else if (customerId) {
    try {
      const custRes = await getCustomerById(requireUuid(customerId));
      if (custRes.data) {
        prefillCustomerId = custRes.data.id;
        prefillCustomerName = custRes.data.name;
        prefillContact = custRes.data.contact ?? "";
        prefillCountry = custRes.data.country ?? detectCountryFromContact(prefillContact) ?? "";
        prefillBanner = `已带入客户「${custRes.data.name}」资料。`;
      }
    } catch {}
  }
  if (convertedOrderId) redirect(`/orders/${convertedOrderId}/edit`);

  return (
    <AppShell>
      <PageHeader title="新增订单" description="订单保存后会自动刷新客户统计；取消/退款订单不计入销售、数量和复购统计。" />

      {prefillBanner ? (
        <div className="mb-4 rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          {prefillBanner}
        </div>
      ) : null}
      {error || selected?.error ? (
        <div className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error || selected?.error}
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

      <form action={createOrder} className="business-form space-y-4">
        {sourcePi && <>
          <input type="hidden" name="source_pi_id" value={sourcePi.id} />
          <input type="hidden" name="source_pi_revision" value={sourcePi.revision} />
        </>}
        <FormSection title="基础信息" description="客户名和联系方式至少填写一个，方便后续客户统计和跟进。">
          <div className="mb-3">
            <TextParseHelper mode="order" />
          </div>
          <div className="business-field-grid order-basic-grid">
            <OrderNumberFields key={savedOrderNo ?? "new-order"} initialDate={orderDate} initialPreview={initialPreview} />
            <CustomerAutocompleteFields
              defaultCustomerId={prefillCustomerId}
              key={fromDoc || customerId || "blank-customer"}
              defaultCustomerName={prefillCustomerName}
              defaultContact={prefillContact}
              defaultCountry={prefillCountry}
            />
          </div>
        </FormSection>

        <FormSection title="产品与金额">
          <OrderItemsInput
            key={fromDoc ? `doc:${fromDoc}` : product ? `${product}:${suffix}` : "manual"}
            catalogAvailable={catalogEnabled()}
            defaultItems={prefillItems}
          />
        </FormSection>

        <FormSection title="付款状态" description="付款和取消/退款信息会保留记录；取消/退款订单不计入销售、数量和客户统计。">
          <div className="business-field-grid order-payment-grid">
            <PaymentFields defaultPaymentStatus={sourcePi ? "定金" : "已付全款"}>
              <label className="flex h-10 items-center gap-2 self-end rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700">
                <input name="is_refund_or_cancelled" type="checkbox" className="h-4 w-4 rounded border-slate-300" />
                是否取消/退款
              </label>
            </PaymentFields>
          </div>
        </FormSection>

        <FormSection title="发货信息" description="新订单默认未发货，可提前填写物流资料；填写资料不会自动改变发货状态。">
          <div className="business-field-grid">
            <SelectField label="发货状态" name="shipping_status" defaultValue="未发货" options={SHIPPING_STATUSES} />
            <SelectField label="物流方式" name="shipping_method" options={SHIPPING_METHODS} emptyLabel="未填写" />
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
      </form>
    </AppShell>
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
