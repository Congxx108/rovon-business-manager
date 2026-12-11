import { readFile } from "node:fs/promises";
import path from "node:path";
import { authErrorResponse, requireAuthorizedUser } from "@/lib/catalog/auth";
import { isSupabaseMode } from "@/lib/catalog/dataSource";

export async function GET(request: Request) {
  try {
    await requireAuthorizedUser(request);
  } catch (error) {
    return authErrorResponse(error);
  }
  const root = process.env.CATALOG_LOCAL_ROOT;
  const image = new URL(request.url).searchParams.get("path") ?? "";
  const match = /^\/(?:uploads|catalog-templates\/[a-z_]+)\/[a-z0-9][a-z0-9._-]*\.(jpe?g|png|webp)$/i.exec(image);
  if (!root || isSupabaseMode() || !match) return new Response(null, { status: 404 });
  try {
    const bytes = await readFile(path.join(root, "public", image));
    const extension = match[1].toLowerCase();
    const mime = extension === "jpg" ? "jpeg" : extension;
    return new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": "image/" + mime, "Cache-Control": "private, max-age=300" },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
