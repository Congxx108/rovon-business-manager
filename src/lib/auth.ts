import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { VERIFIED_AUTH_HEADER, verifyAuthHeader } from "@/lib/auth-header";
import { createSupabaseServerClient, isSupabaseAuthConfigured } from "@/lib/supabase/server";

export const getCurrentUser = cache(async () => {
  if (!isSupabaseAuthConfigured()) return null;

  // Fast path: reuse HMAC-verified identity from proxy.ts (0ms, zero extra GoTrue RTT).
  try {
    const reqHeaders = await headers();
    const verified = verifyAuthHeader(reqHeaders.get(VERIFIED_AUTH_HEADER));
    if (verified && verified.email_confirmed_at) {
      return verified;
    }
  } catch {
    // Fallback when headers() is unavailable outside request scope.
  }

  const supabase = await createSupabaseServerClient();
  const claimsRes = await supabase.auth.getClaims();
  const claims = claimsRes.data?.claims as
    | { sub?: string; email?: string; user_metadata?: { email_verified?: boolean } }
    | undefined;
  if (!claimsRes.error && claims?.sub && claims.user_metadata?.email_verified) {
    return {
      id: claims.sub,
      email: typeof claims.email === "string" ? claims.email : "",
      email_confirmed_at: "1970-01-01T00:00:00.000Z",
    };
  }

  const { data, error } = await supabase.auth.getUser();
  if (error) return null;
  return data.user;
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireApiUser() {
  return getCurrentUser();
}

export function unauthorizedApiResponse() {
  return NextResponse.json(
    { error: "登录已失效，请重新登录。" },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}
