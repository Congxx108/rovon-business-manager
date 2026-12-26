import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import {
  cachedAnalyticsSettings,
  cachedCatalogInquiries,
  cachedCatalogPresets,
  cachedCatalogShares,
  cachedFactoryOrder,
  cachedFactoryProducts,
  cachedFactorySettings,
  cachedPresetPublications,
  cachedTaxonomySettings,
} from "@/lib/catalog/cached-reads";
import { catalogEnabled } from "@/lib/catalog/dataSource";

export async function GET(request: Request) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();
  if (!catalogEnabled()) {
    return Response.json(
      { error: "产品手册尚未启用。" },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  const expectedUser = request.headers.get("x-catalog-user");
  if (expectedUser && user.id !== expectedUser) {
    return Response.json(
      { error: "请使用打开此工作台时的账号重新登录。" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const scope = new URL(request.url).searchParams.get("scope") || "core";

  try {
    if (scope === "shares") {
      const [presets, shares, publications, inquiries] = await Promise.all([
        cachedCatalogPresets(),
        cachedCatalogShares(),
        cachedPresetPublications(),
        cachedCatalogInquiries(80),
      ]);
      const publicationByPreset = new Map(
        publications.map((pub: { publishedPresetId?: string }) => [pub.publishedPresetId, pub]),
      );
      const presetsWithPublication = presets.map((preset: { id: string }) => ({
        ...preset,
        publication: publicationByPreset.get(preset.id) || null,
      }));
      return Response.json(
        { presets: presetsWithPublication, shares, inquiries },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const [products, rawSettings, taxonomy, order, analytics] = await Promise.all([
      cachedFactoryProducts("all"),
      cachedFactorySettings(),
      cachedTaxonomySettings(),
      cachedFactoryOrder(),
      cachedAnalyticsSettings(),
    ]);
    return Response.json(
      { products, rawSettings, taxonomy, order, analytics },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "加载产品手册数据失败，请重试。" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
