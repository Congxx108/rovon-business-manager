import "server-only";
import { readFactoryProducts, readFactorySettings } from "@/lib/catalog/factoryRepository";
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

export async function catalogSalesOptions(): Promise<CatalogOption[]> {
  await requireAuthorizedUser();
  const [products, { registry }] = await Promise.all([
    readFactoryProducts(), readTaxonomySettings(),
  ]);
  const { categories, materials } = registry as {
    categories: Array<{ key: string; zh: string; en: string }>;
    materials: Array<{ key: string; zh: string; en: string }>;
  };
  const result: CatalogOption[] = [];
  for (const product of products) {
    if (product.businessLine !== "factory" || !product.listed || product.deletionPending ||
        !isFactorySku(product.sku) || !factorySpecsLocked(product) || !validFactorySpecs(product)) continue;
    const category = categories.find((value) => value.key === product.category);
    if (!category) continue;
    const material = materials?.find((value) => value.key === product.material);
    for (const variant of product.variants) {
      const orderCode = factoryOrderCode(product, variant);
      const dimensions = [variant.l, variant.h, variant.w];
      const size = dimensions.every(value => Number.isFinite(Number(value)) && Number(value) > 0)
        ? dimensions.join(" × ") + " cm" : "";
      const cny = variant.priceCny;
      const weight = Number(variant.weightKg);
      result.push({
        productId: product.id,
        suffix: variant.suffix || 0,
        catalogSku: factoryProductLabel(product, registry),
        previousSku: product.legacySku || "",
        orderCode,
        title: product.title || "",
        category: category.zh,
        categoryEnglish: category.en,
        specification: [variant.name, size].filter(Boolean).join(" · "),
        referenceCny: typeof cny === "number" && Number.isFinite(cny) && cny > 0 ? cny : null,
        imageUrl: variant.image || product.mainImage || "",
        material: material?.zh || "",
        materialEnglish: material?.en || "",
        weightKg: Number.isFinite(weight) && weight > 0 ? weight : null,
      });
    }
  }
  return result.sort((a, b) => a.orderCode.localeCompare(b.orderCode));
}

export async function catalogSalesCurrencies(): Promise<CatalogCurrencyRate[]> {
  await requireAuthorizedUser();
  const settings = await readFactorySettings();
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
  const needed = choices.some((choice, index) => choice &&
    (!retained[index] || catalogChoiceKey(choice) !== catalogChoiceKey(retained[index])));
  const current = new Map(needed
    ? (await catalogSalesOptions()).map(option => [catalogChoiceKey(option), option])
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
