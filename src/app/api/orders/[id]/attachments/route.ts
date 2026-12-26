import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";
import { TRADE_BUCKET } from "@/lib/trade-documents/server";
import { ATTACHMENT_MIME_TYPES, MAX_ATTACHMENT_BYTES } from "@/lib/order-attachment-upload";

export const runtime = "nodejs";

const ALLOWED_CATEGORIES = new Set(["水单凭证", "物流底单", "交仓回执", "装船回执", "装箱实拍", "定制确认图", "产前样确认图", "大货验货图", "返工问题图", "生产工艺图", "其他凭证"]);
const STAGING_BUCKET = "order-attachment-staging";
const UUID_RE = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function isMissingTableError(message: string) {
  return /order_attachments/i.test(message) && /does not exist|schema cache|Could not find/i.test(message);
}

function sanitizeFilename(name: string) {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").slice(0, 120) || "attachment";
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  const { id: orderId } = await context.params;
  if (!UUID_RE.test(orderId)) {
    return NextResponse.json({ error: "订单标识无效" }, { status: 400 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ attachments: [], tableMissing: false });
  }

  const supabase = getSupabaseAdminClient();
  const url = new URL(request.url);
  const viewId = url.searchParams.get("view");

  if (viewId) {
    if (!UUID_RE.test(viewId)) {
      return NextResponse.json({ error: "附件标识无效" }, { status: 400 });
    }
    const { data: row, error } = await supabase
      .from("order_attachments")
      .select("id,storage_path,file_name")
      .eq("id", viewId)
      .eq("order_id", orderId)
      .maybeSingle();
    if (error || !row) {
      return NextResponse.json({ error: "附件不存在" }, { status: 404 });
    }
    const expectedPrefix = `order-attachments/${orderId}/`;
    if (!String(row.storage_path).startsWith(expectedPrefix)) {
      return NextResponse.json({ error: "附件路径校验失败" }, { status: 403 });
    }
    const download = url.searchParams.get("download") === "1";
    const { data: signed, error: signErr } = await supabase.storage
      .from(TRADE_BUCKET)
      .createSignedUrl(row.storage_path, 300, download ? { download: row.file_name } : undefined);
    if (signErr || !signed?.signedUrl) {
      return NextResponse.json({ error: "无法生成附件访问链接" }, { status: 500 });
    }
    return NextResponse.redirect(signed.signedUrl, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const { data, error } = await supabase
    .from("order_attachments")
    .select("*")
    .eq("order_id", orderId)
    .order("created_at", { ascending: false })
    .limit(60);

  if (error) {
    if (isMissingTableError(error.message)) {
      return NextResponse.json({ attachments: [], tableMissing: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ attachments: data ?? [], tableMissing: false });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();
  const { id: orderId } = await context.params;
  if (!UUID_RE.test(orderId)) {
    return NextResponse.json({ error: "订单标识无效" }, { status: 400 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "未配置数据库" }, { status: 503 });
  }

  const supabase = getSupabaseAdminClient();
  const fromStorage = request.headers.get("content-type")?.includes("application/json");
  const form = fromStorage ? null : await request.formData().catch(() => null);
  const input = fromStorage ? await request.json().catch(() => null) : null;
  if (!form && !input) return NextResponse.json({ error: "上传数据无效" }, { status: 400 });
  const bucket = supabase.storage.from(STAGING_BUCKET);
  const stagingPrefix = `${orderId}/${user.id}`;
  if (fromStorage && input.action === "prepare") {
    if (!Number.isSafeInteger(input.size) || input.size < 16 || input.size > MAX_ATTACHMENT_BYTES ||
        !ATTACHMENT_MIME_TYPES.some(type => type === input.mime)) {
      return NextResponse.json({ error: "请选择不超过 8 MB 的 JPG、PNG、WebP 或 PDF" }, { status: 400 });
    }
    const { data: order, error } = await supabase.from("orders").select("id").eq("id", orderId).maybeSingle();
    if (error || !order) return NextResponse.json({ error: "订单不存在或暂时无法读取" }, { status: 404 });
    const uploadId = randomUUID();
    const { data: signed, error: signError } = await bucket.createSignedUploadUrl(`${stagingPrefix}/${uploadId}`, { upsert: false });
    if (signError || !signed) return NextResponse.json({ error: "无法创建上传链接，请核对附件暂存桶迁移" }, { status: 503 });
    return NextResponse.json({ uploadId, url: signed.signedUrl });
  }

  const uploadId = input?.uploadId;
  if (fromStorage && (input.action !== "finalize" || typeof uploadId !== "string" || !UUID_RE.test(uploadId))) {
    return NextResponse.json({ error: "上传编号无效" }, { status: 400 });
  }
  const id = fromStorage ? uploadId as string : randomUUID();
  const stagingPath = fromStorage ? `${stagingPrefix}/${id}` : null;
  let original: Blob | string | null | undefined = form?.get("file");
  if (stagingPath) {
    const { data: existing } = await supabase.from("order_attachments").select("*").eq("id", id).eq("order_id", orderId).maybeSingle();
    if (existing) return NextResponse.json({ attachment: existing });
    const downloaded = await bucket.download(stagingPath);
    if (downloaded.error || !downloaded.data) return NextResponse.json({ error: "找不到刚上传的附件，请重试" }, { status: 404 });
    original = downloaded.data;
  }
  const rawCategory = String(input?.category ?? form?.get("category") ?? "").trim();
  const category = ALLOWED_CATEGORIES.has(rawCategory) ? rawCategory : "其他凭证";
  const note = String(input?.note ?? form?.get("note") ?? "").trim().slice(0, 300) || null;
  const fileName = sanitizeFilename(original instanceof File ? original.name : String(input?.fileName ?? ""));

  if (!(original instanceof Blob) || original.size < 16 || original.size > MAX_ATTACHMENT_BYTES) {
    if (stagingPath) await bucket.remove([stagingPath]);
    return NextResponse.json({ error: "请上传不超过 8 MB 的图片或 PDF 文件" }, { status: 400 });
  }

  const rawBytes = new Uint8Array(await original.arrayBuffer());
  const isPng = rawBytes[0] === 137 && rawBytes[1] === 80 && rawBytes[2] === 78 && rawBytes[3] === 71;
  const isJpg = rawBytes[0] === 255 && rawBytes[1] === 216 && rawBytes[2] === 255;
  const isWebp =
    rawBytes[0] === 82 &&
    rawBytes[1] === 73 &&
    rawBytes[2] === 70 &&
    rawBytes[3] === 70 &&
    rawBytes[8] === 87 &&
    rawBytes[9] === 69 &&
    rawBytes[10] === 66 &&
    rawBytes[11] === 80;
  const isPdf =
    rawBytes[0] === 37 &&
    rawBytes[1] === 80 &&
    rawBytes[2] === 68 &&
    rawBytes[3] === 70;

  if (!isPng && !isJpg && !isWebp && !isPdf) {
    if (stagingPath) await bucket.remove([stagingPath]);
    return NextResponse.json({ error: "仅支持 PNG、JPEG、WebP 图片或 PDF 文件" }, { status: 400 });
  }

  let uploadBuffer: Uint8Array = rawBytes;
  let mimeType = isPdf ? "application/pdf" : isPng ? "image/png" : isWebp ? "image/webp" : "image/jpeg";
  let ext = isPdf ? "pdf" : "jpg";

  if (!isPdf) {
    const image = await sharp(rawBytes, { limitInputPixels: 40e6 })
      .rotate()
      .flatten({ background: "#ffffff" })
      .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 86 })
      .toBuffer().catch(() => null);
    if (!image) {
      if (stagingPath) await bucket.remove([stagingPath]);
      return NextResponse.json({ error: "图片无法读取，请检查文件格式或尺寸" }, { status: 400 });
    }
    uploadBuffer = image;
    mimeType = "image/jpeg";
    ext = "jpg";
  }

  const storagePath = `order-attachments/${orderId}/${id}.${ext}`;
  const { error: uploadErr } = await supabase.storage
    .from(TRADE_BUCKET)
    .upload(storagePath, uploadBuffer, {
      contentType: mimeType,
      upsert: Boolean(stagingPath),
    });
  if (uploadErr) {
    return NextResponse.json({ error: `附件上传失败：${uploadErr.message}` }, { status: 500 });
  }

  const { data: inserted, error: insertErr } = await supabase
    .from("order_attachments")
    .upsert({
      id,
      order_id: orderId,
      category,
      file_name: fileName,
      storage_path: storagePath,
      mime_type: mimeType,
      file_size: uploadBuffer.byteLength,
      note,
      uploaded_by: user.email ?? null,
    }, { onConflict: "id" })
    .select("*")
    .single();

  if (insertErr) {
    if (!stagingPath) await supabase.storage.from(TRADE_BUCKET).remove([storagePath]).catch(() => {});
    if (isMissingTableError(insertErr.message)) {
      return NextResponse.json(
        { error: "数据库尚未应用订单附件迁移（order_attachments），请先在 Supabase 执行 20261212140000_order_attachments.sql。" },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: `附件记录保存失败：${insertErr.message}` }, { status: 500 });
  }

  if (stagingPath) await bucket.remove([stagingPath]);
  return NextResponse.json({ attachment: inserted }, { status: 201 });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  const { id: orderId } = await context.params;
  const attachmentId = new URL(request.url).searchParams.get("attachmentId") ?? "";
  if (!UUID_RE.test(orderId) || !UUID_RE.test(attachmentId)) {
    return NextResponse.json({ error: "参数无效" }, { status: 400 });
  }
  const supabase = getSupabaseAdminClient();
  const { data: existing, error: readErr } = await supabase
    .from("order_attachments")
    .select("id,storage_path")
    .eq("id", attachmentId)
    .eq("order_id", orderId)
    .maybeSingle();
  if (readErr || !existing) {
    return NextResponse.json({ error: "附件不存在" }, { status: 404 });
  }

  const { error: delErr } = await supabase
    .from("order_attachments")
    .delete()
    .eq("id", attachmentId)
    .eq("order_id", orderId);
  if (delErr) {
    if (delErr.code === "23503") return NextResponse.json({ error: "该底单已被发货批次引用，请保留原始凭证。" }, { status: 409 });
    return NextResponse.json({ error: delErr.message }, { status: 500 });
  }

  if (String(existing.storage_path).startsWith(`order-attachments/${orderId}/`)) {
    await supabase.storage.from(TRADE_BUCKET).remove([existing.storage_path]).catch(() => {});
  }
  return NextResponse.json({ ok: true });
}
