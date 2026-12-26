import sharp from "sharp";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { invalidateDataTags } from "@/lib/cache-tags";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { readFactoryImageVariant } from "@/lib/catalog/factoryRepository";
import { productionPdf, type Sheet } from "@/lib/production/pdf";

export const runtime = "nodejs";
export const maxDuration = 60;
async function serve(request: Request, issue: boolean) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();
  const q = new URL(request.url).searchParams;
  const task = q.get("task"),
    version = q.get("version");
  const db = getSupabaseAdminClient();
  if (issue && version) return new Response("历史版本只读", { status: 400 });
  const { data, error } = version
    ? await db
        .from("production_task_versions")
        .select("sheet:snapshot")
        .eq("task_id", task)
        .eq("version", version)
        .single()
    : await db.from("production_sheets").select("sheet").eq("id", task).single();
  if (error || !data) return new Response("未找到生产单", { status: 404 });
  if (!data.sheet)
    return new Response("生产资料含疑似客户信息或价格，请检查款式描述和工艺字段。", { status: 422 });
  const sheet = data.sheet as Sheet;
  const preview = !version && !issue;
  try {
    const bytes = await productionPdf(sheet, preview, async (key, drawing) => {
      if (!drawing) return readFactoryImageVariant(key, "thumb");
      const file = await db.storage.from("trade-document-files").download(key);
      if (!file.data) throw Error("missing drawing");
      return sharp(Buffer.from(await file.data.arrayBuffer()))
        .rotate()
        .flatten({ background: "white" })
        .resize({ width: 1400, height: 1600, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 86 })
        .toBuffer();
    });
    if (issue) {
      const result = await db.rpc("issue_production_sheet", {
        p_task: task,
        p_sheet: sheet,
        p_actor: user.email || user.id,
      });
      if (result.error) return new Response(result.error.message, { status: 409 });
      invalidateDataTags("production");
    }
    const name = sheet.task + "-" + (preview ? "preview" : "V" + sheet.version) + ".pdf";
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "private, no-store",
        "X-Sheet-Name": name,
        "Content-Disposition": (issue ? "attachment" : "inline") + "; filename=" + name,
      },
    });
  } catch {
    return new Response("生成失败，请检查款图、工艺图与字体资源。", { status: 422 });
  }
}
export const GET = (request: Request) => serve(request, false);
export const POST = (request: Request) => serve(request, true);
