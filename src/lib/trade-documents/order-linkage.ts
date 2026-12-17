import type { DocumentType } from "./model";

export type LinkedTradeDocSummary = {
  id: string;
  document_type: DocumentType;
  document_no: string;
  document_date: string;
  status: "draft" | "issued" | "void";
  current_version: number;
  order_id: string | null;
};

export type DocChainSlot = {
  type: DocumentType;
  label: string;
  shortLabel: string;
  primary: LinkedTradeDocSummary | null;
  all: LinkedTradeDocSummary[];
  createHref: string;
  inheritedFromNo: string | null;
  inheritedFromType: DocumentType | null;
};

export const DOC_SHORT_LABELS: Record<DocumentType, string> = {
  pi: "PI",
  ci: "CI",
  packing: "装箱单",
};

export const DOC_PILL_LABELS: Record<DocumentType, string> = {
  pi: "PI",
  ci: "CI",
  packing: "PL",
};

const STATUS_WEIGHT: Record<LinkedTradeDocSummary["status"], number> = {
  issued: 3,
  draft: 2,
  void: 1,
};

function pickPreferredDoc(docs: LinkedTradeDocSummary[]): LinkedTradeDocSummary | null {
  if (!docs.length) return null;
  return [...docs].sort((a, b) => {
    const sw = STATUS_WEIGHT[b.status] - STATUS_WEIGHT[a.status];
    if (sw !== 0) return sw;
    if (b.document_date !== a.document_date) return b.document_date.localeCompare(a.document_date);
    return b.current_version - a.current_version;
  })[0];
}

export function buildOrderDocChain(orderId: string, docs: LinkedTradeDocSummary[]): DocChainSlot[] {
  const byType: Record<DocumentType, LinkedTradeDocSummary[]> = {
    pi: [],
    ci: [],
    packing: [],
  };

  for (const doc of docs) {
    if (doc.document_type in byType) {
      byType[doc.document_type].push(doc);
    }
  }

  const primaryPi = pickPreferredDoc(byType.pi);
  const primaryCi = pickPreferredDoc(byType.ci);
  const primaryPacking = pickPreferredDoc(byType.packing);

  const activePi = primaryPi && primaryPi.status !== "void" ? primaryPi : null;
  const activeCi = primaryCi && primaryCi.status !== "void" ? primaryCi : null;

  const ciCreate = activePi
    ? {
        href: `/trade-documents/new?copy=${activePi.id}&type=ci&order=${orderId}`,
        inheritedFromNo: activePi.document_no,
        inheritedFromType: "pi" as DocumentType,
      }
    : {
        href: `/trade-documents/new?type=ci&order=${orderId}`,
        inheritedFromNo: null,
        inheritedFromType: null,
      };

  const packingCreate = activeCi
    ? {
        href: `/trade-documents/new?copy=${activeCi.id}&type=packing&order=${orderId}`,
        inheritedFromNo: activeCi.document_no,
        inheritedFromType: "ci" as DocumentType,
      }
    : activePi
      ? {
          href: `/trade-documents/new?copy=${activePi.id}&type=packing&order=${orderId}`,
          inheritedFromNo: activePi.document_no,
          inheritedFromType: "pi" as DocumentType,
        }
      : {
          href: `/trade-documents/new?type=packing&order=${orderId}`,
          inheritedFromNo: null,
          inheritedFromType: null,
        };

  return [
    {
      type: "pi",
      label: "PI 形式发票",
      shortLabel: "PI",
      primary: primaryPi,
      all: byType.pi,
      createHref: `/trade-documents/new?type=pi&order=${orderId}`,
      inheritedFromNo: null,
      inheritedFromType: null,
    },
    {
      type: "ci",
      label: "CI 商业发票",
      shortLabel: "CI",
      primary: primaryCi,
      all: byType.ci,
      createHref: ciCreate.href,
      inheritedFromNo: ciCreate.inheritedFromNo,
      inheritedFromType: ciCreate.inheritedFromType,
    },
    {
      type: "packing",
      label: "装箱单",
      shortLabel: "装箱单",
      primary: primaryPacking,
      all: byType.packing,
      createHref: packingCreate.href,
      inheritedFromNo: packingCreate.inheritedFromNo,
      inheritedFromType: packingCreate.inheritedFromType,
    },
  ];
}

export function tradeDocPdfHref(doc: Pick<LinkedTradeDocSummary, "id" | "status" | "current_version">, download = false) {
  const params = new URLSearchParams();
  if (doc.current_version > 0) {
    params.set("version", String(doc.current_version));
  }
  if (download) {
    params.set("download", "1");
  }
  const qs = params.toString();
  return `/api/trade-documents/${doc.id}/pdf${qs ? `?${qs}` : ""}`;
}
