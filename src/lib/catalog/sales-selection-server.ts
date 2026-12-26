import "server-only";
import { readFactoryProducts, readFactoryProductsByIds, readFactorySettings } from "@/lib/catalog/factoryRepository";
import { readTaxonomySettings } from "@/lib/catalog/factoryTaxonomyRepository";
import { requireAuthorizedUser } from "@/lib/catalog/auth";
import {
  factoryOrderCode,
  factoryProductLabel,
  factorySpecsLocked,
  isFactorySku,
  validFactorySpecs,
} from "@/lib/catalog/factorySku";
import {
  catalogChoiceKey,
  normalizeCatalogChoice,
  normalizeCatalogLine,
  type CatalogChoice,
  type CatalogCurrencyRate,
  type CatalogLine,
  type CatalogOption,
} from "@/lib/catalog/sales-selection";

async function selectedProducts(ids: string[]) {
  const unique = Array.from(new Set(ids));
  const rows = [];
  for (let i = 0; i < unique.length; i += 100) {
    rows.push(...await readFactoryProductsByIds(unique.slice(i, i + 100)));
  }
  return rows;
}

export async function catalogSalesOptions(ids?: string[]): Promise<CatalogOption[]> {
  await requireAuthorizedUser();
  return listOptions(ids, readTaxonomySettings());
}

async function listOptions(ids: string[] | undefined, taxonomy: ReturnType<typeof readTaxonomySettings>): Promise<CatalogOption[]> {
  const [products, { registry }] = await Promise.all([
    ids ? selectedProducts(ids) : readFactoryProducts(), taxonomy,
  ]);
  const { categories, materials, clearanceCategories } = registry as {
    clearanceCategories: Array<{ key: string; zh: string; en: string; active: boolean }>;
    categories: Array<{ key: string; zh: string; en: string; active: boolean }>;
    materials: Array<{ key: string; zh: string; en: string }>;
  };
  const result: CatalogOption[] = [];
  for (const product of products) {
    if (!product.listed || product.deletionPending) continue;
    if (product.businessLine === "clearance") {
      const code = String(product.sku || "").trim();
      const cny = Number(product.variants?.[0]?.priceCny);
      const category = clearanceCategories.find(c => c.key === (product.clearanceCategory || "handbag"));
      if (!code || !category?.active) continue;
      result.push({
        productId: product.id,
        suffix: 0,
        catalogSku: code,
        previousSku: "",
        orderCode: code,
        title: product.title || "尾货现货",
        businessLine: "clearance",
        category: category.zh,
        categoryEnglish: category.en,
        specification: Number.isInteger(product.stockQty) ? `尾货现货 · 余 ${product.stockQty} 件` : "尾货现货",
        referenceCny: Number.isFinite(cny) && cny > 0 ? cny : null,
        imageUrl: product.mainImage || "",
        material: "现货尾货",
        materialEnglish: "Ready Stock",
        weightKg: null,
      });
      continue;
    }
    if (product.businessLine !== "factory" ||
        !isFactorySku(product.sku) || !factorySpecsLocked(product) || !validFactorySpecs(product)) continue;
    const category = categories.find((value) => value.key === product.category);
    if (!category || category.active === false) continue;
    const material = materials?.find((value) => value.key === product.material);
    for (const variant of product.variants) {
      const orderCode = factoryOrderCode(product, variant);
      const dimensions = [variant.l, variant.h, variant.w];
      const size = dimensions.every(value => Number.isFinite(Number(value)) && Number(value) > 0)
        ? dimensions.join(" × ") + " cm" : "";
      const cny = variant.priceCny;
      const costCny = Number(variant.costCny);
      const pcsPerCarton = Number(variant.pcsPerCarton);
      const weight = Number(variant.weightKg);
      result.push({
        productId: product.id,
        suffix: variant.suffix || 0,
        catalogSku: factoryProductLabel(product, registry),
        previousSku: product.legacySku || "",
        orderCode,
        title: product.title || "",
        businessLine: "factory",
        category: category.zh,
        categoryEnglish: category.en,
        specification: [variant.name, size].filter(Boolean).join(" · "),
        referenceCny: typeof cny === "number" && Number.isFinite(cny) && cny > 0 ? cny : null,
        ...(Number.isFinite(costCny) && costCny > 0 ? { costCny } : {}),
        ...(Number.isInteger(pcsPerCarton) && pcsPerCarton > 0 ? { pcsPerCarton } : {}),
        ...(product.hsCode ? { hsCode: String(product.hsCode) } : {}),
        imageUrl: variant.image || product.mainImage || "",
        material: material?.zh || "",
        materialEnglish: material?.en || "",
        weightKg: Number.isFinite(weight) && weight > 0 ? weight : null,
      });
    }
  }
  return ids ? result : result.sort((a, b) => a.orderCode.localeCompare(b.orderCode));
}

export async function orderProductLineOptions() {
  try {
    const { registry } = await readTaxonomySettings();
    const active = (rows: { zh: string; active: boolean }[]) => rows.filter(row => row.active).map(row => row.zh);
    const groups = registry as Record<"categories" | "clearanceCategories", { zh: string; active: boolean }[]>;
    return { factory: active(groups.categories), clearance: active(groups.clearanceCategories) };
  } catch {
    return { factory: [], clearance: [] };
  }
}

export async function catalogSalesCurrencies(): Promise<CatalogCurrencyRate[]> {
  await requireAuthorizedUser();
  return currencyRates(await readFactorySettings());
}

export async function pickerData() {
  await requireAuthorizedUser();
  const taxonomy = readTaxonomySettings();
  const [options, currencies] = await Promise.all([
    listOptions(undefined, taxonomy),
    readFactorySettings(taxonomy).then(currencyRates).catch(() => []),
  ]);
  return { options, currencies };
}

function currencyRates(settings: Awaited<ReturnType<typeof readFactorySettings>>): CatalogCurrencyRate[] {
  const list = Array.isArray(settings?.currencies) ? settings.currencies : [];
  return list
    .filter((item: { code?: unknown; rate?: unknown; enabled?: unknown }) => item && typeof item.code === "string" && Number(item.rate) > 0)
    .map((item: { code: string; rate: number; enabled?: boolean }) => ({
      code: String(item.code).toUpperCase(),
      rate: Number(item.rate),
      enabled: item.enabled !== false,
    }));
}

export async function catalogSnapshots(
  choices: Array<CatalogChoice | null>,
  retained: Array<CatalogLine | null>,
): Promise<Array<CatalogLine | null>> {
  const needed = choices.flatMap((choice, index) => choice &&
    (!retained[index] || catalogChoiceKey(choice) !== catalogChoiceKey(retained[index])) ? [choice.productId] : []);
  const current = new Map(needed.length
    ? (await catalogSalesOptions(needed)).map(option => [catalogChoiceKey(option), option])
    : []);
  return choices.map((choice, index) => {
    if (!choice) return null;
    const key = catalogChoiceKey(choice);
    const previous = retained[index];
    if (previous && catalogChoiceKey(previous) === key) return previous;
    const selected = current.get(key);
    if (!selected) throw new Error("所选货号或规格已不可用，请重新选款。");
    return normalizeCatalogLine(selected);
  });
}

export async function catalogDraftSelection(productId?: string, suffix?: string) {
  if (!productId) return { line: null, error: null };
  try {
    if (suffix !== "0" && suffix !== "1" && suffix !== "2") throw new Error("invalid specification");
    const choice = normalizeCatalogChoice({ productId, suffix: Number(suffix) });
    const [line] = await catalogSnapshots([choice], [null]);
    return { line, error: null };
  } catch {
    return { line: null, error: "原选款暂时无法带入，请在明细里重新选择货号。" };
  }
}
