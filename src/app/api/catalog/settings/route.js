import { normalizeCatalogKey, readSettings, writeSettings } from "@/lib/catalog/settingsRepository";
import { authErrorResponse, requireAuthorizedUser } from "@/lib/catalog/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request) {
  try {
    await requireAuthorizedUser(request);
    const settings = await readSettings(getCatalogKeyFromRequest(request));
    return Response.json(settings);
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function PUT(request) {
  try {
    await requireAuthorizedUser(request);
  } catch (error) {
    return authErrorResponse(error);
  }

  const body = await request.json();
  const exchangeRate = Number(body.exchangeRate);
  let catalogKey;
  try { catalogKey = normalizeCatalogKey(body.catalogKey || getCatalogKeyFromRequest(request)); } catch (error) { return Response.json({ error: error.message }, { status: error.status || 400 }); }

  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
    return Response.json({ error: "汇率必须大于 0。" }, { status: 400 });
  }

  const settings = await writeSettings(body, catalogKey);
  return Response.json(settings);
}

function getCatalogKeyFromRequest(request) {
  const url = new URL(request.url);
  return normalizeCatalogKey(url.searchParams.get("catalogKey"));
}
