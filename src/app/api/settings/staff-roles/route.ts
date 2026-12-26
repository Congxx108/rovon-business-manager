import { NextResponse } from "next/server";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  if (!isSupabaseConfigured()) return NextResponse.json({ roles: [], tableMissing: true });
  const { data, error } = await getSupabaseAdminClient()
    .from("staff_roles")
    .select("email,role,display_name")
    .order("role")
    .order("email");
  if (error) {
    if (["PGRST205", "42P01"].includes(error.code ?? "")) {
      return NextResponse.json({ roles: [], tableMissing: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ roles: data ?? [], tableMissing: false });
}

export async function POST(request: Request) {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  const body = (await request.json().catch(() => null)) as {
    email?: string;
    role?: string;
    display_name?: string;
  } | null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const role = body?.role === "owner" ? "owner" : body?.role === "assistant" ? "assistant" : "";
  const displayName = String(body?.display_name ?? "").trim().slice(0, 60) || null;
  if (!email || !email.includes("@")) {
    return NextResponse.json({ error: "请输入有效的登录邮箱" }, { status: 400 });
  }
  if (!role) {
    return NextResponse.json({ error: "请选择角色（老板或助理）" }, { status: 400 });
  }
  const { error } = await getSupabaseAdminClient()
    .from("staff_roles")
    .upsert({ email, role, display_name: displayName }, { onConflict: "email" });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  const email = new URL(request.url).searchParams.get("email")?.trim().toLowerCase() || "";
  if (!email) return NextResponse.json({ error: "缺少邮箱" }, { status: 400 });
  const { error } = await getSupabaseAdminClient().from("staff_roles").delete().eq("email", email);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
