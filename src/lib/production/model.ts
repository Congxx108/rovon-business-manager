export const stages = ["待排产", "备料/产前样", "生产中", "验货/返工", "已完工", "暂停"];
export const materials = ["主面料", "里布", "拉链五金", "织带扣具", "Logo 标牌", "纸箱包装"];
export type Line = {
  order_item_id: string;
  allocated_qty: number;
  passed_qty: number;
  rework_qty: number;
  task_color_breakdown: string | null;
  qc_status: string;
  qc_note: string | null;
};
export type Task = {
  id: string;
  task_no: string;
  factory_name: string;
  factory_type: string;
  owner_email: string;
  planned_finish_date: string;
  actual_finish_date: string;
  stage: string;
  blocker_note: string;
  packaging: string;
  craft: string;
  confirmation: string;
  oem_brand_logo?: string | null;
  material_checks: Record<string, string>;
  drawing_ids: string[];
  updated_at: string;
  production_task_items: Line[];
  production_task_versions: {
    version: number;
    change_summary: string;
    issued_at: string;
    issued_by: string;
  }[];
};
export type Style = {
  id: string;
  code: string;
  quantity: number;
  colors: string | null;
  mode: string;
  allocated: number;
};
export type Drawing = { id: string; file_name: string };

export function taskPayload(form: FormData) {
  const value = (key: string) => String(form.get(key) ?? "").trim() || null;
  const quantity = (key: string) => {
    const n = Number(value(key));
    if (!Number.isSafeInteger(n) || n < 0) throw Error("数量须为非负整数");
    return n;
  };
  const items = form
    .getAll("style")
    .map(String)
    .map((id) => ({
      order_item_id: id,
      allocated_qty: quantity("allocate" + id),
      passed_qty: quantity("passed" + id),
      rework_qty: quantity("repair" + id),
      qc_status: value("qc" + id),
      qc_note: value("note" + id),
      task_color_breakdown: value("colors" + id),
    }))
    .filter((l) => l.allocated_qty || l.passed_qty || l.rework_qty);
  return {
    items,
    factory_name: value("factory_name"),
    factory_type: value("factory_type"),
    owner_email: value("owner_email"),
    stage: value("stage"),
    planned_finish_date: value("planned_finish_date"),
    blocker_note: value("blocker_note"),
    packaging: value("packaging"),
    craft: value("craft"),
    confirmation: value("confirmation"),
    oem_brand_logo: value("oem_brand_logo"),
    drawing_ids: form.getAll("drawing"),
    material_checks: Object.fromEntries(
      materials.filter((m) => form.has(m)).map((m) => [m, value("date" + m) ?? ""]),
    ),
  };
}
