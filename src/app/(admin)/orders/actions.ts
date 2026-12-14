"use server";

import { revalidatePath } from "next/cache";
import { invalidateDataTags } from "@/lib/cache-tags";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { catalogChoiceKey, isItemId, normalizeCatalogChoice, type CatalogLine } from "@/lib/catalog/sales-selection";
import { refreshCustomersFromOrders } from "@/lib/customers";
import { hongKongToday } from "@/lib/followups";
import { computeOrderBalance, PAYMENT_CURRENCIES, PAYMENT_TYPES, RMB_PAYMENT_METHODS } from "@/lib/payment";
import { needsShippingInfoReminder, normalizeShippingMethod, normalizeShippingStatus } from "@/lib/shipping";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

type ParsedOrderItem = {
  product_line: string;
  quantity: number;
  sales_amount_rmb: number;
  sort_order: number;
};

function textValue(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numberValue(formData: FormData, key: string) {
  const value = textValue(formData, key);
  return value ? Number(value) : 0;
}

function redirectWithOrderError(message: string): never {
  redirect(`/orders/new?error=${encodeURIComponent(message)}`);
}

function redirectWithEditOrderError(id: string, message: string): never {
  redirect(`/orders/${id}/edit?error=${encodeURIComponent(message)}`);
}

function shippingPayload(formData: FormData) {
  const shippingStatus = normalizeShippingStatus(textValue(formData, "shipping_status"));
  return {
    shipping_status: shippingStatus,
    shipping_method: normalizeShippingMethod(textValue(formData, "shipping_method")),
    shipping_company: textValue(formData, "shipping_company"),
    tracking_no: textValue(formData, "tracking_no"),
    shipping_date: textValue(formData, "shipping_date"),
    shipping_remark: textValue(formData, "shipping_remark"),
  };
}

function paymentPayload(formData: FormData) {
  const paymentStatus = textValue(formData, "payment_status") === "定金" ? "定金" : "已付全款";
  const paymentCurrency = normalizeOption(textValue(formData, "payment_currency"), PAYMENT_CURRENCIES);
  return {
    payment_status: paymentStatus,
    deposit_amount_rmb: paymentStatus === "定金" ? numberValue(formData, "deposit_amount_rmb") : 0,
    payment_currency: paymentCurrency,
    rmb_payment_method: paymentCurrency === "RMB" ? normalizeOption(textValue(formData, "rmb_payment_method"), RMB_PAYMENT_METHODS) : null,
    payment_remark: textValue(formData, "payment_remark"),
  };
}

function normalizeOption<T extends readonly string[]>(value: string | null, options: T) {
  if (!value) return null;
  return options.includes(value) ? value : "其他";
}

function orderItemsFromFormData(formData: FormData) {
  const productLines = formData.getAll("item_product_line");
  const quantities = formData.getAll("item_quantity");
  const salesAmounts = formData.getAll("item_sales_amount_rmb");

  return productLines
    .map((value, index): ParsedOrderItem => ({
      product_line: typeof value === "string" && value.trim() ? value.trim() : "",
      quantity: typeof quantities[index] === "string" && quantities[index].trim() ? Number(quantities[index]) : 0,
      sales_amount_rmb: typeof salesAmounts[index] === "string" && salesAmounts[index].trim() ? Number(salesAmounts[index]) : 0,
      sort_order: index,
    }))
    .filter((item) => item.product_line || item.quantity > 0 || item.sales_amount_rmb > 0);
}

function validateOrderItems(items: ParsedOrderItem[], onError: (message: string) => never) {
  if (!items.length) onError("请至少填写一条产品明细");

  for (const item of items) {
    if (!item.product_line) onError("产品类目不能为空");
    if (!Number.isFinite(item.quantity) || item.quantity < 0) onError("产品明细数量不能小于 0");
    if (!Number.isFinite(item.sales_amount_rmb) || item.sales_amount_rmb < 0) onError("产品明细销售额不能小于 0");
  }
}

function orderItemsSummary(items: ParsedOrderItem[]) {
  const productLines = Array.from(new Set(items.map((item) => item.product_line).filter(Boolean)));
  return {
    productLine: productLines.length === 1 ? productLines[0] : "混合",
    quantity: items.reduce((sum, item) => sum + item.quantity, 0),
    salesAmountRmb: items.reduce((sum, item) => sum + item.sales_amount_rmb, 0),
  };
}

async function replaceOrderItems(orderId: string, items: ParsedOrderItem[]) {
  const supabase = getSupabaseAdminClient();
  const { error: deleteError } = await supabase.from("order_items").delete().eq("order_id", orderId);
  if (deleteError) throw new Error(deleteError.message);

  const { error: insertError } = await supabase.from("order_items").insert(
    items.map((item) => ({
      order_id: orderId,
      product_line: item.product_line,
      quantity: item.quantity,
      sales_amount_rmb: item.sales_amount_rmb,
      sort_order: item.sort_order,
    })),
  );
  if (insertError) throw new Error(insertError.message);
}

async function saveCatalogOrder(
  id: string | null,
  values: Record<string, unknown>,
  items: ParsedOrderItem[],
  formData: FormData,
) {
  const supabase = getSupabaseAdminClient();
  const ids = formData.getAll("item_id");
  const submitted = formData.getAll("item_catalog_choice");
  const customerId = textValue(formData, "customer_id");
  const sourceId = textValue(formData, "source_pi_id");
  if ((customerId && !isItemId(customerId)) || (sourceId && !isItemId(sourceId))) {
    throw new Error("客户或来源单据标识无效");
  }
  if (submitted.length && submitted.length !== formData.getAll("item_product_line").length) throw new Error("产品明细选款不完整，请刷新后重试");
  const choices = items.map(item => {
    const choice = submitted[item.sort_order];
    return typeof choice === "string" && choice ? normalizeCatalogChoice(JSON.parse(choice)) : null;
  });
  const previous = new Map<string, CatalogLine>();
  if (id && choices.some(Boolean)) {
    const { data, error } = await supabase.from("order_items").select("id,catalog_snapshot").eq("order_id", id);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) if (row.catalog_snapshot) previous.set(row.id, row.catalog_snapshot);
  }
  const existingIds = items.map(item => {
    const rowId = ids[item.sort_order];
    if (!rowId) return null;
    if (typeof rowId !== "string" || !isItemId(rowId)) throw new Error("产品明细标识不正确，请刷新后重试");
    return rowId;
  });
  const sourceSnapshots = new Map<string, CatalogLine>();
  if (sourceId && choices.some(Boolean)) {
    const source = await (await import("@/lib/trade-documents/server")).readDocument(sourceId);
    for (const row of source.data.items) {
      if (row.catalog_snapshot) sourceSnapshots.set(catalogChoiceKey(row.catalog_snapshot), row.catalog_snapshot);
    }
  }
  const snapshots = choices.some(Boolean)
    ? await (await import("@/lib/catalog/sales-selection-server")).catalogSnapshots(
      choices, existingIds.map((rowId, index) => {
        if (rowId) return previous.get(rowId) ?? null;
        const choice = choices[index];
        return choice ? sourceSnapshots.get(catalogChoiceKey(choice)) ?? null : null;
      }),
    ) : [];
  const argumentsToSave = {
    p_order_id: id,
    p_expected_at: id ? textValue(formData, "order_updated_at") : null,
    p_order: values,
    p_items: items.map((item, index) => ({ ...item, id: existingIds[index], catalog_snapshot: snapshots[index] ?? null })),
  };
  const { data, error } = sourceId || customerId || formData.has("customer_id")
    ? await supabase.rpc("save_order_with_business_links", {
      ...argumentsToSave,
      p_customer_id: customerId,
      p_source_pi_id: sourceId,
      p_source_pi_revision: sourceId ? Number(textValue(formData, "source_pi_revision")) : null,
    })
    : await supabase.rpc("save_order_with_catalog_items", argumentsToSave);
  if (error) throw new Error(error.message);
  if (!data?.id) throw new Error("未返回订单 ID");
  return data as { id: string; order_no: string; alreadyConverted?: boolean };
}

function parseOrderSubmission(
  formData: FormData,
  onError: (message: string) => never,
  enforceShipmentPaymentGate = false,
) {
  const orderDate = textValue(formData, "order_date");
  const customerName = textValue(formData, "customer_name");
  const contact = textValue(formData, "contact");
  const country = textValue(formData, "country");
  const items = orderItemsFromFormData(formData);
  const shipping = shippingPayload(formData);
  const payment = paymentPayload(formData);

  validateOrderItems(items, onError);
  const summary = orderItemsSummary(items);

  if (!orderDate) onError("订单日期不能为空");
  if (!customerName && !contact) onError("客户名或联系方式至少填写一个");
  if (!country) onError("国家/渠道不能为空");
  if (payment.deposit_amount_rmb < 0) onError("定金金额不能小于 0");
  if (
    enforceShipmentPaymentGate &&
    (shipping.shipping_status === "已发货" || shipping.shipping_status === "部分发货") &&
    (formData.get("is_refund_or_cancelled") === "on" ||
      (payment.payment_status === "定金" && payment.deposit_amount_rmb < summary.salesAmountRmb))
  ) {
    onError("尾款结清后才可发货，已取消或退款订单不可发货");
  }

  return {
    items,
    shipping,
    customerTarget: {
      customerId: textValue(formData, "customer_id"),
      contact,
      customerName: customerName ?? contact,
      country,
    },
    payload: {
      order_no: textValue(formData, "order_no"),
      order_date: orderDate,
      customer_name: customerName ?? contact,
      contact,
      country,
      product_line: summary.productLine,
      quantity: summary.quantity,
      sales_amount_rmb: summary.salesAmountRmb,
      order_status: "已成交",
      ...payment,
      ...shipping,
      is_refund_or_cancelled: formData.get("is_refund_or_cancelled") === "on",
      remark: textValue(formData, "remark"),
    },
  };
}

import type { OrderFormState } from "@/components/order-form-shell";

class OrderValidationError extends Error {}

function failOrderValidation(message: string): never {
  throw new OrderValidationError(message);
}

export async function createOrderAction(_prevState: OrderFormState, formData: FormData): Promise<OrderFormState> {
  await requireUser();
  const supabase = getSupabaseAdminClient();
  let parsed: ReturnType<typeof parseOrderSubmission>;
  try {
    parsed = parseOrderSubmission(formData, failOrderValidation, true);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "订单校验失败，请检查表单" };
  }
  const { items, shipping, customerTarget, payload } = parsed;

  let insertedOrder: { id: string; order_no: string; alreadyConverted?: boolean };
  try {
    if (formData.has("item_catalog_choice") || formData.has("source_pi_id") || formData.has("customer_id")) {
      insertedOrder = await saveCatalogOrder(null, payload, items, formData);
    } else {
      const { data, error } = await supabase.from("orders").insert(payload).select("id,order_no").single();
      if (error) throw new Error(error.message);
      if (!data?.id) throw new Error("未返回订单 ID");
      insertedOrder = data;
      await replaceOrderItems(insertedOrder.id, items);
    }
  } catch (error) {
    return { error: "订单保存失败：" + (error instanceof Error ? error.message : "未知错误") };
  }

  if (insertedOrder.alreadyConverted) redirect(`/orders/${insertedOrder.id}/edit`);
  await refreshCustomersFromOrders([customerTarget]);

  const sourceInquiryId = textValue(formData, "source_inquiry_id");
  if (sourceInquiryId && isItemId(sourceInquiryId)) {
    try {
      const { updateCatalogInquiry } = await import("@/lib/catalog/catalogInquiryRepository");
      await updateCatalogInquiry(sourceInquiryId, { status: "ordered", linkedOrderId: insertedOrder.id });
    } catch {
      // Non-blocking: inquiry status update should never fail saving an order.
    }
  }

  invalidateDataTags("orders", "customers");
  revalidatePath("/orders");
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  revalidatePath("/catalog/shares");
  const sourceId = textValue(formData, "source_pi_id");
  if (sourceId) {
    revalidatePath(`/trade-documents/${sourceId}`);
    redirect(`/orders/${insertedOrder.id}/edit?saved=1`);
  }
  const warning = needsShippingInfoReminder(shipping.shipping_status, shipping.tracking_no, shipping.shipping_date) ? "&shippingWarning=1" : "";
  const savedOrderNo = `&savedOrderNo=${encodeURIComponent(insertedOrder.order_no)}`;
  if (textValue(formData, "after_save") === "orders") {
    redirect(`/orders?saved=1${savedOrderNo}${warning}`);
  }
  redirect(`/orders/new?saved=1${savedOrderNo}${warning}`);
}

export async function updateOrderAction(id: string, _prevState: OrderFormState, formData: FormData): Promise<OrderFormState> {
  await requireUser();
  const supabase = getSupabaseAdminClient();
  let parsed: ReturnType<typeof parseOrderSubmission>;
  try {
    parsed = parseOrderSubmission(formData, failOrderValidation);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "订单校验失败，请检查表单" };
  }
  const { items, shipping, customerTarget, payload } = parsed;
  const { data: previousOrder } = await supabase
    .from("orders")
    .select("customer_id,contact,customer_name,country")
    .eq("id", id)
    .maybeSingle();

  try {
    if (formData.has("item_catalog_choice") || formData.has("customer_id")) {
      await saveCatalogOrder(id, payload, items, formData);
    } else {
      const { error } = await supabase.from("orders").update(payload).eq("id", id);
      if (error) throw new Error(error.message);
      await replaceOrderItems(id, items);
    }
  } catch (error) {
    return { error: "订单更新失败：" + (error instanceof Error ? error.message : "未知错误") };
  }

  await refreshCustomersFromOrders([
    ...(previousOrder ? [{
      customerId: previousOrder.customer_id,
      contact: previousOrder.contact,
      customerName: previousOrder.customer_name,
      country: previousOrder.country,
    }] : []),
    { ...customerTarget, customerId: customerTarget.customerId ?? previousOrder?.customer_id },
  ]);
  invalidateDataTags("orders", "customers");
  revalidatePath("/orders");
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  const warning = needsShippingInfoReminder(shipping.shipping_status, shipping.tracking_no, shipping.shipping_date) ? "&shippingWarning=1" : "";
  redirect(`/orders/${id}/edit?saved=1${warning}`);
}

export async function createOrder(formData: FormData) {
  await requireUser();
  const supabase = getSupabaseAdminClient();
  const { items, shipping, customerTarget, payload } = parseOrderSubmission(formData, redirectWithOrderError, true);

  let insertedOrder: { id: string; order_no: string; alreadyConverted?: boolean };
  try {
    if (formData.has("item_catalog_choice") || formData.has("source_pi_id") || formData.has("customer_id")) {
      insertedOrder = await saveCatalogOrder(null, payload, items, formData);
    } else {
      const { data, error } = await supabase.from("orders").insert(payload).select("id,order_no").single();
      if (error) throw new Error(error.message);
      if (!data?.id) throw new Error("未返回订单 ID");
      insertedOrder = data;
      await replaceOrderItems(insertedOrder.id, items);
    }
  } catch (error) {
    redirectWithOrderError("订单保存失败：" + (error instanceof Error ? error.message : "未知错误"));
  }

  if (insertedOrder.alreadyConverted) redirect(`/orders/${insertedOrder.id}/edit`);
  await refreshCustomersFromOrders([customerTarget]);

  invalidateDataTags("orders", "customers");
  revalidatePath("/orders");
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  const sourceId = textValue(formData, "source_pi_id");
  if (sourceId) {
    revalidatePath(`/trade-documents/${sourceId}`);
    redirect(`/orders/${insertedOrder.id}/edit?saved=1`);
  }
  const warning = needsShippingInfoReminder(shipping.shipping_status, shipping.tracking_no, shipping.shipping_date) ? "&shippingWarning=1" : "";
  const savedOrderNo = `&savedOrderNo=${encodeURIComponent(insertedOrder.order_no)}`;
  if (textValue(formData, "after_save") === "orders") {
    redirect(`/orders?saved=1${savedOrderNo}${warning}`);
  }
  redirect(`/orders/new?saved=1${savedOrderNo}${warning}`);
}

export async function updateOrder(id: string, formData: FormData) {
  await requireUser();
  const supabase = getSupabaseAdminClient();
  const { items, shipping, customerTarget, payload } = parseOrderSubmission(
    formData,
    (message) => redirectWithEditOrderError(id, message),
  );
  const { data: previousOrder } = await supabase
    .from("orders")
    .select("customer_id,contact,customer_name,country")
    .eq("id", id)
    .maybeSingle();

  try {
    if (formData.has("item_catalog_choice") || formData.has("customer_id")) {
      await saveCatalogOrder(id, payload, items, formData);
    } else {
      const { error } = await supabase.from("orders").update(payload).eq("id", id);
      if (error) throw new Error(error.message);
      await replaceOrderItems(id, items);
    }
  } catch (error) {
    redirectWithEditOrderError(id, "订单更新失败：" + (error instanceof Error ? error.message : "未知错误"));
  }

  await refreshCustomersFromOrders([
    ...(previousOrder ? [{
      customerId: previousOrder.customer_id,
      contact: previousOrder.contact,
      customerName: previousOrder.customer_name,
      country: previousOrder.country,
    }] : []),
    { ...customerTarget, customerId: customerTarget.customerId ?? previousOrder?.customer_id },
  ]);
  invalidateDataTags("orders", "customers");
  revalidatePath("/orders");
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  const warning = needsShippingInfoReminder(shipping.shipping_status, shipping.tracking_no, shipping.shipping_date) ? "&shippingWarning=1" : "";
  redirect(`/orders/${id}/edit?saved=1${warning}`);
}

export async function markOrderCancelled(id: string) {
  await requireUser();
  const supabase = getSupabaseAdminClient();
  const { data: cancelledOrder, error } = await supabase
    .from("orders")
    .update({
      is_refund_or_cancelled: true,
      order_status: "已取消/退款",
    })
    .eq("id", id)
    .select("customer_id,contact,customer_name,country")
    .maybeSingle();

  if (error) redirectWithEditOrderError(id, `标记取消/退款失败：${error.message}`);

  await refreshCustomersFromOrders(
    cancelledOrder
      ? [{
          customerId: cancelledOrder.customer_id,
          contact: cancelledOrder.contact,
          customerName: cancelledOrder.customer_name,
          country: cancelledOrder.country,
        }]
      : [],
  );
  invalidateDataTags("orders", "customers");
  revalidatePath("/orders");
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  redirect(`/orders/${id}/edit?saved=1&cancelled=1`);
}

export async function markOrderShipped(id: string, formData: FormData) {
  await requireUser();
  const supabase = getSupabaseAdminClient();
  const current = await supabase.from("orders").select("*").eq("id", id).maybeSingle();
  if (current.error || !current.data || current.data.is_refund_or_cancelled) {
    redirectWithEditOrderError(id, "订单不可发货，请核对订单状态");
  }
  if (computeOrderBalance(current.data).balanceRmb > 0) {
    redirectWithEditOrderError(id, "尾款结清后才可发货");
  }
  const { data, error } = await supabase
    .from("orders")
    .update({
      shipping_status: "已发货",
      shipping_method: normalizeShippingMethod(textValue(formData, "shipping_method")),
      shipping_company: textValue(formData, "shipping_company"),
      tracking_no: textValue(formData, "tracking_no"),
      shipping_date: textValue(formData, "shipping_date"),
      shipping_remark: textValue(formData, "shipping_remark"),
    })
    .eq("id", id)
    .eq("is_refund_or_cancelled", false)
    .eq("updated_at", current.data.updated_at)
    .select("id,shipping_status")
    .maybeSingle();

  if (error) redirectWithEditOrderError(id, `标记已发货失败：${error.message}`);
  if (!data) redirectWithEditOrderError(id, "订单不可发货，请核对收款及订单状态");

  invalidateDataTags("orders");
  revalidatePath("/orders");
  revalidatePath("/dashboard");
  revalidatePath("/data-check");
  redirect(orderReturnTo(formData, "/orders?pendingShipping=1"));
}

export async function recordOrderPayment(id: string, formData: FormData) {
  const user = await requireUser();
  const type = normalizeOption(textValue(formData, "payment_type"), PAYMENT_TYPES) ?? "尾款";
  const currency = normalizeOption(textValue(formData, "payment_currency"), PAYMENT_CURRENCIES) ?? "RMB";
  const amount = Number(textValue(formData, "amount_rmb") ?? 0);
  const waived = Number(textValue(formData, "waived_rmb") ?? 0);
  const foreign = textValue(formData, "foreign_amount");
  const paymentId = textValue(formData, "payment_id");
  if (![amount, waived].every(value => Number.isFinite(value) && value >= 0) || amount + waived <= 0) {
    redirectWithEditOrderError(id, "请填写实际到账金额或减免金额");
  }
  if (foreign !== null && (!Number.isFinite(Number(foreign)) || Number(foreign) < 0)) {
    redirectWithEditOrderError(id, "外币实收金额无效");
  }
  const { error } = await getSupabaseAdminClient().rpc("record_order_payment", {
    p_order_id: id,
    p_payment_id: paymentId && isItemId(paymentId) ? paymentId : crypto.randomUUID(),
    p_payment_date: textValue(formData, "payment_date") ?? hongKongToday(),
    p_type: type,
    p_currency: currency,
    p_foreign: currency === "RMB" || foreign === null ? null : Number(foreign),
    p_amount: amount,
    p_method: currency === "RMB" ? normalizeOption(textValue(formData, "rmb_payment_method"), RMB_PAYMENT_METHODS) : null,
    p_remark: textValue(formData, "remark"),
    p_waived: waived,
    p_waiver_reason: textValue(formData, "waiver_reason"),
    p_actor: user.id,
  });
  if (error) redirectWithEditOrderError(id, "登记收款失败：" + paymentRpcMessage(error));
  refreshPaymentPages(id);
  redirect(orderReturnTo(formData, "/orders/" + id + "/edit?saved=1"));
}

export async function deleteOrderPayment(orderId: string, paymentId: string) {
  await requireUser();
  const { error } = await getSupabaseAdminClient().rpc("delete_order_payment", {
    p_order_id: orderId,
    p_payment_id: paymentId,
  });
  if (error) redirectWithEditOrderError(orderId, "删除收款记录失败：" + paymentRpcMessage(error));
  refreshPaymentPages(orderId);
  redirect("/orders/" + orderId + "/edit?saved=1");
}

function paymentRpcMessage(error: { code: string; message: string }) {
  return error.code === "PGRST202" || error.code === "42883"
    ? "数据库尚未执行收款和发货校验迁移"
    : error.message;
}

function refreshPaymentPages(orderId: string) {
  invalidateDataTags("orders");
  revalidatePath("/orders");
  revalidatePath("/dashboard");
  revalidatePath("/data-check");
  revalidatePath("/orders/" + orderId + "/edit");
}

function orderReturnTo(formData: FormData, fallback: string) {
  const target = textValue(formData, "return_to");
  return target && /^\/(?:dashboard|orders)(?:[/?]|$)/.test(target) && !target.includes("\\")
    ? target
    : fallback;
}

export type OrderCustomerSuggestion = {
  id: string;
  name: string;
  contact: string | null;
  country: string | null;
  last_order_date: string | null;
  total_orders: number;
  total_sales_rmb: number;
};

export async function searchOrderCustomers(query: string): Promise<OrderCustomerSuggestion[]> {
  await requireUser();
  const search = query.trim();
  if (search.length < 2) return [];

  const supabase = getSupabaseAdminClient();
  const escaped = search.replace(/[%_]/g, (match) => `\\${match}`);
  const { data, error } = await supabase
    .from("customers")
    .select("id,name,contact,country,last_order_date,total_orders,total_sales_rmb")
    .or(`name.ilike.%${escaped}%,contact.ilike.%${escaped}%`)
    .order("total_sales_rmb", { ascending: false })
    .limit(8);

  if (error) return [];
  return (data ?? []) as OrderCustomerSuggestion[];
}
