export function catalogPublicOrigin() {
  try {
    const url = new URL(process.env.CATALOG_PUBLIC_ORIGIN || "");
    if (url.protocol === "https:" && url.pathname === "/" && !url.username && !url.password && !url.search && !url.hash) {
      return url.origin;
    }
  } catch {
    return "";
  }
  return "";
}
