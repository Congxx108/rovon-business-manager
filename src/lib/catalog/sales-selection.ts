const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CatalogChoice = { productId: string; suffix: 0 | 1 | 2 };

export type CatalogLine = CatalogChoice & {
  businessLine?: "factory" | "clearance";
  imageUrl?: string;
  catalogSku: string;
  orderCode: string;
  title: string;
  category: string;
  categoryEnglish: string;
  specification: string;
  referenceCny: number | null;
  costCny?: number | null;
  pcsPerCarton?: number | null;
  hsCode?: string;
};

export type CatalogCurrencyRate = {
  code: string;
  rate: number;
  enabled?: boolean;
};

export type CatalogOption = CatalogLine & {
  previousSku: string;
  material?: string;
  materialEnglish?: string;
  weightKg?: number | null;
};

export function normalizeCatalogChoice(input: unknown): CatalogChoice {
  const row = input as Partial<CatalogChoice> | null;
  if (!row || typeof row.productId !== "string" || !uuid.test(row.productId) ||
      (row.suffix !== 0 && row.suffix !== 1 && row.suffix !== 2)) {
    throw new Error("产品货号或规格标识不正确，请重新选款。");
  }
  return { productId: row.productId, suffix: row.suffix };
}

export function isItemId(value: string) {
  return uuid.test(value);
}

export function catalogChoiceKey(choice: CatalogChoice) {
  return choice.productId + ":" + choice.suffix;
}
export function inquiryMatcher(options: CatalogOption[]) {
  const byKey = new Map(options.map(option => [catalogChoiceKey(option), option]));
  return (item: { productId: string; suffix?: number }) =>
    byKey.get(item.productId + ":" + (item.suffix ?? 0));
}

export function normalizeCatalogLine(input: unknown): CatalogLine {
  const choice = normalizeCatalogChoice(input);
  const row = input as Record<string, unknown>;
  const fields = ["catalogSku", "orderCode", "title", "category", "categoryEnglish", "specification"] as const;
  const text = Object.fromEntries(fields.map(key => {
    const value = row[key];
    if (typeof value !== "string" || value.length > 240 || /[\r\n\u0000]/.test(value)) {
      throw new Error("商品快照格式不正确，请重新选款。");
    }
    return [key, value];
  })) as Pick<CatalogLine, typeof fields[number]>;
  const price = row.referenceCny;
  if (!text.catalogSku || !text.orderCode ||
      (price !== null && !(typeof price === "number" && Number.isFinite(price) && price > 0))) {
    throw new Error("商品快照格式不正确，请重新选款。");
  }
  const line: CatalogLine = { ...choice, ...text, referenceCny: price as number | null };
  if (row.businessLine === "factory" || row.businessLine === "clearance") line.businessLine = row.businessLine;
  if (typeof row.imageUrl === "string" && row.imageUrl && row.imageUrl.length <= 2048) line.imageUrl = row.imageUrl;
  if (typeof row.costCny === "number" && Number.isFinite(row.costCny) && row.costCny > 0) line.costCny = row.costCny;
  if (typeof row.pcsPerCarton === "number" && Number.isInteger(row.pcsPerCarton) && row.pcsPerCarton > 0) line.pcsPerCarton = row.pcsPerCarton;
  if (typeof row.hsCode === "string" && row.hsCode.trim() && row.hsCode.length <= 30) line.hsCode = row.hsCode.trim();
  return line;
}

export function catalogTradeFields(line: CatalogLine) {
  const englishTitle = /^[\x20-\x7e]+$/.test(line.title);
  return {
    description: englishTitle ? line.title : line.categoryEnglish,
    chinese_name: englishTitle ? "" : line.title.slice(0, 100),
    model: [line.orderCode, line.specification].filter(Boolean).join(" · ").slice(0, 100),
    ...(line.hsCode ? { hs_code: line.hsCode } : {}),
  };
}

export function suggestTradeUnitPrice(
  referenceCny: number | null | undefined,
  currencyCode: string | null | undefined,
  currencies?: CatalogCurrencyRate[] | null,
) {
  if (typeof referenceCny !== "number" || !Number.isFinite(referenceCny) || referenceCny <= 0) return "";
  const raw = String(currencyCode || "").trim();
  const code = raw === "RMB" ? "CNY" : raw === "Cedis" ? "GHS" : raw === "Naira" ? "NGN" : raw.toUpperCase();
  if (!code) return "";
  if (code === "CNY") return referenceCny.toFixed(2);
  const match = (currencies ?? []).find(
    (entry) => entry && entry.enabled !== false && String(entry.code || "").toUpperCase() === code && Number(entry.rate) > 0,
  );
  if (!match) return "";
  const converted = Math.round((referenceCny / Number(match.rate)) * 100) / 100;
  return converted > 0 ? converted.toFixed(2) : "";
}
