import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { catalogHref, catalogModule, loginDestination } from "@/lib/catalog/navigation";

const protectedPrefixes = [
  "/dashboard",
  "/orders",
  "/trade-documents",
  "/customers",
  "/data-check",
  "/data-cleanup",
  "/catalog",
];

function forwardPage(request: NextRequest, language: "en" | "zh-CN") {
  const headers = new Headers(request.headers);
  headers.set("x-rovon-page-language", language);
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

  let response = forwardPage(request, "zh-CN");
  const supabase = createServerClient(supabaseUrl, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = forwardPage(request, "zh-CN");
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data } = await supabase.auth.getUser();
  const user = data.user;

  if (isLogin && user) {
    return NextResponse.redirect(new URL(loginDestination(request.nextUrl.searchParams.get("next")), request.url));
  }

  if (isProtected && !user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname === "/catalog"
      ? catalogHref(catalogModule(request.nextUrl.searchParams.get("module")))
      : pathname);
    return NextResponse.redirect(loginUrl);
  }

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
    "/data-check/:path*",
    "/data-cleanup/:path*",
    "/catalog/:path*",
  ],
};
