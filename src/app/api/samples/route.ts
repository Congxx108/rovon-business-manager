import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { normalizeCatalogChoice } from "@/lib/catalog/sales-selection";
import { catalogSnapshots } from "@/lib/catalog/sales-selection-server";
import { invalidateDataTags } from "@/lib/cache-tags";
import { hongKongToday } from "@/lib/followups";
import { readSampleClientDataset } from "@/lib/sample-server";
import { revalidatePath } from "next/cache";

const bucket = "trade-document-files";

export async function GET(request: Request) {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  const query = new URL(request.url).searchParams;
  if (query.get("mode") === "list") {
    try {
      const dataset = await readSampleClientDataset();
      if (!dataset) {
        return Response.json({ error: "样品管理尚未启用" }, { status: 404 });
      }
      return Response.json(
        { ...dataset, today: hongKongToday() },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    } catch (error) {
      return Response.json(
        { error: (error as Error).message || "读取样品列表失败" },
        { status: 500, headers: { "Cache-Control": "private, no-store" } },
      );
    }
  }
  const client = getSupabaseAdminClient();
  const { data } = await client
    .from("sample_revisions")
    .select("attachments,sample_id")
    .eq("id", query.get("revision"))
    .single();
  const path = data?.attachments[Number(query.get("file"))];
  if (!path?.startsWith("sample-attachments/" + data?.sample_id + "/"))
    return new Response(null, { status: 404 });
  const signed = await client.storage.from(bucket).createSignedUrl(path, 60, { download: true });
  if (!signed.data) return new Response(null, { status: 404 });
  return new Response(null, {
    status: 302,
    headers: { Location: signed.data.signedUrl, "Cache-Control": "private, no-store" },
  });
}

async function attach(revision: string, file: File) {
  const db = getSupabaseAdminClient();
  const { data } = await db
    .from("sample_revisions")
    .select("sample_id,attachments")
    .eq("id", revision)
    .single();
  if (
    !data ||
    !file.size ||
    file.size > 4_000_000 ||
    !["image/jpeg", "image/png", "application/pdf"].includes(file.type)
  )
    throw new Error("请选择 4 MB 以内的 JPG、PNG 或 PDF");
  const path =
    "sample-attachments/" +
    data.sample_id +
    "/" +
    crypto.randomUUID() +
    "-" +
    file.name.replace(/[^a-z0-9_.-]/gi, "_");
  const storage = db.storage.from(bucket);
  const upload = await storage.upload(path, file);
  if (upload.error) throw upload.error;
  const updated = await db
    .from("sample_revisions")
    .update({ attachments: [...data.attachments, path] })
    .eq("id", revision)
    .eq("attachments", JSON.stringify(data.attachments))
    .select("id")
    .single();
  if (updated.error) {
    await storage.remove([path]);
    throw new Error("附件列表已更改，请刷新后重试");
  }
}

export async function POST(request: Request) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();
  const db = getSupabaseAdminClient();
  try {
    const form = await request.formData();
    const p: Record<string, string | null> = Object.fromEntries(
      [...form].map(([k, v]) => [k, typeof v === "string" ? v.trim() || null : null]),
    );
    let id = p.id;
    switch (p.action) {
      case "save": {
        const choice = p.catalog_snapshot ? normalizeCatalogChoice(JSON.parse(p.catalog_snapshot)) : null;
        const previous =
          choice && id
            ? (
                await db
                  .from("customer_samples")
                  .select("catalog_snapshot")
                  .eq("id", id)
                  .eq("customer_id", p.customer_id)
                  .single()
              ).data
            : null;
        const [snapshot] = await catalogSnapshots([choice], [previous?.catalog_snapshot ?? null]);
        const result = await db.rpc("save_sample_revision", { p: { ...p, catalog_snapshot: snapshot } });
        if (result.error) throw result.error;
        id = result.data;
        break;
      }
      case "credit": {
        if (!p.amount_rmb || !/^\d+(\.\d{1,2})?$/.test(p.amount_rmb))
          throw new Error("请填写金额，最多两位小数");
        const { error } = await db.from("sample_credits").insert({
          id: p.request_id,
          sample_id: id,
          customer_id: p.customer_id,
          entry_type: p.entry_type,
          amount_rmb: p.amount_rmb,
          target_order_id: p.target_order_id,
          reversal_of: p.reversal_of,
          currency: p.currency || "RMB",
          foreign_amount: p.foreign_amount,
          recorded_by: user.email || user.id,
          remark: p.remark,
        });
        if (error) throw error;
        break;
      }
      case "upload":
        await attach(p.revision!, form.get("file") as File);
        break;
      default:
        throw new Error("操作无效");
    }
    invalidateDataTags("samples", "customers", "orders");
    for (const path of ["/dashboard", "/samples", "/customers", "/orders"]) revalidatePath(path);
    return Response.json({ id });
  } catch (e) {
    return Response.json({ error: (e as Error).message || "保存失败" }, { status: 400 });
  }
}
