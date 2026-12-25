export const FOLLOWUP_CHANNELS = ["WhatsApp", "微信", "电话", "邮件", "其他"] as const;
export const FOLLOWUP_ACTION_TYPES = [
  "发产品手册",
  "报价/PI",
  "寄样/确认",
  "催定金/尾款",
  "推新款/返单",
  "常规跟进",
  "其他",
] as const;
export const FOLLOWUP_RESULT_OPTIONS = [
  "已联系-有兴趣",
  "已发手册待看款",
  "已发PI待确认",
  "已联系-暂不需要",
  "未回复",
  "已下新单",
  "不再跟进",
  "其他",
] as const;

export const SECONDARY_CONTACT_ROLES = [
  "老板",
  "采购",
  "财务",
  "国内货代",
  "收货仓库",
  "助理/员工",
  "原合并号码",
  "其他",
] as const;

export const SECONDARY_CONTACT_CHANNELS = ["WhatsApp", "微信", "电话", "邮箱", "其他"] as const;

export const CUSTOMER_SORT_OPTIONS = [
  { value: "sales_desc", label: "按销售额最高" },
  { value: "unpaid_desc", label: "按未结尾款最高" },
  { value: "last_follow_desc", label: "按最近跟进" },
  { value: "last_order_desc", label: "按最近下单" },
  { value: "silent_desc", label: "按沉默天数最长" },
  { value: "due_asc", label: "按提醒最早到期" },
  { value: "orders_desc", label: "按订单数最多" },
  { value: "created_desc", label: "按最新建档" },
] as const;

export type CustomerSortKey = (typeof CUSTOMER_SORT_OPTIONS)[number]["value"];

export function normalizeCustomerSort(raw?: string | null): CustomerSortKey {
  const value = String(raw ?? "").trim();
  return CUSTOMER_SORT_OPTIONS.some((opt) => opt.value === value)
    ? (value as CustomerSortKey)
    : "sales_desc";
}

export type FollowDueStatus = "overdue" | "today" | "soon" | "scheduled" | "none";

export function hongKongToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function computeDaysSinceDate(dateStr: string | null | undefined, today = hongKongToday()): number | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return null;
  const target = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`).getTime();
  const base = new Date(`${today.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(target) || !Number.isFinite(base)) return null;
  return Math.max(0, Math.round((base - target) / 86400000));
}

export function computeLiveFollowPriority(input: {
  total_orders?: number | null;
  total_sales_rmb?: number | null;
  last_order_date?: string | null;
  last_follow_result?: string | null;
}, today = hongKongToday()): {
  daysSinceLastOrder: number | null;
  followPriority: string;
  followSuggestion: string | null;
} {
  const totalOrders = Number(input.total_orders ?? 0);
  const totalSales = Number(input.total_sales_rmb ?? 0);
  const days = computeDaysSinceDate(input.last_order_date, today);
  const stopped = String(input.last_follow_result ?? "").trim() === "不再跟进";

  let followPriority = "未统计";
  if (stopped) {
    followPriority = "不再跟进";
  } else if (totalOrders === 0 && !input.last_order_date) {
    followPriority = "意向跟进";
  } else if (days === null) {
    followPriority = "未统计";
  } else if (days < 60) {
    followPriority = "近期已下单";
  } else if (totalSales >= 10000 && days <= 119) {
    followPriority = "可跟进";
  } else if (totalSales >= 10000 && days >= 120) {
    followPriority = "优先跟进";
  } else if (totalOrders >= 2 && days <= 119) {
    followPriority = "正常维护";
  } else if (totalOrders >= 2 && days >= 120) {
    followPriority = "可跟进";
  } else if (days <= 119) {
    followPriority = "正常维护";
  } else {
    followPriority = "普通维护";
  }

  const suggestionMap: Record<string, string> = {
    不再跟进: "已标记不再跟进（如需恢复请追加跟进）",
    意向跟进: "首单前跟进：发手册/报价/促成首单",
    优先跟进: "重点联系：询问补货/新品需求",
    可跟进: "轻触达：发新品/热卖款",
    近期已下单: "60天内不催促，正常维护",
    正常维护: "正常维护：节奏不要太频繁",
    普通维护: "普通维护",
  };

  return {
    daysSinceLastOrder: days,
    followPriority,
    followSuggestion: suggestionMap[followPriority] ?? null,
  };
}

export function hydrateCustomerLiveMetrics<
  T extends {
    total_orders?: number | null;
    total_sales_rmb?: number | null;
    last_order_date?: string | null;
    last_follow_result?: string | null;
    days_since_last_order?: number | null;
    follow_priority?: string;
    follow_suggestion?: string | null;
  },
>(customer: T, today = hongKongToday()): T {
  const live = computeLiveFollowPriority(customer, today);
  return {
    ...customer,
    days_since_last_order: live.daysSinceLastOrder,
    follow_priority: live.followPriority,
    follow_suggestion: live.followSuggestion,
  };
}

export function computeAverageRepurchaseCycleDays(
  firstOrderDate: string | null | undefined,
  lastOrderDate: string | null | undefined,
  totalOrders: number | null | undefined,
): number | null {
  const count = Number(totalOrders ?? 0);
  if (count < 2 || !firstOrderDate || !lastOrderDate) return null;
  if (!/^\d{4}-\d{2}-\d{2}/.test(firstOrderDate) || !/^\d{4}-\d{2}-\d{2}/.test(lastOrderDate)) return null;
  const start = new Date(`${firstOrderDate.slice(0, 10)}T00:00:00Z`).getTime();
  const end = new Date(`${lastOrderDate.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const spanDays = Math.round((end - start) / 86400000);
  const avg = Math.round(spanDays / (count - 1));
  return avg >= 1 ? avg : null;
}

export type SecondaryContactInput = {
  id?: string;
  role?: string;
  channel?: string;
  value?: string;
  note?: string;
};

export function normalizeSecondaryContacts(raw: unknown): Array<{
  id: string;
  role: string;
  channel: string;
  value: string;
  note?: string;
}> {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Array<{ id: string; role: string; channel: string; value: string; note?: string }> = [];
  for (let i = 0; i < raw.length && out.length < 15; i += 1) {
    const item = raw[i] as SecondaryContactInput | null | undefined;
    if (!item || typeof item !== "object") continue;
    const value = String(item.value ?? "").trim().slice(0, 120);
    if (!value) continue;
    const dedupKey = value.toLowerCase();
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    const roleRaw = String(item.role ?? "").trim().slice(0, 32);
    const channelRaw = String(item.channel ?? "").trim().slice(0, 24);
    const note = String(item.note ?? "").trim().slice(0, 160);
    const id = String(item.id ?? "").trim().slice(0, 64) || `sc-${i + 1}`;
    out.push({
      id,
      role: roleRaw || "其他",
      channel: (SECONDARY_CONTACT_CHANNELS as readonly string[]).includes(channelRaw) ? channelRaw : "其他",
      value,
      ...(note ? { note } : {}),
    });
  }
  return out;
}

export function formatSecondaryContactsSummary(raw: unknown): string {
  return normalizeSecondaryContacts(raw)
    .map((c) => `${c.role}/${c.channel}: ${c.value}${c.note ? ` (${c.note})` : ""}`)
    .join("; ");
}

export function classifyFollowDue(nextFollowDate: string | null | undefined, today = hongKongToday()): {
  status: FollowDueStatus;
  diffDays: number | null;
  label: string;
} {
  if (!nextFollowDate || !/^\d{4}-\d{2}-\d{2}/.test(nextFollowDate)) {
    return { status: "none", diffDays: null, label: "" };
  }
  const target = new Date(`${nextFollowDate.slice(0, 10)}T00:00:00Z`).getTime();
  const base = new Date(`${today.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(target) || !Number.isFinite(base)) {
    return { status: "none", diffDays: null, label: "" };
  }
  const diffDays = Math.round((target - base) / 86400000);
  if (diffDays < 0) return { status: "overdue", diffDays, label: `逾期 ${Math.abs(diffDays)} 天` };
  if (diffDays === 0) return { status: "today", diffDays: 0, label: "今日到期" };
  if (diffDays <= 7) return { status: "soon", diffDays, label: `${diffDays} 天内到期` };
  return { status: "scheduled", diffDays, label: `${nextFollowDate.slice(0, 10)}` };
}

export function buildCustomerMatchKey(contact?: string | null, name?: string | null, country?: string | null): string | null {
  const c = (contact ?? "").trim();
  if (c) {
    const digits = c.replace(/\D/g, "");
    const isPhone = /^\+?[0-9().\s-]+$/.test(c) && digits.length >= 7 && digits.length <= 18;
    return `contact:${isPhone ? digits.replace(/^00/, "") : c.toLowerCase()}`;
  }
  const n = (name ?? "").trim();
  const co = (country ?? "").trim();
  if (n && co) return `name-country:${n.toLowerCase()}|${co.toLowerCase()}`;
  return null;
}

export function whatsAppHrefFromContact(contact?: string | null): string | null {
  const raw = (contact ?? "").trim();
  if (!raw || /微信|wechat|wx/i.test(raw)) return null;
  const digits = raw.replace(/[^\d]/g, "");
  if (digits.length < 7 || digits.length > 18) return null;
  return `https://wa.me/${digits}`;
}

export function normalizeContactDigits(raw?: string | null): string {
  return String(raw ?? "").replace(/[^\d]/g, "").replace(/^0+/, "");
}

export type CustomerQuoteRecord = {
  id: string;
  date: string;
  source: "PI" | "CI" | "订单";
  sourceNo: string;
  sourceHref: string;
  skuOrModel: string;
  description: string;
  quantity: string;
  unitPriceText: string;
  referenceCny: number | null;
  status: string;
};
