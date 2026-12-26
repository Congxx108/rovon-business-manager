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
  const task = q.get("task");
  const version = q.get("version");
  const allowOem = q.get("allowOem") === "1";
  const db = getSupabaseAdminClient();
  if (issue && version) return new Response("历史版本只读", { status: 400 });

  let sheet: Sheet | null = null;
  let usedV2Inspection = false;

  if (version) {
    const { data, error } = await db
      .from("production_task_versions")
      .select("sheet:snapshot")
      .eq("task_id", task)
      .eq("version", version)
      .single();
    if (error || !data?.sheet) return new Response("未找到生产单", { status: 404 });
    sheet = data.sheet as Sheet;
  } else {
    const inspRes = await db
      .from("production_sheet_inspection")
      .select("raw_sheet,hard_blocks,soft_matches")
      .eq("id", task)
      .single();

    if (!inspRes.error && inspRes.data) {
      usedV2Inspection = true;
      const hardBlocks = Array.isArray(inspRes.data.hard_blocks) ? (inspRes.data.hard_blocks as string[]) : [];
      const softMatches = Array.isArray(inspRes.data.soft_matches) ? (inspRes.data.soft_matches as string[]) : [];
      if (hardBlocks.length > 0) {
        return Response.json(
          {
            error: `生产资料含疑似价格或联系方式（${hardBlocks.join("、")}），禁止下发给工厂，请清除后重试。`,
            hardBlocks,
            softMatches,
          },
          { status: 422 },
        );
      }
      if (softMatches.length > 0 && !allowOem) {
        return Response.json(
          {
            error: `检测到工艺/款式文本包含与客户名或国家相同的词条（${softMatches.join("、")}）。如为客户自有 OEM Logo 印制，请勾选「确认允许 OEM 品牌标」后继续，或填入专用「OEM 品牌标」栏。`,
            hardBlocks: [],
            softMatches,
            canAllowOem: true,
          },
          { status: 422 },
        );
      }
      sheet = inspRes.data.raw_sheet as Sheet;
    } else {
      // Graceful degradation if migration 20261226060000 not yet applied
      const { data, error } = await db.from("production_sheets").select("sheet").eq("id", task).single();
      if (error || !data) return new Response("未找到生产单", { status: 404 });
      if (!data.sheet) {
        return Response.json(
          { error: "生产资料含疑似客户信息或价格，请检查款式描述和工艺字段。" },
          { status: 422 },
        );
      }
      sheet = data.sheet as Sheet;
    }
  }

  if (!sheet) return new Response("未找到生产单", { status: 404 });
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
      const result = usedV2Inspection
        ? await db.rpc("issue_production_sheet_v2", {
            p_task: task,
            p_sheet: sheet,
            p_actor: user.email || user.id,
            p_allow_oem_override: allowOem,
          })
        : await db.rpc("issue_production_sheet", {
            p_task: task,
            p_sheet: sheet,
            p_actor: user.email || user.id,
          });
      if (result.error) return Response.json({ error: result.error.message }, { status: 409 });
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
    return Response.json({ error: "生成失败，请检查款图、工艺图与字体资源。" }, { status: 422 });
  }
}

export const GET = (request: Request) => serve(request, false);
export const POST = (request: Request) => serve(request, true);
