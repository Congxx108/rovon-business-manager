import { catalogEnabled } from "@/lib/catalog/dataSource";
import { getCatalogInquiryById } from "@/lib/catalog/catalogInquiryRepository";
import {
  catalogChoiceKey,
  inquiryMatcher,
  catalogTradeFields,
  normalizeCatalogLine,
  suggestTradeUnitPrice,
} from "@/lib/catalog/sales-selection";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { TradeDocumentEditor } from "@/components/trade-document-editor";
import { requireUser } from "@/lib/auth";
import { getCustomerById, getCustomerOptions, getOrderOptions, getOrderById, getOrderItemsByOrderId } from "@/lib/data";
import { decodePackingHandoff } from "@/lib/packing-estimator";
import {
  DOCUMENT_TYPES,
  emptyItem,
  isDocumentType,
  newTradeData,
} from "@/lib/trade-documents/model";
import {
  readDocument,
  readConvertedPiOrder,
  readSettings,
  requireUuid,
} from "@/lib/trade-documents/server";

export const dynamic = "force-dynamic";

export default async function NewTradeDocumentPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; order?: string; copy?: string; product?: string; suffix?: string; customer?: string; calc?: string; fromInquiry?: string }>;
}) {
  await requireUser();
  const p = await searchParams,
    type = isDocumentType(p.type) ? p.type : "pi";
  const [settings, orderResult, customerResult] = await Promise.all([
    readSettings(),
    getOrderOptions(),
    getCustomerOptions(),
  ]);
  let data = newTradeData(settings.data),
    orderId = p.order ?? "",
    customerId: string | null = null,
    sourceId: string | null = null,
    sourceInquiryId: string | null = null,
    inquiryNotice = "",
    orderPrefillNotice = "";
  const initialFactoryImages: Record<string, string> = {};

  const applyCurrencyAndBank = (rawCurrency: string | null | undefined) => {
    const nextCur = String(rawCurrency || "").trim().toUpperCase();
    if (!nextCur || !settings.data.currencies.includes(nextCur)) return;
    data.currency = nextCur;
    const bank = settings.data.banks.find((b) => b.currency === nextCur);
    if (bank) {
      data.bank_profile_id = bank.id;
      data.bank = {
        bank_name: bank.bank_name,
        account_name: bank.account_name,
        account_no: bank.account_no,
        swift: bank.swift,
        address: bank.address,
        remark: bank.remark,
      };
    }
  };

  const selected = !p.copy && !orderId && !p.fromInquiry && p.product
    ? await (await import("@/lib/catalog/sales-selection-server")).catalogDraftSelection(p.product, p.suffix)
    : null;

  if (p.copy) {
    const source = await readDocument(requireUuid(p.copy));
    data = structuredClone(source.data);
    sourceId = source.id;
    customerId = source.customer_id ?? null;
    orderId =
      (p.order && p.order.trim()) ||
      source.order_id ||
      (source.document_type === "pi" ? (await readConvertedPiOrder(source.id))?.id : undefined) ||
      "";
    if (type === "packing")
      data.invoice_reference =
        source.document_type === "packing"
          ? source.data.invoice_reference
          : source.document_no;
    if (type !== "pi") data.valid_until = "";
  } else if (orderId) {
    const result = await getOrderById(requireUuid(orderId));
    if (!result.data) throw new Error("关联订单不存在");
    const order = result.data;
    if (order.is_refund_or_cancelled) redirect(`/trade-documents?order=${order.id}`);
    customerId = order.customer_id ?? null;

    // 1. Inherit buyer defaults from linked customer profile when available.
    let inheritedCustomerDefaults = false;
    data.buyer.name = order.customer_name;
    data.buyer.phone = order.contact ?? "";
    if (customerId) {
      const custRes = await getCustomerById(customerId);
      const customer = custRes.data;
      if (customer) {
        data.buyer.name = customer.default_buyer_name || customer.name || order.customer_name;
        data.buyer.contact = customer.name || order.customer_name;
        data.buyer.phone = customer.contact ?? order.contact ?? "";
        if (customer.default_buyer_address) {
          data.buyer.address = customer.default_buyer_address;
          inheritedCustomerDefaults = true;
        }
        if (customer.default_incoterm) {
          data.incoterm = customer.default_incoterm;
          inheritedCustomerDefaults = true;
        }
        if (customer.default_payment_terms) {
          data.payment_terms = customer.default_payment_terms;
          inheritedCustomerDefaults = true;
        }
        if (customer.default_currency) {
          applyCurrencyAndBank(customer.default_currency);
          inheritedCustomerDefaults = true;
        }
      }
    }
    if (!inheritedCustomerDefaults && order.payment_currency) {
      const mappedCur = order.payment_currency.toUpperCase() === "RMB" ? "CNY" : order.payment_currency.toUpperCase();
      applyCurrencyAndBank(mappedCur);
    }

    // 2. Load order items + catalog options/rates for smart unit price & image auto-import.
    const items = await getOrderItemsByOrderId(order);
    const catalogProductIds = Array.from(
      new Set(
        items.data
          .map((x) => x.catalog_snapshot?.productId)
          .filter((pid): pid is string => typeof pid === "string" && pid.length > 0),
      ),
    );

    const { catalogSalesOptions, catalogSalesCurrencies } = await import("@/lib/catalog/sales-selection-server");
    const [catalogOpts, currencies] = await Promise.all([
      catalogProductIds.length ? catalogSalesOptions(catalogProductIds).catch(() => []) : Promise.resolve([]),
      catalogSalesCurrencies().catch(() => []),
    ]);

    const optByChoice = new Map(catalogOpts.map((opt) => [catalogChoiceKey(opt), opt]));
    const rateRow = currencies.find((c) => c.code.toUpperCase() === data.currency.toUpperCase() && c.rate > 0);
    const rateToCny = data.currency.toUpperCase() === "CNY" ? 1 : (rateRow?.rate ?? 0);
    let pricedCount = 0;

    data.items = items.data.map((x, i) => {
      const itemId = x.catalog_snapshot && x.id ? x.id : "item-" + (i + 1);
      const qty = Number(x.quantity || 0);
      const lineRmb = Number(x.sales_amount_rmb || 0);
      let estimatedPrice = "";

      if (type !== "packing") {
        if (qty > 0 && lineRmb > 0 && rateToCny > 0) {
          const perUnitCny = lineRmb / qty;
          estimatedPrice = (perUnitCny / rateToCny).toFixed(2);
          pricedCount += 1;
        } else if (x.catalog_snapshot?.referenceCny) {
          estimatedPrice = suggestTradeUnitPrice(x.catalog_snapshot.referenceCny, data.currency, currencies);
          if (estimatedPrice) pricedCount += 1;
        }
      }

      if (x.catalog_snapshot) {
        const matchedOpt = optByChoice.get(catalogChoiceKey(x.catalog_snapshot));
        if (matchedOpt?.imageUrl) {
          initialFactoryImages[itemId] = matchedOpt.imageUrl;
        }
      }

      return {
        ...emptyItem(itemId),
        ...(x.catalog_snapshot
          ? {
              ...catalogTradeFields(x.catalog_snapshot),
              catalog_snapshot: x.catalog_snapshot,
            }
          : { description: x.item_description || x.product_line || "", model: x.manual_code || "" }),
        quantity: String(x.quantity),
        unit_price: estimatedPrice,
      };
    });

    if (!data.items.length) data.items = [emptyItem("item-1")];
    data.shipment_label = order.order_no;
    if (!orderResult.data.some((x) => x.id === order.id))
      orderResult.data.unshift(order);

    const noticeParts = [`已从订单 ${order.order_no} 带入客户与 ${data.items.length} 条商品明细`];
    if (inheritedCustomerDefaults) noticeParts.push("已同步客户默认抬头/地址与交易条款");
    if (type !== "packing" && pricedCount > 0) {
      noticeParts.push(`已按 ${data.currency} 估算 ${pricedCount} 行参考单价，请核对最终成交价`);
    }
    if (Object.keys(initialFactoryImages).length > 0) {
      noticeParts.push(`正在自动带入 ${Object.keys(initialFactoryImages).length} 张产品图`);
    }
    orderPrefillNotice = `${noticeParts.join("；")}。`;
  } else if (p.fromInquiry) {
    const inquiry = await getCatalogInquiryById(p.fromInquiry);
    if (inquiry) {
      sourceInquiryId = inquiry.id;
      if (inquiry.customerId) {
        const custRes = await getCustomerById(inquiry.customerId);
        const customer = custRes.data;
        if (customer) {
          customerId = customer.id;
          data.buyer.name = customer.default_buyer_name || customer.name;
          data.buyer.contact = customer.name;
          data.buyer.phone = customer.contact ?? inquiry.customerContact ?? "";
          if (customer.default_buyer_address) data.buyer.address = customer.default_buyer_address;
          if (customer.default_incoterm) data.incoterm = customer.default_incoterm;
          if (customer.default_payment_terms) data.payment_terms = customer.default_payment_terms;
        }
      } else if (inquiry.customerLabel) {
        data.buyer.name = inquiry.customerLabel;
        data.buyer.phone = inquiry.customerContact || "";
      }

      const inqCur = String(inquiry.currencyPrimary || "").toUpperCase();
      applyCurrencyAndBank(inqCur);

      const { catalogSalesOptions, catalogSalesCurrencies } = await import("@/lib/catalog/sales-selection-server");
      const [options, currencies] = await Promise.all([
        catalogSalesOptions(inquiry.items.map((it: { productId: string }) => it.productId)).catch(() => []),
        catalogSalesCurrencies().catch(() => []),
      ]);
      const match = inquiryMatcher(options);
      const unmatched: string[] = [];

      const colorNotes: string[] = [];
      data.items = (inquiry.items || []).map((it: {
        productId: string;
        suffix?: number;
        orderCode?: string;
        variantLabel?: string;
        title?: string;
        category?: string;
        categoryEn?: string;
        qty?: number;
        colorNames?: string[];
        unitPricePrimary?: number | null;
        referenceCny?: number | null;
      }, i: number) => {
        const matched = match(it);
        if (!matched) unmatched.push(it.orderCode || it.productId);
        const snap = matched ? normalizeCatalogLine(matched) : null;
        const itemId = "item-" + (i + 1);
        if (matched?.imageUrl) {
          initialFactoryImages[itemId] = matched.imageUrl;
        }
        const suggestedPrice =
          inqCur === data.currency && it.unitPricePrimary && it.unitPricePrimary > 0
            ? Number(it.unitPricePrimary).toFixed(2)
            : suggestTradeUnitPrice(snap?.referenceCny ?? it.referenceCny ?? null, data.currency, currencies);
        if (Array.isArray(it.colorNames) && it.colorNames.length > 0) {
          colorNotes.push(`#${it.orderCode || snap?.orderCode || ""}: ${it.colorNames.join(", ")}`);
        }
        return {
          ...emptyItem(itemId),
          ...(snap
            ? { ...catalogTradeFields(snap), catalog_snapshot: snap }
            : {
                description: it.categoryEn || it.category || "Wholesale Bag",
                chinese_name: (it.title || "").slice(0, 100),
                model: [it.orderCode, it.variantLabel && it.variantLabel !== "Standard" ? it.variantLabel : ""].filter(Boolean).join(" · ").slice(0, 100),
              }),
          quantity: String(Math.max(1, Math.round(Number(it.qty || 1)))),
          unit_price: type !== "packing" ? suggestedPrice : "",
        };
      });
      if (!data.items.length) data.items = [emptyItem("item-1")];

      const customParts = [
        inquiry.orderMode === "oem" ? "Order Type: Custom Logo (OEM)" : "Order Type: Ready Stock",
        ...colorNotes,
      ].filter(Boolean);
      if (customParts.length) {
        data.customization_notes = customParts.join("\n").slice(0, 500);
      }
      const remarkParts = [`Showroom Inquiry: #${inquiry.shortCode}`];
      if (inquiry.destination) remarkParts.push(`Destination: ${inquiry.destination}`);
      data.remark = remarkParts.join(" · ");
      inquiryNotice = `已从展厅询盘 #${inquiry.shortCode} 自动带入 ${inquiry.totalStyles} 款（共 ${inquiry.totalPcs} 件）及参考报价，保存后关联 PI，草稿不会出具或发送给客户。`;
      if (unmatched.length) inquiryNotice += " 未能匹配以下规格，请手动核对后保存：" + unmatched.join("、");
    } else {
      inquiryNotice = "未找到对应的展厅询盘记录，已打开空白单据表单。";
    }
  } else if (p.customer) {
    const custRes = await getCustomerById(requireUuid(p.customer));
    const customer = custRes.data;
    if (customer) {
      customerId = customer.id;
      data.buyer.name = customer.default_buyer_name || customer.name;
      data.buyer.contact = customer.name;
      data.buyer.phone = customer.contact ?? "";
      if (customer.default_buyer_address) data.buyer.address = customer.default_buyer_address;
      if (customer.default_incoterm) data.incoterm = customer.default_incoterm;
      if (customer.default_payment_terms) data.payment_terms = customer.default_payment_terms;
      if (customer.default_currency) {
        applyCurrencyAndBank(customer.default_currency);
      }
    }
  }

  let calcNotice = "";
  if (type === "packing" && !p.copy && p.calc) {
    const handoffGroups = decodePackingHandoff(p.calc);
    if (handoffGroups.length > 0) {
      data.packing_groups = handoffGroups;
      if (data.items.length === 1 && !data.items[0].packing_group) {
        data.items[0].packing_group = handoffGroups[0].id;
      }
      const totalCartons = handoffGroups.reduce((s, g) => s + Number(g.cartons || 0), 0);
      calcNotice = `已从装柜估算器自动带入 ${handoffGroups.length} 组箱规（共 ${totalCartons} 箱），请补充商品明细并核对各行所属装箱组。`;
    } else {
      calcNotice = "箱规数据未通过校验，请返回估算器核对后重新带入。";
    }
  }

  if (selected?.line) data.items = [{ ...emptyItem("item-1"), ...catalogTradeFields(selected.line), catalog_snapshot: selected.line }];
  if (orderId && !orderResult.data.some((x) => x.id === orderId)) {
    const result = await getOrderById(orderId);
    if (result.data?.is_refund_or_cancelled) redirect(`/trade-documents?order=${result.data.id}`);
    if (result.data) orderResult.data.unshift(result.data);
  }

  return (
    <>
      <PageHeader
        title={`新建 ${DOCUMENT_TYPES[type]}`}
        description={
          sourceId
            ? "已继承原单资料，保存后生成独立的新编号。请核对本次成交、银行与实际出货资料。"
            : "可独立制作，也可关联已有订单。保存、出具或作废均不改变经营统计。"
        }
      />
      {calcNotice && (
        <p role="status" className="mb-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
          {calcNotice}
        </p>
      )}
      {orderPrefillNotice && (
        <p role="status" className="mb-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
          {orderPrefillNotice}
        </p>
      )}
      {inquiryNotice && (
        <p role="status" className="mb-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
          {inquiryNotice}
        </p>
      )}
      {selected?.error && <p role="alert" className="mb-3 text-sm text-amber-800">{selected.error}</p>}
      <TradeDocumentEditor
        key={[type, p.copy, p.order, p.product, p.suffix, p.customer, p.calc, p.fromInquiry].join(":")}
        initialData={data}
        catalogAvailable={catalogEnabled()}
        type={type}
        settings={settings.data}
        orders={orderResult.data}
        customers={customerResult.data}
        sourceId={sourceId}
        sourceInquiryId={sourceInquiryId}
        initialOrderId={orderId}
        initialCustomerId={customerId}
        initialFactoryImages={initialFactoryImages}
      />
    </>
  );
}
