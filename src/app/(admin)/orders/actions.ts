"use server";

import type { OrderItem } from "@/lib/types";
import { productionBlocked } from "@/lib/fulfillment";
import { catalogOrigin, checkedAmount, orderCategory } from "@/lib/order-lines";
import { orderEditHref, orderListReturn, orderResultHref } from "@/lib/order-navigation";
import { revalidatePath } from "next/cache";
import { invalidateDataTags } from "@/lib/cache-tags";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { catalogChoiceKey, isItemId, normalizeCatalogChoice, type CatalogLine } from "@/lib/catalog/sales-selection";
import { refreshCustomersFromOrders } from "@/lib/customers";
import { hongKongToday } from "@/lib/followups";
import { computeOrderBalance, PAYMENT_CURRENCIES, PAYMENT_TYPES, RMB_PAYMENT_METHODS } from "@/lib/payment";
import { isPendingShippingStatus, needsShippingInfoReminder, normalizeShippingMethod, normalizeShippingStatus } from "@/lib/shipping";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

type ParsedOrderItem = {
  product_line: string;
  quantity: number;
  sales_amount_rmb: number;
  sort_order: number;
  business_line: "factory" | "clearance" | null;
  manual_code: string | null;
  item_description: string | null;
  unit_price_rmb: number | null;
};

function textValue(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numberValue(formData: FormData, key: string) {
  const value = textValue(formData, key);
  return value ? Number(value) : 0;
}

function redirectWithEditOrderError(id: string, message: string, back?: string | null): never {
  redirect(editResult(id, back, "error=" + encodeURIComponent(message)));
}

function editResult(id: string, back: string | null | undefined, query: string) {
  const href = orderEditHref(id, back);
  return href + (href.includes("?") ? "&" : "?") + query;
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
  const paymentStatus = textValue(formData, "payment_status");
  if (paymentStatus !== "定金" && paymentStatus !== "已付全款") throw new Error("请明确选择付款状态");
  const paymentCurrency = normalizeOption(textValue(formData, "payment_currency"), PAYMENT_CURRENCIES);
  return {
    contract_currency: textValue(formData, "contract_currency"),
    contract_amount: textValue(formData, "contract_amount"),
    opening_foreign: textValue(formData, "opening_foreign"),
    opening_rmb: textValue(formData, "opening_rmb"),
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
  if (textValue(formData, "pending_item_search")) throw new Error("还有未确认的搜索结果，请先加入订单或收起搜索");
  const productLines = formData.getAll("item_product_line");
  const quantities = formData.getAll("item_quantity");
  const salesAmounts = formData.getAll("item_sales_amount_rmb");

  const sources = formData.getAll("item_business_line");
  const codes = formData.getAll("item_manual_code");
  const descriptions = formData.getAll("item_description");
  const units = formData.getAll("item_unit_price_rmb");
  if ([quantities, salesAmounts, sources, codes, descriptions, units, formData.getAll("item_id"), formData.getAll("item_catalog_choice")]
    .some(values => values.length !== productLines.length)) throw new Error("订单明细不完整，请刷新页面后重试");
  return productLines.map((value, index): ParsedOrderItem => {
    const source = sources[index];
    const code = String(codes[index]).trim();
    const description = String(descriptions[index]).trim();
    if (code.length > 100 || description.length > 240) throw new Error("临时款号或产品描述过长");
    if (!String(quantities[index]).trim() || !String(salesAmounts[index]).trim()) throw new Error("请填写数量和成交金额");
    const quantity = Number(quantities[index]);
    const unit = units[index] === "" ? null : Number(units[index]);
    return {
      product_line: String(value).trim(),
      quantity,
      sales_amount_rmb: checkedAmount(quantity, unit, Number(salesAmounts[index])),
      sort_order: index,
      business_line: source === "factory" || source === "clearance" ? source : null,
      manual_code: code || null,
      item_description: description || null,
      unit_price_rmb: unit,
    };
  });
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
  const productLines = new Set(items.map(item => [item.business_line, item.product_line].join(":")));
  return {
    productLine: productLines.size === 1 ? items[0].product_line : "混合",
    quantity: items.reduce((sum, item) => sum + item.quantity, 0),
    salesAmountRmb: items.reduce((sum, item) => sum + Math.round(item.sales_amount_rmb * 100), 0) / 100,
  };
}

async function saveCatalogOrder(
  id: string | null,
  values: Record<string, unknown>,
  items: ParsedOrderItem[],
  formData: FormData,
) {
  const supabase = getSupabaseAdminClient();
  if (!id && values.contract_currency) {
    const code = String(values.contract_currency);
    if (!/^[A-Z]{3}$/.test(code) || ["CNY","RMB"].includes(code) || !(Number(values.contract_amount)>0))
      throw new Error("请填写三位外币代码和合同应收金额，人民币订单请取消外币合同选项");
    const {error} = await supabase.from("orders").select("contract_due",{head:true}).limit(1);
    if (error) throw new Error("无法确认合同结算功能，请检查数据库迁移");
  }
  if ((values.promised_delivery_date || values.customization_notes || values.sample_confirmation || values.source_sample_id ||
    values.owner_email || values.fulfillment_mode==="production" || values.delivery_milestone!=="交国内货代仓") &&
    !await (await import("@/lib/sample-server")).fulfillmentEnabled()) throw new Error("交期与样品功能尚未启用，请先检查数据库迁移");
  const modes = formData.getAll("item_supply");
  const colors = formData.getAll("item_colors");
  const craft = formData.getAll("item_craft");
  const legacySpot = !modes.length && !colors.length && !craft.length && values.fulfillment_mode === "spot";
  if (!legacySpot && [modes, colors, craft].some(fields => fields.length !== items.length)) throw new Error("供货信息不完整，请刷新页面");
  const production = values.fulfillment_mode === "production";
  if (production || [...colors,...craft].some(Boolean)) {
    const check = await supabase.from("production_tasks").select("id",{head:true}).limit(1);
    if (check.error) throw new Error("生产功能未就绪，请检查 Phase 2 迁移");
  }
  if (production && modes.every(m => m === "spot")) throw new Error("请至少选择一款自有生产或外协加工");
  if (!production && modes.some(m => m && m !== "spot")) throw new Error("请在交期与定制中选择生产跟单");
  if (production && ["已发货","部分发货"].includes(String(values.shipping_status))) {
    if (!id) throw new Error("生产订单请先安排生产再发货");
    const {data} = await supabase.from("orders").select("*").eq("id",id).single();
    if (!data || (values.shipping_status !== data.shipping_status &&
        (productionBlocked(data) || data.fulfillment_mode !== "production" || values.shipping_status === "部分发货")))
      throw new Error("生产未完工或分批数量待核对，不能直接发货");
  }
  const ids = formData.getAll("item_id");
  const submitted = formData.getAll("item_catalog_choice");
  const customerId = textValue(formData, "customer_id");
  const sourceId = textValue(formData, "source_pi_id");
  if ((customerId && !isItemId(customerId)) || (sourceId && !isItemId(sourceId))) {
    throw new Error("客户或来源单据标识无效");
  }
  const choices = items.map(item => {
    const choice = submitted[item.sort_order];
    return typeof choice === "string" && choice ? normalizeCatalogChoice(JSON.parse(choice)) : null;
  });
  const previous = new Map<string, CatalogLine>();
  const history = new Map<string, OrderItem>();
  if (id && ids.some(Boolean)) {
    const { data, error } = await supabase.from("order_items").select("*").eq("order_id", id);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      if (row.catalog_snapshot) previous.set(row.id, row.catalog_snapshot);
      history.set(row.id, row);
    }
  }
  const existingIds = items.map(item => {
    const rowId = ids[item.sort_order];
    if (!rowId) return null;
    if (typeof rowId !== "string" || !isItemId(rowId)) throw new Error("产品明细标识不正确，请刷新后重试");
    return rowId;
  });
  const sourceSnapshots = new Map<string, CatalogLine>();
  if (sourceId) {
    const source = await (await import("@/lib/trade-documents/server")).readDocument(sourceId);
    if (source.document_purpose==="sample" || source.data.document_purpose==="sample") throw new Error("样品 PI 不可转正式订单");
    for (const row of source.data.items) {
      if (row.catalog_snapshot) sourceSnapshots.set(catalogChoiceKey(row.catalog_snapshot), row.catalog_snapshot);
    }
  }
  if (!id && !sourceId && values.source_sample_id) {
    const { confirmedSample } = await import("@/lib/sample-server");
    const sample = await confirmedSample(String(values.source_sample_id), customerId ?? undefined);
    if (Number(values.source_sample_revision) !== sample.fields.source_sample_revision) throw new Error("样品已改版，请重新确认");
    const snapshot = sample.sample.catalog_snapshot;
    if (snapshot) sourceSnapshots.set(catalogChoiceKey(snapshot), snapshot);
  }
  const snapshots = choices.some(Boolean)
    ? await (await import("@/lib/catalog/sales-selection-server")).catalogSnapshots(
      choices, existingIds.map((rowId, index) => {
        if (rowId) return previous.get(rowId) ?? null;
        const choice = choices[index];
        return choice ? sourceSnapshots.get(catalogChoiceKey(choice)) ?? null : null;
      }),
    ) : [];
  const options = choices.includes(null)
    ? await (await import("@/lib/catalog/sales-selection-server")).orderProductLineOptions() : null;
  const lines = items.map((item, index) => {
    const rowId = existingIds[index];
    const old = rowId ? history.get(rowId) : undefined;
    const snap = snapshots[index] ?? null;
    const prior = rowId ? previous.get(rowId) : null;
    const retained = prior && snap && catalogChoiceKey(prior) === catalogChoiceKey(snap);
    if (!item.quantity && old?.quantity !== 0) throw new Error("第 " + (index + 1) + " 行数量必须大于 0");
    if (snap) {
      item.product_line = retained && old ? old.product_line : orderCategory(snap);
      item.business_line = retained && old ? old.business_line ?? null : catalogOrigin(snap);
      item.manual_code = null;
      item.item_description = null;
    } else {
      const unchanged = old && !prior && old.product_line === item.product_line &&
        (old.business_line ?? null) === item.business_line;
      if (!unchanged && (!item.business_line || !options?.[item.business_line].includes(item.product_line))) {
        throw new Error("第 " + (index + 1) + " 行请选择当前启用的货源和品类");
      }
    }
    if (legacySpot && old && (old.color_breakdown || old.item_customization || old.supply_mode && old.supply_mode !== "spot"))
      throw new Error("订单包含生产资料，请刷新后编辑");
    return { ...item, id: rowId, catalog_snapshot: snap,
      supply_mode: modes[index] || (production ? "in_house" : "spot"),
      color_breakdown: String(colors[index] ?? "").trim() || null,
      item_customization: String(craft[index] ?? "").trim() || null,
    };
  });
  if (values.shipping_status === "已发货") {
    const actor = await requireUser();
    values.shipment_actor = actor.email || actor.id;
  }
  const argumentsToSave = {
    p_order_id: id,
    p_expected_at: id ? textValue(formData, "order_updated_at") : null,
    p_order: { ...values, product_line: orderItemsSummary(lines).productLine },
    p_items: lines,
  };
  const inquiryId = !id ? textValue(formData, "source_inquiry_id") : null;
  const { data, error } = await supabase.rpc("save_order_workspace", {
    ...argumentsToSave,
    p_set_links: Boolean(sourceId || formData.has("customer_id")),
    p_customer_id: customerId,
    p_source_pi_id: sourceId,
    p_source_pi_revision: sourceId ? Number(textValue(formData, "source_pi_revision")) : null,
    p_inquiry_id: inquiryId,
    p_submission_id: id ? null : textValue(formData, "submission_id"),
  });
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
      (payment.contract_currency ? Number(payment.opening_foreign) < Number(payment.contract_amount) : payment.payment_status === "定金" && payment.deposit_amount_rmb < summary.salesAmountRmb))
  ) {
    onError("尾款结清后才可发货，已取消或退款订单不可发货");
  }

  const isCancelled = formData.get("is_refund_or_cancelled") === "on";
  return {
    items,
    payload: {
      order_no: textValue(formData, "order_no"),
      order_date: orderDate,
      customer_name: customerName ?? contact,
      contact,
      country,
      product_line: summary.productLine,
      quantity: summary.quantity,
      sales_amount_rmb: summary.salesAmountRmb,
      order_status: isCancelled ? "已取消/退款" : "已成交",
      ...payment,
      fulfillment_mode: textValue(formData, "fulfillment_mode") ?? "spot",
      delivery_milestone: textValue(formData, "delivery_milestone") ?? "交国内货代仓",
      promised_delivery_date: textValue(formData, "promised_delivery_date"),
      customization_notes: textValue(formData, "customization_notes"),
      sample_confirmation: textValue(formData, "sample_confirmation"),
      source_sample_id: textValue(formData, "source_sample_id"),
      source_sample_revision: textValue(formData, "source_sample_revision"),
      owner_email: textValue(formData, "owner_email"),
      ...shipping,
      is_refund_or_cancelled: isCancelled,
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
  let parsed: ReturnType<typeof parseOrderSubmission>;
  try {
    parsed = parseOrderSubmission(formData, failOrderValidation, true);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "订单校验失败，请检查表单" };
  }
  const { items, payload } = parsed;

  let insertedOrder: { id: string; order_no: string; alreadyConverted?: boolean };
  try {
    insertedOrder = await saveCatalogOrder(null, payload, items, formData);
  } catch (error) {
    return { error: "订单保存失败：" + (error instanceof Error ? error.message : "未知错误") };
  }

  if (insertedOrder.alreadyConverted) redirect(`/orders/${insertedOrder.id}/edit`);
  invalidateDataTags("orders", "customers");
  revalidatePath("/orders");
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  revalidatePath("/catalog/shares");
  const sourceId = textValue(formData, "source_pi_id");
  if (!sourceId && payload.source_sample_id) redirect(`/orders/${insertedOrder.id}/edit?saved=1`);
  if (sourceId) {
    revalidatePath(`/trade-documents/${sourceId}`);
    redirect(`/orders/${insertedOrder.id}/edit?saved=1`);
  }
  const warning = needsShippingInfoReminder(payload) ? "&shippingWarning=1" : "";
  const savedOrderNo = `&savedOrderNo=${encodeURIComponent(insertedOrder.order_no)}`;
  if (textValue(formData, "after_save") === "orders") {
    redirect(`/orders?saved=1${savedOrderNo}${warning}`);
  }
  redirect(`/orders/new?saved=1${savedOrderNo}${warning}`);
}

export async function updateOrderAction(id: string, _prevState: OrderFormState, formData: FormData): Promise<OrderFormState> {
  await requireUser();
  let parsed: ReturnType<typeof parseOrderSubmission>;
  try {
    parsed = parseOrderSubmission(formData, failOrderValidation);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "订单校验失败，请检查表单" };
  }
  const { items, payload } = parsed;
  try {
    await saveCatalogOrder(id, payload, items, formData);
  } catch (error) {
    return { error: "订单更新失败：" + (error instanceof Error ? error.message : "未知错误") };
  }

  invalidateDataTags("orders", "customers");
  revalidatePath("/orders");
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  const warning = needsShippingInfoReminder(payload) ? "&shippingWarning=1" : "";
  redirect(editResult(id, textValue(formData, "back"), "saved=1" + warning));
}

export async function markOrderCancelled(id: string, back?: string) {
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

  if (error) redirectWithEditOrderError(id, `标记取消/退款失败：${error.message}`, back);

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
  redirect(editResult(id, back, "saved=1&cancelled=1"));
}

export async function markOrderShipped(id: string, formData: FormData) {
  const actor = await requireUser();
  const supabase = getSupabaseAdminClient();
  const back = orderListReturn(textValue(formData, "return_to"));
  const current = await supabase.from("orders").select("*").eq("id", id).maybeSingle();
  if (current.error || !current.data || current.data.is_refund_or_cancelled || !isPendingShippingStatus(current.data.shipping_status)) {
    redirectWithEditOrderError(id, "订单不可发货，请核对订单状态", back);
  }
  if (productionBlocked(current.data)) redirectWithEditOrderError(id, "请先完成生产和验货", back);
  if (computeOrderBalance(current.data).balanceRmb > 0) {
    redirectWithEditOrderError(id, "尾款结清后才可发货", back);
  }
  if (current.data.legacy_partial_needs_reconcile !== undefined) {
    try {
      const { confirmShipment } = await import("@/lib/shipment-server");
      await confirmShipment(id, actor.email || actor.id, formData, textValue(formData,"expected") || current.data.updated_at);
    } catch (e) {
      redirectWithEditOrderError(id, "标记已发货失败：" + (e as Error).message, back);
    }
  } else {
    // Pre-migration databases have no shipment ledger.
    const { data, error } = await supabase
      .from("orders")
      .update({ ...shippingPayload(formData), shipping_status: "已发货" })
      .eq("id", id)
      .eq("is_refund_or_cancelled", false)
      .eq("updated_at", current.data.updated_at)
      .select("id,shipping_status")
      .maybeSingle();
    if (error) redirectWithEditOrderError(id, "标记已发货失败：" + error.message, back);
    if (!data) redirectWithEditOrderError(id, "订单不可发货，请核对收款及订单状态", back);
  }

  invalidateDataTags("orders","customers");
  revalidatePath("/orders");
  revalidatePath("/dashboard");
  revalidatePath("/data-check");
  redirect(orderResultHref(back ?? "/orders?pendingShipping=1", "shipping"));
}

export async function recordOrderPayment(id: string, formData: FormData) {
  const user = await requireUser();
  const target = textValue(formData, "return_to");
  const fromEdit = target?.startsWith("/orders/" + id + "/edit?") ?? false;
  const back = fromEdit && target
    ? orderListReturn(new URLSearchParams(target.slice(target.indexOf("?") + 1)).get("back"))
    : orderListReturn(target);
  const type = normalizeOption(textValue(formData, "payment_type"), PAYMENT_TYPES) ?? "尾款";
  const rawCurrency = textValue(formData, "payment_currency") ?? "RMB";
  const currency = /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : normalizeOption(rawCurrency, PAYMENT_CURRENCIES) ?? "RMB";
  const amount = Number(textValue(formData, "amount_rmb") ?? 0);
  const waived = Number(textValue(formData, "waived_rmb") ?? 0);
  const contractWaived = Number(textValue(formData, "contract_waived") ?? 0);
  const foreign = textValue(formData, "foreign_amount");
  const paymentId = textValue(formData, "payment_id");
  if (![amount, waived, contractWaived].every(value => Number.isFinite(value) && value >= 0) || amount + waived + contractWaived <= 0) {
    redirectWithEditOrderError(id, "请填写实际到账金额、人民币减免或原币减免金额", back);
  }
  if (foreign !== null && (!Number.isFinite(Number(foreign)) || Number(foreign) < 0 || Number(foreign) !== Math.round(Number(foreign)*100)/100)) {
    redirectWithEditOrderError(id, "外币实收金额无效", back);
  }
  const applied = textValue(formData, "contract_applied");
  const isFxAdjustment = contractWaived > 0;
  const rpcName = isFxAdjustment
    ? "record_fx_contract_adjustment"
    : applied
      ? "record_cross_currency_payment"
      : "record_order_payment";
  const rpcPayload = isFxAdjustment
    ? {
        p_order_id: id,
        p_payment_id: paymentId && isItemId(paymentId) ? paymentId : crypto.randomUUID(),
        p_payment_date: textValue(formData, "payment_date") ?? hongKongToday(),
        p_type: type,
        p_currency: currency,
        p_foreign: currency === "RMB" || foreign === null || Number(foreign) <= 0 ? null : Number(foreign),
        p_amount: amount,
        p_method: currency === "RMB" ? normalizeOption(textValue(formData, "rmb_payment_method"), RMB_PAYMENT_METHODS) : null,
        p_remark: textValue(formData, "remark"),
        p_applied: applied ? Number(applied) : amount > 0 && foreign ? Number(foreign) : 0,
        p_contract_waived: contractWaived,
        p_waiver_reason: textValue(formData, "waiver_reason"),
        p_actor: user.id,
      }
    : {
        ...(applied ? { p_applied: Number(applied) } : {}),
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
      };
  const { error } = await getSupabaseAdminClient().rpc(rpcName, rpcPayload);
  if (error) redirectWithEditOrderError(id, "登记收款失败：" + paymentRpcMessage(error), back);
  refreshPaymentPages(id);
  redirect(fromEdit || !back ? editResult(id, back, "saved=1") : orderResultHref(back, "payment"));
}

export async function deleteOrderPayment(orderId: string, paymentId: string, back: string | undefined, formData: FormData) {
  await requireUser();
  const args = { p_order_id: orderId, p_payment_id: paymentId };
  const client = getSupabaseAdminClient();
  const { error } = formData.get("confirm_shipped") === "确认删除"
    ? await client.rpc("remove_payment_confirmed", { ...args, p_confirm: true })
    : await client.rpc("delete_order_payment", args);
  if (error) redirectWithEditOrderError(orderId, "删除收款记录失败：" + paymentRpcMessage(error), back);
  refreshPaymentPages(orderId);
  redirect(editResult(orderId, back, "saved=1"));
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

export type OrderCustomerSuggestion = {
  id: string;
  name: string;
  contact: string | null;
  country: string | null;
  last_order_date: string | null;
  total_orders: number;
  total_sales_rmb: number;
  shipping_warehouse?: string | null;
};

export async function searchOrderCustomers(query: string): Promise<OrderCustomerSuggestion[]> {
  await requireUser();
  const search = query.trim();
  if (search.length < 2) return [];

  const supabase = getSupabaseAdminClient();
  const escaped = search.replace(/[%_\\]/g, (match) => `\\${match}`);

  // Prefer customer_list_page RPC so secondary contacts, buyer title, and warehouse are searchable too.
  const { data: rpcData, error: rpcError } = await supabase.rpc("customer_list_page", {
    p_filters: { pattern: `%${escaped}%` },
    p_sort: "sales_desc",
    p_offset: 0,
    p_limit: 8,
  });

  if (!rpcError && rpcData) {
    const rows = Array.isArray((rpcData as { rows?: unknown[] }).rows)
      ? ((rpcData as { rows: OrderCustomerSuggestion[] }).rows)
      : [];
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      contact: row.contact ?? null,
      country: row.country ?? null,
      last_order_date: row.last_order_date ?? null,
      total_orders: Number(row.total_orders ?? 0),
      total_sales_rmb: Number(row.total_sales_rmb ?? 0),
      shipping_warehouse: row.shipping_warehouse ?? null,
    }));
  }

  const { data, error } = await supabase
    .from("customers")
    .select("id,name,contact,country,last_order_date,total_orders,total_sales_rmb,shipping_warehouse")
    .or(`name.ilike.%${escaped}%,contact.ilike.%${escaped}%,default_buyer_name.ilike.%${escaped}%`)
    .order("total_sales_rmb", { ascending: false })
    .limit(8);

  if (error) return [];
  return (data ?? []) as OrderCustomerSuggestion[];
}
