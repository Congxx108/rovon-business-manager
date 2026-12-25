import { NextResponse } from "next/server";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";
import type { Customer } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function escapeLike(value: string) {
  return value.replace(/[%_\\]/g, (m) => `\\${m}`);
}

function projectSearchRow(row: Partial<Customer>) {
  return {
    id: row.id,
    name: row.name ?? "",
    contact: row.contact ?? null,
    country: row.country ?? null,
    total_orders: Number(row.total_orders ?? 0),
    total_sales_rmb: Number(row.total_sales_rmb ?? 0),
    last_order_date: row.last_order_date ?? null,
    default_buyer_name: row.default_buyer_name ?? null,
    default_buyer_address: row.default_buyer_address ?? null,
    default_currency: row.default_currency ?? null,
    default_incoterm: row.default_incoterm ?? null,
    default_payment_terms: row.default_payment_terms ?? null,
    shipping_warehouse: row.shipping_warehouse ?? null,
    wa_channel: row.wa_channel ?? null,
  };
}

export async function GET(request: Request) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ customers: [] }, { headers: { "Cache-Control": "no-store" } });
  }

  const { searchParams } = new URL(request.url);
  const q = String(searchParams.get("q") ?? "").trim().slice(0, 80);
  const limitRaw = Number(searchParams.get("limit") ?? 25);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(Math.floor(limitRaw), 60)) : 25;
  const supabase = getSupabaseAdminClient();

  // Prefer customer_list_page RPC so searches match primary/secondary contacts, warehouse, buyer title, tags, and remarks.
  const pattern = q ? `%${escapeLike(q)}%` : null;
  const { data: rpcData, error: rpcError } = await supabase.rpc("customer_list_page", {
    p_filters: pattern ? { pattern } : {},
    p_sort: "sales_desc",
    p_offset: 0,
    p_limit: limit,
  });

  if (!rpcError && rpcData) {
    const rows = Array.isArray((rpcData as { rows?: unknown[] }).rows)
      ? ((rpcData as { rows: Partial<Customer>[] }).rows)
      : [];
    return NextResponse.json(
      { customers: rows.map(projectSearchRow) },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  if (rpcError && !["PGRST202", "42883"].includes(rpcError.code ?? "")) {
    return NextResponse.json({ error: rpcError.message }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }

  // Graceful fallback when RPC is unavailable
  let query = supabase
    .from("customers")
    .select(
      "id, name, contact, country, total_orders, total_sales_rmb, last_order_date, default_buyer_name, default_buyer_address, default_currency, default_incoterm, default_payment_terms, shipping_warehouse",
    )
    .order("total_sales_rmb", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (q) {
    const escaped = escapeLike(q);
    const quoted = `"%${escaped.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}%"`;
    query = query.or(
      `name.ilike.${quoted},contact.ilike.${quoted},country.ilike.${quoted},default_buyer_name.ilike.${quoted}`,
    );
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json(
    { customers: ((data ?? []) as Partial<Customer>[]).map(projectSearchRow) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
