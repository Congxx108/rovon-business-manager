"use client";

import { useEffect, useState } from "react";

type RateState = {
  updatedDate: string;
  source: string;
  ratesPerUnitToCny: Record<string, number>;
};

const FEATURED_CODES = ["USD", "EUR", "GBP", "NGN", "GHS"] as const;

export function ExchangeRateStrip() {
  const [rates, setRates] = useState<RateState | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/exchange-rates")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json?.ok && json.ratesPerUnitToCny) {
          setRates({
            updatedDate: String(json.updatedDate || ""),
            source: String(json.source || ""),
            ratesPerUnitToCny: json.ratesPerUnitToCny,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!rates) return null;

  const items = FEATURED_CODES.map((code) => {
    const toCny = rates.ratesPerUnitToCny[code];
    if (!toCny || toCny <= 0) return null;
    const text =
      toCny < 0.05
        ? `1 CNY ≈ ${(1 / toCny).toFixed(1)} ${code}`
        : `1 ${code} ≈ ${toCny.toFixed(2)} CNY`;
    return { code, text };
  }).filter(Boolean) as Array<{ code: string; text: string }>;

  if (!items.length) return null;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-slate-200/80 bg-white/90 px-3.5 py-2 text-xs text-slate-600 shadow-xs">
      <span className="font-semibold text-slate-800">市场参考汇率</span>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {items.map((item) => (
          <span key={item.code} className="tabular-nums text-slate-700">
            {item.text}
          </span>
        ))}
      </div>
      <span className="ml-auto text-[11px] text-slate-400">
        仅供参考，以单据及工厂报价汇率为准
      </span>
    </div>
  );
}
