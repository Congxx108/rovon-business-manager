import { NextResponse } from "next/server";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";

export const runtime = "nodejs";

type ExchangeRatePayload = {
  base: "CNY";
  updatedDate: string;
  source: string;
  ratesPerUnitToCny: Record<string, number>;
  fetchedAt: string;
};

const PREFERRED_CURRENCIES = ["USD", "EUR", "GBP", "NGN", "GHS", "KES", "TZS", "XOF", "XAF", "PHP", "AED", "SAR", "CAD", "AUD", "ZAR", "CLP", "MXN"];
const CACHE_TTL_MS = 15 * 60 * 1000;

let cachedRates: { expiresAt: number; payload: ExchangeRatePayload } | null = null;

async function fetchFromErApi(): Promise<ExchangeRatePayload | null> {
  const res = await fetch("https://open.er-api.com/v6/latest/CNY", {
    signal: AbortSignal.timeout(3000),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const json = (await res.json()) as {
    result?: string;
    time_last_update_utc?: string;
    rates?: Record<string, number>;
  };
  if (json.result !== "success" || !json.rates) return null;
  const ratesPerUnitToCny: Record<string, number> = {};
  for (const [code, cnyToForeign] of Object.entries(json.rates)) {
    if (!/^[A-Z]{3}$/.test(code) || code === "CNY") continue;
    if (typeof cnyToForeign === "number" && cnyToForeign > 0) {
      ratesPerUnitToCny[code] = Number((1 / cnyToForeign).toFixed(code === "TZS" || code === "XOF" || code === "XAF" || code === "NGN" ? 6 : 4));
    }
  }
  if (!PREFERRED_CURRENCIES.some((c) => c in ratesPerUnitToCny) && !Object.keys(ratesPerUnitToCny).length) return null;
  return {
    base: "CNY",
    updatedDate: json.time_last_update_utc?.slice(0, 16) || new Date().toISOString().slice(0, 10),
    source: "Open Exchange Rates",
    ratesPerUnitToCny,
    fetchedAt: new Date().toISOString(),
  };
}

async function fetchFromFrankfurter(): Promise<ExchangeRatePayload | null> {
  const res = await fetch("https://api.frankfurter.dev/v1/latest?base=CNY&symbols=USD,EUR,GBP,PHP", {
    signal: AbortSignal.timeout(3000),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { date?: string; rates?: Record<string, number> };
  if (!json.rates) return null;
  const ratesPerUnitToCny: Record<string, number> = {};
  for (const [code, cnyToForeign] of Object.entries(json.rates)) {
    if (typeof cnyToForeign === "number" && cnyToForeign > 0) {
      ratesPerUnitToCny[code] = Number((1 / cnyToForeign).toFixed(4));
    }
  }
  if (!Object.keys(ratesPerUnitToCny).length) return null;
  return {
    base: "CNY",
    updatedDate: json.date || new Date().toISOString().slice(0, 10),
    source: "ECB / Frankfurter",
    ratesPerUnitToCny,
    fetchedAt: new Date().toISOString(),
  };
}

export async function GET() {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  const now = Date.now();
  if (cachedRates && cachedRates.expiresAt > now) {
    return NextResponse.json({ ok: true, cached: true, ...cachedRates.payload });
  }
  try {
    const payload = (await fetchFromErApi().catch(() => null)) ?? (await fetchFromFrankfurter().catch(() => null));
    if (!payload) {
      return NextResponse.json({ ok: false, unavailable: true }, { status: 200 });
    }
    cachedRates = { expiresAt: now + CACHE_TTL_MS, payload };
    return NextResponse.json({ ok: true, cached: false, ...payload });
  } catch {
    return NextResponse.json({ ok: false, unavailable: true }, { status: 200 });
  }
}
