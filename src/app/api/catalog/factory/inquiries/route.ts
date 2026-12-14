import { withCatalogAuth } from "@/lib/catalog/auth";
import { listCatalogInquiries } from "@/lib/catalog/catalogInquiryRepository";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = withCatalogAuth(
  async (request: Request) => {
    const url = new URL(request.url);
    const status = url.searchParams.get("status") || "";
    const search = url.searchParams.get("search") || "";
    const limit = Number(url.searchParams.get("limit") || 80);
    const inquiries = await listCatalogInquiries({ status, search, limit });
    return { inquiries };
  },
  { defaultStatus: 500, fallbackError: "加载展厅询盘失败", noStore: true },
);
