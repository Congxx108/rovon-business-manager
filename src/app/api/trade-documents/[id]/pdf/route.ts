import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { tradeApi } from "@/lib/trade-documents/http";
import { safeFileName } from "@/lib/trade-documents/model";
import { generatePdf } from "@/lib/trade-documents/pdf-storage";
import {
  readDocument,
  readVersions,
  TRADE_BUCKET,
} from "@/lib/trade-documents/server";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return tradeApi(request, async () => {
    const { id } = await params,
      doc = await readDocument(id),
      url = new URL(request.url);
    const version = url.searchParams.get("version");
    const download = url.searchParams.get("download") === "1";
    const headers = { "Cache-Control": "private, no-store" };
    if (!version && doc.status === "void" && doc.current_version === 0) {
      throw new Error("该作废草稿未曾出具正式版本，无法导出 PDF");
    }
    if (!version && doc.status === "draft") {
      const bytes = await generatePdf(doc);
      let offset = 0;
      const stream = new ReadableStream({
        pull(controller) {
          const chunk = bytes.subarray(offset, offset + 64 * 1024);
          controller.enqueue(chunk);
          offset += chunk.length;
          if (offset === bytes.length) controller.close();
        },
      });
      const filename = safeFileName(doc.document_no, doc.document_type);
      return new Response(stream, {
        headers: {
          ...headers,
          "Content-Type": "application/pdf",
          "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
        },
      });
    }

    const versions = await readVersions(id, version ? Number(version) : doc.current_version);
    const selected = versions.find(
      (v) => v.version === (version ? Number(version) : doc.current_version),
    );
    if (!selected) throw new Error("该历史版本不存在");
    const { data, error } = await getSupabaseAdminClient().storage
      .from(TRADE_BUCKET)
      .createSignedUrl(
        selected.pdf_path,
        300,
        download
          ? { download: safeFileName(selected.document_no, selected.document_type) }
          : undefined,
      );
    if (error) throw new Error(`PDF读取失败：${error.message}`);
    return NextResponse.redirect(data.signedUrl, { headers });
  });
}
