import { tradeApi, readBody } from "@/lib/trade-documents/http";
import {
  isDocumentType,
  normalizeTradeData,
  safeFileName,
  validDate,
  type TradeDocument,
} from "@/lib/trade-documents/model";
import { generatePdf } from "@/lib/trade-documents/pdf-storage";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Pure read-only PDF preview endpoint.
 * Renders the current form state in memory without writing to the database
 * or allocating an official document number.
 */
export async function POST(request: Request) {
  return tradeApi(request, async () => {
    const body = await readBody(request);
    if (!isDocumentType(body.document_type)) throw new Error("单据类型不正确");
    const rawNo =
      typeof body.document_no === "string" ? body.document_no.trim() : "";
    if (rawNo.length > 100 || /[\r\n\u0000]/.test(rawNo))
      throw new Error("单据编号不正确");
    const documentDate = validDate(body.document_date, "单据日期");
    const draftData = normalizeTradeData(body.data);
    const nowIso = new Date().toISOString();
    const previewNo =
      rawNo || `${body.document_type.toUpperCase()}-DRAFT`;

    const transientDoc: TradeDocument = {
      id: "00000000-0000-4000-8000-000000000000",
      document_type: body.document_type,
      document_no: previewNo,
      document_date: documentDate,
      order_id: null,
      source_document_id: null,
      status: "draft",
      revision: 0,
      current_version: 0,
      data: draftData,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const bytes = await generatePdf(transientDoc);
    let offset = 0;
    const stream = new ReadableStream({
      pull(controller) {
        const chunk = bytes.subarray(offset, offset + 64 * 1024);
        controller.enqueue(chunk);
        offset += chunk.length;
        if (offset === bytes.length) controller.close();
      },
    });
    const filename = safeFileName(previewNo, body.document_type);
    return new Response(stream, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${filename}"`,
      },
    });
  });
}
