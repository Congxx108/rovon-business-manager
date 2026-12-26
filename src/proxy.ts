import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { signVerifiedAuthHeader, VERIFIED_AUTH_HEADER, type VerifiedAuthUser } from "@/lib/auth-header";
import { catalogHref, catalogModule, loginDestination } from "@/lib/catalog/navigation";

const protectedPrefixes = [
  "/dashboard",
  "/orders",
  "/trade-documents",
  "/customers",
  "/samples",
  "/production",
  "/data-check",
  "/data-cleanup",
  "/settings",
  "/catalog",
];

function forwardPage(request: NextRequest, language: "en" | "zh-CN", verifiedUser?: VerifiedAuthUser | null) {
  const headers = new Headers(request.headers);
  headers.delete(VERIFIED_AUTH_HEADER);
  headers.set("x-rovon-page-language", language);
  if (verifiedUser) {
    const signed = signVerifiedAuthHeader(verifiedUser);
    if (signed) headers.set(VERIFIED_AUTH_HEADER, signed);
  }
  return NextResponse.next({ request: { headers } });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/c/")) {
    if (request.method === "HEAD") {
      return new NextResponse(null, {
        headers: {
          "Cache-Control": "private, no-store",
          "Content-Language": "en",
          "Content-Type": "text/html; charset=utf-8",
          "X-Robots-Tag": "noindex, nofollow",
        },
      });
    }
    return forwardPage(request, "en");
  }
  const isLogin = pathname === "/login";
  const isProtected = protectedPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

  if (!isLogin && !isProtected) return forwardPage(request, "zh-CN");

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    return isProtected ? NextResponse.redirect(new URL("/login", request.url)) : forwardPage(request, "zh-CN");
  }

  let cookiesFromSupabase: Array<{ name: string; value: string; options?: Parameters<NextResponse["cookies"]["set"]>[2] }> = [];
  const supabase = createServerClient(supabaseUrl, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        cookiesFromSupabase = cookiesToSet;
      },
    },
  });

  let verifiedUser: VerifiedAuthUser | null = null;
  const claimsRes = await supabase.auth.getClaims();
  const claims = claimsRes.data?.claims as
    | { sub?: string; email?: string; user_metadata?: { email_verified?: boolean } }
    | undefined;
  if (!claimsRes.error && claims?.sub) {
    verifiedUser = {
      id: claims.sub,
      email: typeof claims.email === "string" ? claims.email : "",
      email_confirmed_at: claims.user_metadata?.email_verified ? "1970-01-01T00:00:00.000Z" : null,
    };
  } else {
    const { data } = await supabase.auth.getUser();
    if (data.user) {
      verifiedUser = {
        id: data.user.id,
        email: data.user.email ?? "",
        email_confirmed_at: data.user.email_confirmed_at ?? null,
      };
    }
  }

  if (isLogin && verifiedUser) {
    return NextResponse.redirect(new URL(loginDestination(request.nextUrl.searchParams.get("next")), request.url));
  }

  if (isProtected && !verifiedUser) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname === "/catalog"
      ? catalogHref(catalogModule(request.nextUrl.searchParams.get("module")))
      : pathname);
    return NextResponse.redirect(loginUrl);
  }

  const response = forwardPage(request, "zh-CN", verifiedUser);
  cookiesFromSupabase.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
  return response;
}

export const config = {
  matcher: [
    "/",
    "/c/:token",
    "/login",
    "/dashboard/:path*",
    "/orders/:path*",
    "/trade-documents/:path*",
    "/customers/:path*",
    "/samples/:path*",
    "/production/:path*",
    "/data-check/:path*",
    "/data-cleanup/:path*",
    "/settings/:path*",
    "/catalog/:path*",
  ],
};
