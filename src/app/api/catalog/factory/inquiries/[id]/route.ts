import { NextResponse } from "next/server";
import { requireAuthorizedUser } from "@/lib/catalog/auth";
import {
  deleteCatalogInquiry,
  getCatalogInquiryById,
  updateCatalogInquiry,
} from "@/lib/catalog/catalogInquiryRepository";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireAuthorizedUser(request);
  } catch (err) {
    const status = typeof (err as { status?: number })?.status === "number" ? (err as { status: number }).status : 401;
    return NextResponse.json({ error: err instanceof Error ? err.message : "未授权" }, { status });
  }
  try {
    const { id } = await context.params;
    const inquiry = await getCatalogInquiryById(id);
    if (!inquiry) return NextResponse.json({ error: "询盘记录不存在" }, { status: 404 });
    return NextResponse.json({ inquiry }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const status = typeof (err as { status?: number })?.status === "number" ? (err as { status: number }).status : 500;
    return NextResponse.json({ error: err instanceof Error ? err.message : "读取询盘失败" }, { status });
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireAuthorizedUser(request);
  } catch (err) {
    const status = typeof (err as { status?: number })?.status === "number" ? (err as { status: number }).status : 401;
    return NextResponse.json({ error: err instanceof Error ? err.message : "未授权" }, { status });
  }
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const inquiry = await updateCatalogInquiry(id, {
      status: body?.status,
      linkedPiId: body?.linkedPiId,
      linkedOrderId: body?.linkedOrderId,
    });
    return NextResponse.json({ inquiry });
  } catch (err) {
    const status = typeof (err as { status?: number })?.status === "number" ? (err as { status: number }).status : 500;
    return NextResponse.json({ error: err instanceof Error ? err.message : "更新询盘状态失败" }, { status });
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireAuthorizedUser(request);
  } catch (err) {
    const status = typeof (err as { status?: number })?.status === "number" ? (err as { status: number }).status : 401;
    return NextResponse.json({ error: err instanceof Error ? err.message : "未授权" }, { status });
  }
  try {
    const { id } = await context.params;
    const result = await deleteCatalogInquiry(id);
    return NextResponse.json(result);
  } catch (err) {
    const status = typeof (err as { status?: number })?.status === "number" ? (err as { status: number }).status : 500;
    return NextResponse.json({ error: err instanceof Error ? err.message : "删除询盘失败" }, { status });
  }
}
