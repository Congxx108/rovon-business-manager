import { entries, type Sample } from "./samples";
import type { CustomerFollowup, CustomerSample, Order, OrderPayment } from "./types";
import type { TradeDocument } from "./trade-documents/model";
import { DOCUMENT_TYPES } from "./trade-documents/model";
import { formatRmb } from "./format";

export type TimelineEventCategory = "followup" | "catalog" | "trade" | "sample";

export type TimelineEventBadge = {
  label: string;
  tone?: "neutral" | "info" | "warning" | "success" | "danger";
};

export type CustomerTimelineEvent = {
  id: string;
  category: TimelineEventCategory;
  /** YYYY-MM-DD used for primary date grouping & display */
  date: string;
  /** ISO-like sortable timestamp (falls back to `${date}T00:00:00Z`) */
  sortKey: string;
  title: string;
  subtitle?: string;
  body?: string;
  badges: TimelineEventBadge[];
  href?: string;
  hrefLabel?: string;
  /** Present only for deletable customer_followups entries */
  followupId?: string;
  nextFollowDate?: string | null;
};

export type TimelineShareInput = {
  id: string;
  shortCode: string;
  title: string;
  viewCount: number;
  lastViewedAt: string | null;
  createdAt: string;
  topClickedSkus: Array<{ sku: string; count: number }>;
};

export type TimelineInquiryInput = {
  id: string;
  shortCode: string;
  orderMode: "ready_stock" | "oem";
  currencyPrimary: string;
  totalStyles: number;
  totalPcs: number;
  estPrimaryTotal: number | null;
  status: "new" | "quoted" | "ordered" | "archived";
  linkedPiId: string | null;
  linkedOrderId: string | null;
  items: Array<{ orderCode: string; qty: number }>;
  createdAt: string;
};

export const SAMPLE_TYPES = ["现货样", "OEM打样", "色卡/配件"] as const;
export const SAMPLE_FEE_STATUSES = ["免费样", "待收样费", "已收样费", "已抵扣货款", "已退样费"] as const;
export const SAMPLE_STATUSES = ["准备中", "已寄出", "客户已收", "确认满意", "需修改", "已取消"] as const;

export function sampleStatusTone(status: string): "neutral" | "info" | "warning" | "success" | "danger" {
  switch (status) {
    case "确认满意":
      return "success";
    case "已寄出":
    case "客户已收":
      return "info";
    case "准备中":
    case "需修改":
      return "warning";
    case "已取消":
      return "danger";
    default:
      return "neutral";
  }
}

function isoDatePart(value?: string | null): string {
  if (!value) return "";
  const trimmed = String(value).trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
}

function toSortKey(date: string, timestamp?: string | null, tieRank = "5"): string {
  const cleanDate = isoDatePart(date) || isoDatePart(timestamp) || "1970-01-01";
  if (timestamp && /^\d{4}-\d{2}-\d{2}T/.test(timestamp)) {
    // Keep date alignment if date is strictly different (e.g., backdated manual followup)
    if (timestamp.startsWith(cleanDate)) return `${timestamp}|${tieRank}`;
  }
  return `${cleanDate}T12:00:00.${tieRank}00Z|${tieRank}`;
}

export function buildCustomerActivityTimeline(input: {
  followups: CustomerFollowup[];
  shares: TimelineShareInput[];
  inquiries: TimelineInquiryInput[];
  documents: TradeDocument[];
  orders: Order[];
  payments: OrderPayment[];
  samples: (CustomerSample & Partial<Pick<Sample,"credits"|"revisions">>)[];
}): CustomerTimelineEvent[] {
  const events: CustomerTimelineEvent[] = [];
  const orderNoById = new Map(input.orders.map((o) => [o.id, o.order_no]));

  // 1. Followups
  for (const item of input.followups) {
    const badges: TimelineEventBadge[] = [
      { label: item.channel, tone: "info" },
      { label: item.action_type, tone: "neutral" },
    ];
    if (item.result) {
      badges.push({
        label: item.result,
        tone: item.result === "不再跟进" ? "danger" : "success",
      });
    }
    events.push({
      id: `followup-${item.id}`,
      category: "followup",
      date: isoDatePart(item.follow_date),
      sortKey: toSortKey(item.follow_date, item.created_at, "7"),
      title: `人工跟进 · ${item.action_type}`,
      body: item.summary,
      badges,
      followupId: item.id,
      nextFollowDate: item.next_follow_date,
    });
  }

  // 2. Catalog shares (creation + recent view highlight)
  for (const share of input.shares) {
    const createdDate = isoDatePart(share.createdAt);
    const viewedDate = isoDatePart(share.lastViewedAt);
    const skuText =
      share.topClickedSkus.length > 0
        ? `常看款：${share.topClickedSkus
            .slice(0, 4)
            .map((x) => `${x.sku}(${x.count})`)
            .join("、")}`
        : undefined;

    if (viewedDate && share.viewCount > 0) {
      events.push({
        id: `share-view-${share.id}`,
        category: "catalog",
        date: viewedDate,
        sortKey: toSortKey(viewedDate, share.lastViewedAt, "6"),
        title: `客户浏览画册「${share.title}」`,
        subtitle: `链接 #${share.shortCode} · 累计打开 ${share.viewCount} 次`,
        body: skuText,
        badges: [
          { label: "展厅互动", tone: "info" },
          { label: `打开 ${share.viewCount} 次`, tone: "success" },
        ],
      });
    }
    if (createdDate) {
      events.push({
        id: `share-create-${share.id}`,
        category: "catalog",
        date: createdDate,
        sortKey: toSortKey(createdDate, share.createdAt, "3"),
        title: `创建专属画册「${share.title}」`,
        subtitle: `链接 #${share.shortCode}`,
        badges: [{ label: "专属画册", tone: "neutral" }],
      });
    }
  }

  // 3. Showroom #INQ inquiries
  for (const inq of input.inquiries) {
    const createdDate = isoDatePart(inq.createdAt);
    const skuList = inq.items
      .slice(0, 6)
      .map((it) => `#${it.orderCode}×${it.qty}`)
      .join("、");
    const estText =
      inq.estPrimaryTotal !== null
        ? `${inq.currencyPrimary} ${inq.estPrimaryTotal.toLocaleString("en-US")}`
        : "";
    events.push({
      id: `inq-${inq.id}`,
      category: "catalog",
      date: createdDate,
      sortKey: toSortKey(createdDate, inq.createdAt, "8"),
      title: `提交展厅选品询盘 #${inq.shortCode}`,
      subtitle: `${inq.totalStyles} 款 · ${inq.totalPcs} 件${estText ? ` · 约 ${estText}` : ""}`,
      body: skuList || undefined,
      badges: [
        { label: "选品询盘", tone: "info" },
        { label: inq.orderMode === "oem" ? "OEM定制" : "现货批发", tone: "neutral" },
        {
          label:
            inq.status === "ordered"
              ? "已转订单"
              : inq.status === "quoted"
                ? "已报价"
                : inq.status === "archived"
                  ? "已归档"
                  : "待处理",
          tone: inq.status === "ordered" ? "success" : inq.status === "new" ? "warning" : "neutral",
        },
      ],
      href: inq.linkedPiId
        ? `/trade-documents/${inq.linkedPiId}`
        : `/trade-documents/new?type=pi&fromInquiry=${encodeURIComponent(inq.id)}`,
      hrefLabel: inq.linkedPiId ? "查看 PI" : "转 PI",
    });
  }

  // 4. Trade documents (PI / CI / PL)
  for (const doc of input.documents) {
    const docLabel = DOCUMENT_TYPES[doc.document_type] ?? doc.document_type.toUpperCase();
    const itemCount = Array.isArray(doc.data?.items) ? doc.data.items.length : 0;
    const currency = doc.data?.currency || "";
    events.push({
      id: `doc-${doc.id}`,
      category: "trade",
      date: isoDatePart(doc.document_date),
      sortKey: toSortKey(doc.document_date, doc.created_at, "4"),
      title: `${docLabel} ${doc.document_no}`,
      subtitle: [currency, itemCount > 0 ? `${itemCount} 行明细` : ""].filter(Boolean).join(" · ") || undefined,
      badges: [
        { label: docLabel, tone: "info" },
        {
          label:
            doc.status === "issued"
              ? `已出具 v${doc.current_version}`
              : doc.status === "void"
                ? "已作废"
                : "草稿",
          tone: doc.status === "issued" ? "success" : doc.status === "void" ? "danger" : "neutral",
        },
      ],
      href: `/trade-documents/${doc.id}`,
      hrefLabel: "查看单据",
    });

    // Include WhatsApp / Email / WeChat send logs for this document
    for (const log of Array.isArray(doc.data?.send_logs) ? doc.data.send_logs : []) {
      const sentDate = isoDatePart(log.sent_at);
      if (!sentDate) continue;
      const channelLabel =
        log.channel === "whatsapp"
          ? "WhatsApp"
          : log.channel === "email"
            ? "邮件"
            : log.channel === "wechat"
              ? "微信"
              : "外发";
      events.push({
        id: `doc-send-${doc.id}-${log.id}`,
        category: "trade",
        date: sentDate,
        sortKey: toSortKey(sentDate, log.sent_at, "6"),
        title: `外发${docLabel} ${doc.document_no}${log.version ? ` (v${log.version})` : ""}`,
        subtitle: [channelLabel, log.recipient].filter(Boolean).join(" · ") || undefined,
        body: log.note || undefined,
        badges: [
          { label: channelLabel, tone: "info" },
          { label: "已外发", tone: "success" },
        ],
        href: `/trade-documents/${doc.id}`,
        hrefLabel: "查看单据",
      });
    }
  }

  // 5. Orders & Shipments
  for (const order of input.orders) {
    const orderDate = isoDatePart(order.order_date);
    events.push({
      id: `order-${order.id}`,
      category: "trade",
      date: orderDate,
      sortKey: toSortKey(orderDate, order.created_at, "5"),
      title: `订单 ${order.order_no}${order.is_refund_or_cancelled ? "（取消/退款）" : ""}`,
      subtitle: `${formatRmb(Number(order.sales_amount_rmb ?? 0))} · ${order.quantity} 件${order.product_line ? ` · ${order.product_line}` : ""}`,
      body: order.remark || undefined,
      badges: [
        { label: "订单", tone: order.is_refund_or_cancelled ? "danger" : "success" },
        { label: order.payment_status, tone: order.payment_status === "定金" ? "warning" : "neutral" },
        { label: order.shipping_status, tone: order.shipping_status === "已发货" ? "info" : "neutral" },
      ],
      href: `/orders/${order.id}/edit`,
      hrefLabel: "编辑订单",
    });

    if (!order.is_refund_or_cancelled && order.shipping_date && (order.shipping_status === "已发货" || order.shipping_status === "部分发货")) {
      const shipDate = isoDatePart(order.shipping_date);
      const logistics = [order.shipping_method, order.shipping_company, order.tracking_no].filter(Boolean).join(" · ");
      events.push({
        id: `ship-${order.id}`,
        category: "trade",
        date: shipDate,
        sortKey: toSortKey(shipDate, null, "6"),
        title: `订单发货 · ${order.order_no}`,
        subtitle: logistics || "已安排发运",
        badges: [{ label: order.shipping_status, tone: "info" }],
        href: `/orders/${order.id}/edit`,
        hrefLabel: "查看物流",
      });
    }
  }

  // 6. Order payments
  for (const pay of input.payments) {
    const payDate = isoDatePart(pay.payment_date);
    const orderNo = orderNoById.get(pay.order_id);
    const foreignText =
      pay.foreign_amount && pay.payment_currency && pay.payment_currency !== "RMB"
        ? `（${pay.payment_currency} ${Number(pay.foreign_amount).toLocaleString("en-US")}）`
        : "";
    events.push({
      id: `pay-${pay.id}`,
      category: "trade",
      date: payDate,
      sortKey: toSortKey(payDate, pay.created_at, "6"),
      title: `收款入账 ${formatRmb(Number(pay.amount_rmb ?? 0))}${foreignText}`,
      subtitle: [orderNo ? `订单 ${orderNo}` : "", pay.payment_type, pay.rmb_payment_method].filter(Boolean).join(" · ") || undefined,
      body: pay.remark || undefined,
      badges: [{ label: "收款", tone: "success" }],
      href: `/orders/${pay.order_id}/edit`,
      hrefLabel: "订单",
    });
  }

  // 7. Samples / OEM prototyping (avoid duplicating revision & summary events)
  for (const sp of input.samples) {
    const revs = Array.isArray(sp.revisions) ? sp.revisions : [];
    const feeText = Number(sp.sample_fee_rmb) > 0 ? `样费 ${formatRmb(Number(sp.sample_fee_rmb))}（${sp.fee_status}）` : sp.fee_status;
    if (revs.length > 0) {
      for (const r of revs) {
        const date = isoDatePart(r.shipped_date || r.completed_date || sp.created_at);
        const logistics = [r.courier, r.tracking_no].filter(Boolean).join(" · ");
        events.push({
          id: "rev-" + r.id,
          category: "sample",
          date,
          sortKey: toSortKey(date, sp.created_at, "7"),
          title: `${sp.sample_type} · ${sp.sku_summary} · V${r.revision_no}`,
          subtitle: `${sp.quantity} 件 · ${feeText}${logistics ? ` · ${logistics}` : ""}`,
          body: [r.changes_summary, r.customer_feedback, r.confirmed_evidence].filter(Boolean).join(" · ") || sp.notes || undefined,
          badges: [
            { label: "样品打样", tone: "warning" },
            { label: r.status, tone: sampleStatusTone(r.status) },
          ],
        });
      }
    } else {
      const eventDate = isoDatePart(sp.shipped_date) || isoDatePart(sp.created_at);
      const logistics = [sp.courier, sp.tracking_no].filter(Boolean).join(" · ");
      events.push({
        id: `sample-${sp.id}`,
        category: "sample",
        date: eventDate,
        sortKey: toSortKey(eventDate, sp.created_at, "7"),
        title: `${sp.sample_type} · ${sp.sku_summary}`,
        subtitle: `${sp.quantity} 件 · ${feeText}${logistics ? ` · ${logistics}` : ""}`,
        body: sp.notes || undefined,
        badges: [
          { label: "样品打样", tone: "warning" },
          { label: sp.status, tone: sampleStatusTone(sp.status) },
        ],
      });
    }
    for (const e of sp.credits ?? []) {
      const date = isoDatePart(e.created_at);
      events.push({
        id: "fee-" + e.id,
        category: "sample",
        date,
        sortKey: toSortKey(date, e.created_at, "7"),
        title: `${sp.sku_summary} · ${entries[e.entry_type]} ${formatRmb(e.amount_rmb)}`,
        body: e.order_no || e.remark || undefined,
        badges: [{ label: "样费流水", tone: "info" }],
      });
    }
  }

  return events.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
}

export function countTimelineByCategory(events: CustomerTimelineEvent[]): Record<"all" | TimelineEventCategory, number> {
  const counts: Record<"all" | TimelineEventCategory, number> = {
    all: events.length,
    followup: 0,
    catalog: 0,
    trade: 0,
    sample: 0,
  };
  for (const ev of events) {
    counts[ev.category] += 1;
  }
  return counts;
}
