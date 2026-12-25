import { NextResponse } from "next/server";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function escapeLike(value: string) {
  return value.replace(/[%_\\]/g, (m) => `\\${m}`);
}

export async function GET(request: Request) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ customers: [] }, { headers: { "Cache-Control": "no-store" } });
  }

  const { searchParams } = new URL(request.url);
  const q = String(searchParams.get("q") ?? "").trim().slice(0, 80);
  const supabase = getSupabaseAdminClient();

  let query = supabase
    .from("customers")
    .select("id, name, contact, country, total_orders, total_sales_rmb")
    .order("total_sales_rmb", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(25);

  if (q) {
    const escaped = escapeLike(q);
    const quoted = `"%${escaped.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}%"`;
    query = query.or(`name.ilike.${quoted},contact.ilike.${quoted},country.ilike.${quoted},default_buyer_name.ilike.${quoted}`);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json({ customers: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}
