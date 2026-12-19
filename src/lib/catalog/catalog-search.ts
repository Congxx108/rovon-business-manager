import type { CatalogOption } from "@/lib/catalog/sales-selection";

export function pasteCodes(event: React.ClipboardEvent<HTMLInputElement>, update: (text: string) => void) {
  const text = event.clipboardData.getData("text");
  if (!/[\r\n\t]/.test(text)) return;
  event.preventDefault();
  const { value, selectionStart, selectionEnd } = event.currentTarget;
  update(value.slice(0, selectionStart ?? 0) + text.trim().replace(/[\r\n\t]+/g, ", ") + value.slice(selectionEnd ?? value.length));
}

function keys(option: CatalogOption) {
  const { catalogSku, orderCode, previousSku, suffix } = option;
  const full = suffix ? catalogSku + "-" + suffix : catalogSku;
  return [orderCode, catalogSku, full, full.replace("-", ""), catalogSku.replace("-", ""), previousSku]
    .filter(Boolean).map(code => code.toLowerCase());
}

export function catalogMatches(options: CatalogOption[], query: string) {
  const q = query.trim().toLowerCase();
  const exact = q && options.filter(option => keys(option).includes(q));
  if (exact && exact.length) return { rows: exact, missing: [], ambiguous: [] };
  const terms = [...new Set(q.split(/[\s,，、;；]+/).filter(Boolean))];
  if (terms.length > 1 && (terms.some(term => /\d/.test(term)) || /[,，、;；]/.test(q))) {
    const rows = new Set<CatalogOption>();
    const missing: string[] = [], ambiguous: string[] = [];
    const index = new Map<string, Set<CatalogOption>>();
    for (const option of options) for (const code of keys(option)) {
      if (!index.has(code)) index.set(code, new Set());
      index.get(code)!.add(option);
    }
    for (const term of terms) {
      const matches = index.get(term);
      if (!matches) missing.push(term);
      else {
        if (matches.size > 1) ambiguous.push(term);
        matches.forEach(row => rows.add(row));
      }
    }
    return { rows: [...rows], missing, ambiguous };
  }
  const rows = !q ? options : options.filter(o => [...keys(o), o.category, o.material, o.title, o.specification,
    o.businessLine === "clearance" ? "尾货" : "工厂"].some(v => v?.toLowerCase().includes(q)));
  return { rows, missing: [], ambiguous: [] };
}
