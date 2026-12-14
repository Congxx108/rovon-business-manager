export const catalogModules = [
  { key: "library", label: "工厂产品库" },
  { key: "clearance", label: "尾货专区" },
  { key: "analytics", label: "产品结构与动销" },
  { key: "taxonomy", label: "品类与材质管理" },
  { key: "catalog", label: "在线画册与分享" },
  { key: "settings", label: "品牌与模板设置" },
] as const;

export type CatalogModule = typeof catalogModules[number]["key"];

export function catalogModule(value: unknown): CatalogModule {
  if (value === "legacy") return "clearance";
  return catalogModules.find(({ key }) => key === value)?.key ?? "library";
}

export function catalogHref(key: CatalogModule) {
  return key === "library" ? "/catalog" : "/catalog?module=" + key;
}

export function loginDestination(value: unknown) {
  return catalogModules.find(({ key }) => catalogHref(key) === value)
    ? String(value)
    : "/dashboard";
}
