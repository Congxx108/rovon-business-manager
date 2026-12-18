export function inquiryPiLabel(status?: string | null, version = 0) {
  if (status === "void") return "PI 已作废";
  if (status === "issued") return version > 0 ? "PI 已出具 v" + version : "PI 已出具";
  if (status === "draft") return version > 0 ? "PI 修订草稿 · 上次出具 v" + version : "PI 草稿";
  return "PI 状态待核对";
}
