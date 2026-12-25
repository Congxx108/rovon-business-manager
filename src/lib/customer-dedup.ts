import { normalizeContactDigits, normalizeSecondaryContacts } from "./followups";
import type { Customer } from "./types";

export type DuplicateCustomerMember = Pick<
  Customer,
  "id" | "name" | "contact" | "country" | "total_orders" | "total_sales_rmb" | "last_order_date"
> & {
  secondary_contacts?: Customer["secondary_contacts"];
};

export type DuplicateCustomerGroup = {
  key: string;
  reason: string;
  matchValue: string;
  members: DuplicateCustomerMember[];
};

export function normalizeDuplicateName(name: string | null | undefined) {
  return String(name ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function phoneCanonicalKey(contact: string | null | undefined) {
  const digits = normalizeContactDigits(contact);
  if (digits.length < 7) return "";
  // Strip international 00 prefix if present
  const stripped = digits.startsWith("00") && digits.length >= 11 ? digits.slice(2) : digits;
  // Last 9 digits catch cases where one entry has country code (+233 / +234 / +86) and another omits it
  return stripped.length > 9 ? stripped.slice(-9) : stripped;
}

export function findSuspectedDuplicateCustomers(
  customers: DuplicateCustomerMember[],
): DuplicateCustomerGroup[] {
  const byPhone = new Map<string, DuplicateCustomerMember[]>();
  const byName = new Map<string, DuplicateCustomerMember[]>();

  for (const customer of customers) {
    const phoneKeysForCustomer = new Set<string>();
    const primaryKey = phoneCanonicalKey(customer.contact);
    if (primaryKey) phoneKeysForCustomer.add(primaryKey);
    for (const sc of normalizeSecondaryContacts(customer.secondary_contacts)) {
      const secondaryKey = phoneCanonicalKey(sc.value);
      if (secondaryKey) phoneKeysForCustomer.add(secondaryKey);
    }
    for (const phoneKey of phoneKeysForCustomer) {
      const list = byPhone.get(phoneKey) ?? [];
      list.push(customer);
      byPhone.set(phoneKey, list);
    }

    const nameKey = normalizeDuplicateName(customer.name);
    if (nameKey.length >= 3 && nameKey !== "未命名客户" && nameKey !== "unknown") {
      const list = byName.get(nameKey) ?? [];
      list.push(customer);
      byName.set(nameKey, list);
    }
  }

  const groups: DuplicateCustomerGroup[] = [];
  const emittedPairs = new Set<string>();

  for (const [phoneKey, members] of byPhone.entries()) {
    if (members.length < 2) continue;
    const sorted = [...members].sort(
      (a, b) => Number(b.total_sales_rmb ?? 0) - Number(a.total_sales_rmb ?? 0),
    );
    const sig = sorted.map((m) => m.id).sort().join("|");
    if (emittedPairs.has(sig)) continue;
    emittedPairs.add(sig);
    groups.push({
      key: `phone:${phoneKey}`,
      reason: "疑似相同联系方式（含主/副号码，忽略空格/符号/区号差异）",
      matchValue: `尾号 ${phoneKey}`,
      members: sorted,
    });
  }

  for (const [nameKey, members] of byName.entries()) {
    if (members.length < 2) continue;
    const sorted = [...members].sort(
      (a, b) => Number(b.total_sales_rmb ?? 0) - Number(a.total_sales_rmb ?? 0),
    );
    const sig = sorted.map((m) => m.id).sort().join("|");
    if (emittedPairs.has(sig)) continue;
    emittedPairs.add(sig);
    groups.push({
      key: `name:${nameKey}`,
      reason: "疑似相同客户名（联系方式写法不同或缺失）",
      matchValue: sorted[0].name,
      members: sorted,
    });
  }

  return groups.sort((a, b) => {
    const aSales = a.members.reduce((s, m) => s + Number(m.total_sales_rmb ?? 0), 0);
    const bSales = b.members.reduce((s, m) => s + Number(m.total_sales_rmb ?? 0), 0);
    return bSales - aSales;
  });
}
