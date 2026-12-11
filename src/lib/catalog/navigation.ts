export const catalogModules = [
  { key: "library", label: "工厂产品库" },
  { key: "analytics", label: "工厂产品结构统计" },
  { key: "taxonomy", label: "品类与材质管理" },
  { key: "legacy", label: "尾货女包" },
  { key: "catalog", label: "产品手册" },
  { key: "settings", label: "品牌与模板设置" },
] as const;

export type CatalogModule = typeof catalogModules[number]["key"];

export function catalogModule(value: unknown): CatalogModule {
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
