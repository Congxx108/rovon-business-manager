export const PIPELINE_STAGES = [
  "新线索",
  "已发画册",
  "报价/已发PI",
  "寄样/确认细节",
  "待付定金",
  "已成交",
  "暂缓/丢单",
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];

/** Prospect-editable stages (excludes '已成交', which is derived automatically from orders). */
export const PROSPECT_PIPELINE_STAGES = [
  "新线索",
  "已发画册",
  "报价/已发PI",
  "寄样/确认细节",
  "待付定金",
  "暂缓/丢单",
] as const;

/** Active board columns in funnel order (ordered customers are summarized cleanly in a header pill). */
export const PIPELINE_BOARD_COLUMNS: ReadonlyArray<{
  stage: Exclude<PipelineStage, "已成交">;
  shortLabel: string;
  hint: string;
  tone: "neutral" | "info" | "warning" | "danger";
}> = [
  { stage: "新线索", shortLabel: "新线索", hint: "刚建档，待发画册/摸需求", tone: "neutral" },
  { stage: "已发画册", shortLabel: "已发画册", hint: "已看款/询盘，待报价", tone: "info" },
  { stage: "报价/已发PI", shortLabel: "报价 / PI", hint: "已报价格或发 PI 待确认", tone: "info" },
  { stage: "寄样/确认细节", shortLabel: "寄样 / 细节", hint: "核对打样、包装、货代", tone: "warning" },
  { stage: "待付定金", shortLabel: "待付定金", hint: "临门一脚，盯紧收款", tone: "warning" },
  { stage: "暂缓/丢单", shortLabel: "暂缓 / 丢单", hint: "暂时搁置，留档复盘", tone: "danger" },
];

export const LOST_REASONS = [
  "价格偏高",
  "MOQ不匹配",
  "交期不合适",
  "已找其他供应商",
  "暂缓采购",
  "长期失联",
  "非目标客户",
  "其他",
] as const;

export const LEAD_SOURCE_OPTIONS = [
  "Facebook",
  "TikTok",
  "WhatsApp自然咨询",
  "官网/展厅询盘",
  "老客转介绍",
  "线下/展会",
  "国内货代介绍",
  "其他",
] as const;

export const WA_CHANNEL_OPTIONS = [
  "WA1",
  "WA2",
  "WA3",
  "WA4",
  "微信",
  "邮箱",
  "其他",
] as const;

export const SUGGESTED_CUSTOMER_TAGS = [
  "大批发商",
  "连锁门店",
  "OEM定制",
  "看重现货",
  "价格敏感",
  "高复购",
  "货代集拼",
  "拉杆箱",
  "旅行包",
  "女包",
  "双肩包",
  "清仓尾货",
] as const;

export function pipelineStageRank(stage?: string | null): number {
  switch (String(stage ?? "").trim()) {
    case "新线索":
      return 10;
    case "已发画册":
      return 20;
    case "报价/已发PI":
      return 30;
    case "寄样/确认细节":
      return 40;
    case "待付定金":
      return 50;
    case "已成交":
      return 60;
    default:
      return 0;
  }
}

export function normalizePipelineStage(raw?: string | null): PipelineStage | null {
  const trimmed = String(raw ?? "").trim();
  return (PIPELINE_STAGES as readonly string[]).includes(trimmed) ? (trimmed as PipelineStage) : null;
}

export function resolveEffectivePipelineStage(input: {
  total_orders?: number | null;
  pipeline_stage?: string | null;
}): PipelineStage {
  if (Number(input.total_orders ?? 0) > 0) return "已成交";
  const parsed = normalizePipelineStage(input.pipeline_stage);
  if (!parsed || parsed === "已成交") return "新线索";
  return parsed;
}

export function pipelineStageTone(stage: string): "neutral" | "info" | "warning" | "success" | "danger" {
  switch (stage) {
    case "已成交":
      return "success";
    case "待付定金":
    case "寄样/确认细节":
      return "warning";
    case "报价/已发PI":
    case "已发画册":
      return "info";
    case "暂缓/丢单":
      return "danger";
    default:
      return "neutral";
  }
}

export function normalizeCustomerTags(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[,，、;\n]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const clean = String(item ?? "").trim().slice(0, 24);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 12) break;
  }
  return out;
}

export function normalizeLeadSource(raw?: string | null): string | null {
  const clean = String(raw ?? "").trim().slice(0, 40);
  return clean || null;
}

export function normalizeWaChannel(raw?: string | null): string | null {
  const clean = String(raw ?? "").trim().slice(0, 24);
  return clean || null;
}

export type BuyerIntentSignal = {
  customerId: string;
  customerName: string;
  contact: string | null;
  country: string | null;
  waChannel: string | null;
  pipelineStage: string;
  totalOrders: number;
  totalSalesRmb: number;
  viewCount: number;
  clickCount: number;
  waClickCount: number;
  inquiryCount: number;
  latestShareCode: string | null;
  latestShareTitle: string | null;
  latestInquiryCode: string | null;
  lastActivityAt: string;
  hoursAgo: number;
  topSkus: string[];
  heatScore: number;
};

export function formatIntentHeadline(signal: BuyerIntentSignal): string {
  const parts: string[] = [];
  if (signal.inquiryCount > 0) {
    parts.push(signal.latestInquiryCode ? `提交 #${signal.latestInquiryCode}` : `提交 ${signal.inquiryCount} 份选品单`);
  }
  if (signal.waClickCount > 0) {
    parts.push(`点 WA 询价 ${signal.waClickCount} 次`);
  }
  if (signal.clickCount > 0) {
    parts.push(`点看 ${signal.clickCount} 款`);
  }
  if (signal.viewCount > 0 && parts.length < 2) {
    parts.push(`浏览画册 ${signal.viewCount} 次`);
  }
  return parts.join(" · ") || "近期浏览画册";
}

export function formatRelativeHours(hoursAgo: number): string {
  if (!Number.isFinite(hoursAgo) || hoursAgo < 1) return "刚刚";
  if (hoursAgo < 24) return `${Math.floor(hoursAgo)} 小时前`;
  const days = Math.floor(hoursAgo / 24);
  return `${days} 天前`;
}

export function summarizeCustomerFinancialRisk(customer: {
  unpaid_balance_rmb?: number | null;
  shipped_unpaid_rmb?: number | null;
  shipped_unpaid_count?: number | null;
  pending_ship_count?: number | null;
}): {
  unpaidBalanceRmb: number;
  shippedUnpaidRmb: number;
  shippedUnpaidCount: number;
  pendingShipCount: number;
  hasRisk: boolean;
  isUrgentShippedUnpaid: boolean;
} {
  const unpaidBalanceRmb = Math.max(0, Number(customer.unpaid_balance_rmb ?? 0));
  const shippedUnpaidRmb = Math.max(0, Number(customer.shipped_unpaid_rmb ?? 0));
  const shippedUnpaidCount = Math.max(0, Number(customer.shipped_unpaid_count ?? 0));
  const pendingShipCount = Math.max(0, Number(customer.pending_ship_count ?? 0));
  return {
    unpaidBalanceRmb,
    shippedUnpaidRmb,
    shippedUnpaidCount,
    pendingShipCount,
    hasRisk: unpaidBalanceRmb > 0 || pendingShipCount > 0,
    isUrgentShippedUnpaid: shippedUnpaidCount > 0 || shippedUnpaidRmb > 0,
  };
}
