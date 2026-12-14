import { NextResponse } from "next/server";
import { requireAuthorizedUser } from "@/lib/catalog/auth";
import { listCatalogInquiries } from "@/lib/catalog/catalogInquiryRepository";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await requireAuthorizedUser(request);
  } catch (err) {
    const status = typeof (err as { status?: number })?.status === "number" ? (err as { status: number }).status : 401;
    return NextResponse.json({ error: err instanceof Error ? err.message : "未授权" }, { status });
  }

  try {
    const url = new URL(request.url);
    const status = url.searchParams.get("status") || "";
    const search = url.searchParams.get("search") || "";
    const limit = Number(url.searchParams.get("limit") || 80);
    const inquiries = await listCatalogInquiries({ status, search, limit });
    return NextResponse.json({ inquiries }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "加载展厅询盘失败" },
      { status: 500 },
    );
  }
}
