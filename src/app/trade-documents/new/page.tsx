import { catalogEnabled } from "@/lib/catalog/dataSource";
import { catalogTradeFields } from "@/lib/catalog/sales-selection";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { TradeDocumentEditor } from "@/components/trade-document-editor";
import { requireUser } from "@/lib/auth";
import { getCustomerById, getOrders, getOrderById, getOrderItemsByOrderId } from "@/lib/data";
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
  searchParams: Promise<{ type?: string; order?: string; copy?: string; product?: string; suffix?: string; customer?: string; calc?: string }>;
}) {
  await requireUser();
  const p = await searchParams,
    type = isDocumentType(p.type) ? p.type : "pi";
  const [settings, orderResult] = await Promise.all([
    readSettings(),
    getOrders({}, 200),
  ]);
  let data = newTradeData(settings.data),
    orderId = p.order ?? "",
    customerId: string | null = null,
    sourceId: string | null = null;
  const selected = !p.copy && !orderId && p.product
    ? await (await import("@/lib/catalog/sales-selection-server")).catalogDraftSelection(p.product, p.suffix)
    : null;
  if (p.copy) {
    const source = await readDocument(requireUuid(p.copy));
    data = structuredClone(source.data);
    sourceId = source.id;
    customerId = source.customer_id ?? null;
    orderId = source.order_id ?? (source.document_type === "pi" ? (await readConvertedPiOrder(source.id))?.id : undefined) ?? "";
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
    customerId = order.customer_id ?? null;
    data.buyer.name = order.customer_name;
    data.buyer.phone = order.contact ?? "";
    const items = await getOrderItemsByOrderId(order);
    data.items = items.data.map((x, i) => ({
      ...emptyItem(x.catalog_snapshot && x.id ? x.id : "item-" + (i + 1)),
      ...(x.catalog_snapshot ? {
        ...catalogTradeFields(x.catalog_snapshot), catalog_snapshot: x.catalog_snapshot,
      } : { description: x.product_line ?? "" }),
      quantity: String(x.quantity),
    }));
    if (!data.items.length) data.items = [emptyItem("item-1")];
    data.shipment_label = order.order_no;
    if (!orderResult.data.some((x) => x.id === order.id))
      orderResult.data.unshift(order);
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
      if (customer.default_currency && settings.data.currencies.includes(customer.default_currency.toUpperCase())) {
        const nextCur = customer.default_currency.toUpperCase();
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
    if (result.data) orderResult.data.unshift(result.data);
  }
  return (
    <AppShell>
      <PageHeader
        title={`新建 ${DOCUMENT_TYPES[type]}`}
        description={
          sourceId
            ? "已复制原单资料，保存后生成独立的新编号。请核对本次成交、银行与实际出货资料。"
            : "可独立制作，也可选择关联已有订单。"
        }
      />
      {calcNotice && (
        <p role="status" className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
          {calcNotice}
        </p>
      )}
      {selected?.error && <p role="alert" className="mb-4 text-sm text-amber-800">{selected.error}</p>}
      <TradeDocumentEditor
        key={[type, p.copy, p.order, p.product, p.suffix, p.customer, p.calc].join(":")}
        initialData={data}
        catalogAvailable={catalogEnabled()}
        type={type}
        settings={settings.data}
        orders={orderResult.data}
        sourceId={sourceId}
        initialOrderId={orderId}
        initialCustomerId={customerId}
      />
    </AppShell>
  );
}
