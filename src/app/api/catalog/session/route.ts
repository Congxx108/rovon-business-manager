import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  authErrorResponse,
  authorizeCatalogUser,
  checkCatalogOrigin,
  requireAuthorizedUser,
} from "@/lib/catalog/auth";

import { isSupabaseMode } from "@/lib/catalog/dataSource";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    return Response.json({ user: await requireAuthorizedUser(request), dataSource: isSupabaseMode() ? "supabase" : "local" }, { headers });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    checkCatalogOrigin(request);
    const { email, password, userId } = await request.json();
    if (typeof email !== "string" || typeof password !== "string" || typeof userId !== "string" ||
        !email.trim() || !password || !userId) {
      return Response.json({ error: "请输入原账号的邮箱和密码。" }, { status: 400, headers });
    }
    // Validate the account before writing any cookies to the shared business session.
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      return Response.json({ error: "登录服务暂时不可用。" }, { status: 503, headers });
    }
    const verifier = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await verifier.auth.signInWithPassword({ email: email.trim(), password });
    if (error || !data.session) {
      return Response.json({ error: "登录失败，请核对邮箱和密码。" }, { status: 401, headers });
    }
    if (data.user?.id !== userId) {
      return Response.json({ error: "请使用之前的账号重新登录，以继续本页未保存的修改。" }, { status: 403, headers });
    }
    await authorizeCatalogUser(data.user);
    const client = await createSupabaseServerClient();
    const saved = await client.auth.setSession(data.session);
    if (saved.error) return Response.json({ error: "登录状态同步失败。" }, { status: 503, headers });
    return Response.json({ ok: true }, { headers });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    checkCatalogOrigin(request);
    const client = await createSupabaseServerClient();
    const result = await client.auth.signOut({ scope: "local" });
    if (result.error) return Response.json({ error: "退出失败，请重试。" }, { status: 503, headers });
    return Response.json({ ok: true }, { headers });
  } catch (error) {
    return authErrorResponse(error);
  }
}
