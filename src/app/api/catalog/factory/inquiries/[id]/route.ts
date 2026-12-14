import { NextResponse } from "next/server";
import { withCatalogAuth } from "@/lib/catalog/auth";
import {
  deleteCatalogInquiry,
  getCatalogInquiryById,
  updateCatalogInquiry,
} from "@/lib/catalog/catalogInquiryRepository";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withCatalogAuth(
  async (_request: Request, context: RouteContext) => {
    const { id } = await context.params;
    const inquiry = await getCatalogInquiryById(id);
    if (!inquiry) {
      return NextResponse.json({ error: "询盘记录不存在" }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    return { inquiry };
  },
  { defaultStatus: 500, fallbackError: "读取询盘失败", noStore: true },
);

export const PATCH = withCatalogAuth(
  async (request: Request, context: RouteContext) => {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const inquiry = await updateCatalogInquiry(id, {
      status: body?.status,
      linkedPiId: body?.linkedPiId,
      linkedOrderId: body?.linkedOrderId,
    });
    return { inquiry };
  },
  { defaultStatus: 500, fallbackError: "更新询盘状态失败" },
);

export const DELETE = withCatalogAuth(
  async (_request: Request, context: RouteContext) => {
    const { id } = await context.params;
    return deleteCatalogInquiry(id);
  },
  { defaultStatus: 500, fallbackError: "删除询盘失败" },
);
