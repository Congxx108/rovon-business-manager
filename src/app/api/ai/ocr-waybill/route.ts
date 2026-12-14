import { NextResponse } from "next/server";
import sharp from "sharp";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { isWaybillOcrConfigured, recognizeWaybillImage } from "@/lib/ai-helpers";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { TRADE_BUCKET, UUID } from "@/lib/trade-documents/server";

export const runtime = "nodejs";

export async function GET() {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  return NextResponse.json({ configured: isWaybillOcrConfigured() });
}

export async function POST(request: Request) {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  if (!isWaybillOcrConfigured()) {
    return NextResponse.json(
      { error: "当前未配置视觉识别密钥（AI_OCR_API_KEY），请手动填写单号；底单图片仍可直接上传留档。" },
      { status: 503 },
    );
  }
  try {
    const ids = await request.json().catch(() => null);
    if (typeof ids?.orderId !== "string" || typeof ids?.attachmentId !== "string" ||
        !UUID.test(ids.orderId) || !UUID.test(ids.attachmentId)) {
      return NextResponse.json({ error: "请先上传底单图片留档" }, { status: 400 });
    }
    const supabase = getSupabaseAdminClient();
    const { data: file, error } = await supabase.from("order_attachments")
      .select("storage_path,mime_type").eq("id", ids.attachmentId).eq("order_id", ids.orderId).maybeSingle();
    if (error || !file || !file.mime_type.startsWith("image/") ||
        !file.storage_path.startsWith(`order-attachments/${ids.orderId}/`)) {
      return NextResponse.json({ error: "找不到已留档的底单图片" }, { status: 404 });
    }
    const source = await supabase.storage.from(TRADE_BUCKET).download(file.storage_path);
    if (source.error || !source.data) throw new Error("已留档的底单暂时无法读取");
    const normalized = await sharp(Buffer.from(await source.data.arrayBuffer()), { limitInputPixels: 40e6 })
      .rotate().flatten({ background: "#ffffff" })
      .resize(1400, 1400, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 }).toBuffer();
    const result = await recognizeWaybillImage(normalized, "image/jpeg");
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "底单识别失败，请手动输入。" },
      { status: 502 },
    );
  }
}
