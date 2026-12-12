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

export type FollowDueStatus = "overdue" | "today" | "soon" | "scheduled" | "none";

export function hongKongToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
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
