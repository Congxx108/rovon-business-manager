export type CostLine = {
  id: string;
  style: string;
  units: number;
  sales: number;
  cost: number | null;
  suggestedCost?: number | null;
  suggestedSource?: string;
  productionHint?: string;
};
export type CostDraft = {
  lines: CostLine[];
  shipping: number | null;
  processing: number | null;
  other: number | null;
};
export type CostSheet = CostDraft & {
  sales: number;
  quantity: number;
  verified: boolean;
  waivedRmb?: number;
  fxVarianceRmb?: number | null;
  sample?: { net: number; used: number; express: number } | null;
};

const currency = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" });
export const money = (value: number | null) => (value == null ? "待核算" : currency.format(value));
const cents = (amount: number) => Math.round(amount * 100);

export function calculateCosts(draft: CostDraft, sales: number, quantity: number) {
  let goods = 0;
  let units = 0;
  let filled = 0;
  const margins = draft.lines.map((line) => {
    units += line.units;
    if (line.cost == null) return null;
    filled++;
    const amount = cents(line.cost) * line.units;
    goods += amount;
    return (cents(line.sales) - amount) / 100;
  });
  const complete = units === quantity && filled > 0 && filled === draft.lines.length;
  const fees =
    draft.shipping == null
      ? null
      : cents(draft.shipping) + cents(draft.processing ?? 0) + cents(draft.other ?? 0);
  return {
    margins,
    filled,
    goods: complete ? goods / 100 : null,
    fees: fees == null ? null : fees / 100,
    contribution: complete && fees != null ? (cents(sales) - goods - fees) / 100 : null,
  };
}

export function sampleBalance(sample: NonNullable<CostSheet["sample"]>) {
  return (cents(sample.net) - cents(sample.used) - cents(sample.express)) / 100;
}

export type MonthRow = {
  month: string;
  total: number;
  filled: number;
  verified: number;
  sales: number;
  contribution: number | null;
};
export type StyleRow = {
  style: string;
  total: number;
  filled: number;
  units: number;
  sales: number;
  margin: number | null;
};
