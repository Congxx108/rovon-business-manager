export const catalogModules = [
  { key: "library", label: "工厂产品库", href: "/catalog/products" },
  { key: "clearance", label: "尾货专区", href: "/catalog/clearance" },
  { key: "analytics", label: "产品结构与动销", href: "/catalog/analytics" },
  { key: "taxonomy", label: "品类与材质管理", href: "/catalog/taxonomy" },
  { key: "catalog", label: "在线画册与分享", href: "/catalog/shares" },
  { key: "settings", label: "品牌与模板设置", href: "/catalog/settings" },
] as const;

export type CatalogModule = (typeof catalogModules)[number]["key"];

export function catalogModule(value: unknown): CatalogModule {
  if (value === "legacy") return "clearance";
  return catalogModules.find(({ key }) => key === value)?.key ?? "library";
}

export function catalogHref(key: CatalogModule) {
  return catalogModules.find((item) => item.key === key)?.href ?? "/catalog/products";
}

export function loginDestination(value: unknown) {
  if (typeof value !== "string") return "/dashboard";
  if (value.startsWith("/catalog/")) {
    const cleanPath = value.split("?")[0];
    if (catalogModules.some((item) => item.href === cleanPath)) return value;
  }
  if (catalogModules.some(({ key }) => `/catalog?module=${key}` === value) || value === "/catalog") {
    return value;
  }
  return "/dashboard";
}
