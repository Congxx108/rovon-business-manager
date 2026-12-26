"use client";

import type { ReactNode } from "react";
import {
  lineAmount,
  packingTotals,
  totals,
  type DocumentType,
  type PackingGroup,
  type TradeData,
} from "@/lib/trade-documents/model";

export type PreviewSectionId =
  | "meta"
  | "seller"
  | "buyer"
  | "terms_bar"
  | "items"
  | "packing"
  | "bank"
  | "clauses";

const DOC_TITLE: Record<DocumentType, string> = {
  pi: "PROFORMA INVOICE",
  ci: "COMMERCIAL INVOICE",
  packing: "PACKING LIST",
};

function fmtMoney(raw: string) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function safeLineAmount(item: TradeData["items"][number]) {
  if (!item.quantity && !item.unit_price) return "";
  try {
    return lineAmount(item);
  } catch {
    return "";
  }
}

function ClickZone({
  section,
  label,
  active,
  onFocus,
  className = "",
  children,
}: {
  section: PreviewSectionId;
  label: string;
  active?: boolean;
  onFocus?: (section: PreviewSectionId) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={onFocus ? "button" : undefined}
      tabIndex={onFocus ? 0 : undefined}
      onClick={() => onFocus?.(section)}
      onKeyDown={(e) => {
        if (onFocus && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onFocus(section);
        }
      }}
      className={`group/zone relative rounded-[3px] transition ${
        onFocus
          ? "cursor-pointer hover:ring-1 hover:ring-blue-500/50 hover:ring-offset-1"
          : ""
      } ${active ? "ring-2 ring-blue-600/60 ring-offset-1" : ""} ${className}`}
    >
      {onFocus ? (
        <span className="pointer-events-none absolute -top-2 right-1 z-10 hidden rounded bg-[#1f42a6] px-1.5 py-0.5 text-[9px] font-medium text-white shadow-xs group-hover/zone:inline-block">
          {label}
        </span>
      ) : null}
      {children}
    </div>
  );
}

export function TradeDocumentLivePreview({
  type,
  documentNo,
  documentDate,
  status,
  data,
  activeSection,
  onFocusSection,
}: {
  type: DocumentType;
  documentNo: string;
  documentDate: string;
  status: "draft" | "issued" | "void";
  data: TradeData;
  activeSection?: PreviewSectionId | null;
  onFocusSection?: (section: PreviewSectionId) => void;
}) {
  let summary: ReturnType<typeof totals> | null = null;
  try {
    summary = totals(data);
  } catch {
    summary = null;
  }

  const displaySellerBrand = data.seller.name.replace(/\(Yiwu surong\)/i, "").trim();
  const displayNo = documentNo.trim() || `${type.toUpperCase()}-自动生成`;

  if (type === "packing") {
    return (
      <PackingListSheet
        documentNo={displayNo}
        documentDate={documentDate}
        status={status}
        data={data}
        summary={summary}
        displaySellerBrand={displaySellerBrand}
        activeSection={activeSection}
        onFocusSection={onFocusSection}
      />
    );
  }

  const feeNum = Number(data.fee || 0);
  const minVisualRows = type === "pi" ? 4 : 2;
  const blankPadCount = Math.max(0, minVisualRows - data.items.length);

  return (
    <div className="relative mx-auto w-full max-w-[780px] select-none bg-white px-5 py-5 text-[#111827] shadow-[0_6px_28px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/90 sm:px-7 sm:py-6">
      {status === "void" ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <span className="-rotate-24 rounded-xl border-4 border-rose-500/35 px-6 py-2 text-4xl font-black tracking-[0.25em] text-rose-500/25">
            VOID
          </span>
        </div>
      ) : null}

      {/* Header: ROVON Logo + Title + Document Meta */}
      <ClickZone
        section="meta"
        label="点击编辑单据头"
        active={activeSection === "meta"}
        onFocus={onFocusSection}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <img
              src="/trade-rovon-logo.png"
              alt="ROVON"
              className="h-12 w-auto object-contain"
            />
            <div className="mt-1.5 text-[10px] font-semibold tracking-tight text-slate-700">
              {displaySellerBrand || "ROVON GLOBAL Bag Manufacturing Co., Ltd."}
            </div>
          </div>

          <div className="shrink-0 text-right">
            <h1 className="text-[19px] font-extrabold tracking-tight text-[#2448aa] sm:text-[21px]">
              {DOC_TITLE[type]}
            </h1>
            <div className="mt-1.5 space-y-0.5 text-[10px] leading-4 text-slate-700 tabular-nums">
              <div className="font-semibold text-slate-900">No. {displayNo}</div>
              <div>Date: {documentDate || "—"}</div>
              {type === "pi" && data.valid_until ? (
                <div>Valid Until: {data.valid_until}</div>
              ) : null}
            </div>
          </div>
        </div>
      </ClickZone>

      {/* Signature Royal Blue Divider Bar */}
      <div className="my-3 h-[4px] w-full bg-[#1f42a6]" />

      {/* FROM / TO Two-Column Box */}
      <div className="grid grid-cols-2 border border-slate-200/80 bg-[#f6f8fc]">
        <ClickZone
          section="seller"
          label="编辑卖方抬头"
          active={activeSection === "seller"}
          onFocus={onFocusSection}
          className="border-r border-slate-200/80 px-2.5 py-2"
        >
          <div className="text-[9px] font-bold uppercase tracking-wider text-[#2448aa]">
            FROM
          </div>
          <div className="mt-1 space-y-0.5 text-[10px] leading-[1.38] text-slate-800">
            <div className="font-semibold text-slate-950">
              {data.seller.name || <span className="text-slate-300">未填卖方公司名</span>}
            </div>
            <div className="whitespace-pre-line text-slate-600">
              {data.seller.address || <span className="text-slate-300">卖方地址</span>}
            </div>
            <div>{data.seller.contact}</div>
            <div className="text-slate-600">{data.seller.phone}</div>
          </div>
        </ClickZone>

        <ClickZone
          section="buyer"
          label="编辑买方资料"
          active={activeSection === "buyer"}
          onFocus={onFocusSection}
          className="px-2.5 py-2"
        >
          <div className="text-[9px] font-bold uppercase tracking-wider text-[#2448aa]">
            TO
          </div>
          <div className="mt-1 space-y-0.5 text-[10px] leading-[1.38] text-slate-800">
            <div className="font-semibold text-slate-950">
              {data.buyer.name || <span className="italic text-slate-300">待填写买方名称 / 公司</span>}
            </div>
            <div className="whitespace-pre-line text-slate-600">
              {data.buyer.address || <span className="italic text-slate-300">买方收货地址</span>}
            </div>
            <div>{data.buyer.contact}</div>
            <div className="text-slate-600">{data.buyer.phone}</div>
          </div>
        </ClickZone>
      </div>

      {/* Trade Terms Bar — Aligned Two-Row Grid */}
      <ClickZone
        section="terms_bar"
        label="编辑交易条款"
        active={activeSection === "terms_bar"}
        onFocus={onFocusSection}
        className="mt-2.5"
      >
        <div className="overflow-hidden border border-slate-200/70 text-center">
          <div className="grid grid-cols-[15%_15%_24%_28%_18%] items-center bg-[#eef2f8] text-[8.5px] font-bold leading-tight text-[#2448aa]">
            <div className="px-1 py-1.5">Incoterms</div>
            <div className="px-1 py-1.5">FOB City</div>
            <div className="px-1 py-1.5">Payment Terms</div>
            <div className="px-1 py-1.5">Payment Method</div>
            <div className="px-1 py-1.5">Currency</div>
          </div>
          <div className="grid grid-cols-[15%_15%_24%_28%_18%] items-center bg-white text-[9.5px] font-medium leading-tight text-slate-900">
            <div className="truncate px-1 py-1.5">{data.incoterm || "—"}</div>
            <div className="truncate px-1 py-1.5">{data.fob_city || "—"}</div>
            <div className="truncate px-1 py-1.5">{data.payment_terms || "—"}</div>
            <div className="truncate px-1 py-1.5">{data.payment_method || "—"}</div>
            <div className="truncate px-1 py-1.5">{data.currency || "USD"}</div>
          </div>
        </div>
      </ClickZone>

      {/* Items Table */}
      <ClickZone
        section="items"
        label="编辑商品明细"
        active={activeSection === "items"}
        onFocus={onFocusSection}
        className="mt-3"
      >
        <table className="w-full table-fixed border-collapse text-[9.5px]">
          <colgroup>
            <col className="w-[5%]" />
            <col className="w-[11%]" />
            <col className="w-[26%]" />
            <col className="w-[13%]" />
            <col className="w-[7%]" />
            <col className="w-[7%]" />
            <col className="w-[13%]" />
            <col className="w-[18%]" />
          </colgroup>
          <thead>
            <tr className="bg-[#1f42a6] text-[8px] font-bold uppercase leading-tight text-white">
              <th className="px-1 py-2 text-center">#</th>
              <th className="px-1 py-2 text-center">PHOTO</th>
              <th className="px-1.5 py-2 text-left">DESCRIPTION</th>
              <th className="px-1 py-2 text-center">
                SPEC /<br />MODEL
              </th>
              <th className="px-0.5 py-2 text-center">UNIT</th>
              <th className="px-1 py-2 text-right">QTY</th>
              <th className="px-1 py-2 text-right">
                UNIT PRICE
                <div className="text-[7px] font-normal text-blue-100">({data.currency})</div>
              </th>
              <th className="px-1.5 py-2 text-right">
                AMOUNT
                <div className="text-[7px] font-normal text-blue-100">({data.currency})</div>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80 border-b border-slate-200/80">
            {data.items.map((item, idx) => {
              const amt = safeLineAmount(item);
              const imgUrl = item.image_path
                ? `/api/trade-documents/assets?path=${encodeURIComponent(item.image_path)}`
                : "";
              return (
                <tr key={item.id} className="align-middle">
                  <td className="px-1 py-1.5 text-center text-slate-500 tabular-nums">
                    {idx + 1}
                  </td>
                  <td className="border-x border-slate-100 px-1 py-1 text-center">
                    {imgUrl ? (
                      <img
                        src={imgUrl}
                        alt=""
                        className="mx-auto h-10 w-10 object-contain"
                      />
                    ) : (
                      <div className="mx-auto h-10 w-10" />
                    )}
                  </td>
                  <td className="px-1.5 py-1.5 text-left leading-[1.35] text-slate-900">
                    {item.description || (
                      <span className="italic text-slate-300">待填写商品描述…</span>
                    )}
                  </td>
                  <td className="px-1 py-1.5 text-center text-slate-700 break-words">
                    {item.model}
                  </td>
                  <td className="px-1 py-1.5 text-center text-slate-700">
                    {item.unit}
                  </td>
                  <td className="px-1 py-1.5 text-right text-slate-900 tabular-nums">
                    {item.quantity}
                  </td>
                  <td className="px-1 py-1.5 text-right text-slate-900 tabular-nums">
                    {item.unit_price}
                  </td>
                  <td className="px-1.5 py-1.5 text-right font-semibold text-slate-950 tabular-nums">
                    {amt ? `${data.currency} ${fmtMoney(amt)}` : ""}
                  </td>
                </tr>
              );
            })}
            {Array.from({ length: blankPadCount }).map((_, idx) => (
              <tr key={`pad-${idx}`} className="h-11">
                <td />
                <td className="border-x border-slate-100" />
                <td colSpan={6} />
              </tr>
            ))}
          </tbody>
        </table>

        {/* Fee & Total Summary Block */}
        <div className="mt-2 flex justify-end">
          <div className="w-[230px] text-[10px] tabular-nums">
            {feeNum > 0 || (data.fee && data.fee !== "0") ? (
              <div className="flex items-center justify-between gap-2 py-1 text-slate-600">
                <span className="truncate">
                  {data.fee_label || "Local shipping fee"} ({data.currency})
                </span>
                <span className="font-medium text-slate-900">
                  {fmtMoney(data.fee || "0")}
                </span>
              </div>
            ) : null}
            {Number(data.discount || 0) > 0 ? (
              <div className="flex items-center justify-between gap-2 py-1 text-emerald-700">
                <span className="truncate">
                  {data.discount_label || "Less: Sample Fee Credit"} ({data.currency})
                </span>
                <span className="font-medium">
                  -{fmtMoney(data.discount || "0")}
                </span>
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-2 border-t-[1.5px] border-[#0f274a] py-1.5 text-[11px] font-extrabold text-[#0f274a]">
              <span>TOTAL</span>
              <span>
                {data.currency} {summary ? fmtMoney(summary.amount) : "0.00"}
              </span>
            </div>
          </div>
        </div>
      </ClickZone>

      {/* Terms & Conditions */}
      <ClickZone
        section="clauses"
        label="编辑条款"
        active={activeSection === "clauses"}
        onFocus={onFocusSection}
        className="mt-3"
      >
        <div className="text-[9.5px] font-bold uppercase tracking-wide text-[#2448aa]">
          TERMS & CONDITIONS
        </div>
        <div className="mt-1 space-y-0.5 text-[9px] leading-[1.45] text-slate-700">
          {data.terms.filter(Boolean).length ? (
            data.terms.filter(Boolean).map((line, i) => <div key={i}>{line}</div>)
          ) : (
            <div className="italic text-slate-300">未填写合同条款</div>
          )}
        </div>
      </ClickZone>

      {/* Bank Information */}
      <ClickZone
        section="bank"
        label="编辑收款账户"
        active={activeSection === "bank"}
        onFocus={onFocusSection}
        className="mt-3"
      >
        <div className="text-[9.5px] font-bold uppercase tracking-wide text-[#2448aa]">
          BANK INFORMATION:
        </div>
        <div className="mt-1 border border-slate-200 bg-[#fbfcfe] px-2.5 py-2 text-[9px] leading-[1.45] text-slate-800">
          {data.bank_override ? (
            <div className="whitespace-pre-line">{data.bank_override}</div>
          ) : (
            <div className="space-y-0.5">
              <div>
                <span className="text-slate-500">Bank Name: </span>
                <span className="font-medium">{data.bank.bank_name || "—"}</span>
              </div>
              <div>
                <span className="text-slate-500">Account Name: </span>
                <span className="font-medium">{data.bank.account_name || "—"}</span>
              </div>
              <div>
                <span className="text-slate-500">A/C No.: </span>
                <span className="font-mono font-semibold">{data.bank.account_no || "—"}</span>
              </div>
              {data.bank.remark ? (
                <div>
                  <span className="text-slate-500">Remark: </span>
                  {data.bank.remark}
                </div>
              ) : null}
              <div>
                <span className="text-slate-500">SWIFT/Code: </span>
                <span className="font-mono">{data.bank.swift || "—"}</span>
                {data.bank.address ? (
                  <>
                    <span className="mx-2 text-slate-300">|</span>
                    <span className="text-slate-500">Bank Address: </span>
                    {data.bank.address}
                  </>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </ClickZone>

      {/* Signature Lines */}
      <div className="mt-7 grid grid-cols-2 gap-8 pt-2 text-[9px] text-slate-500">
        <div>
          <div className="border-t border-slate-400 pt-1">
            Seller Signature: Authorized Signatory
          </div>
          <div className="mt-1 truncate font-medium text-slate-700">
            {data.seller.name}
          </div>
        </div>
        <div>
          <div className="border-t border-slate-400 pt-1">
            Buyer Acceptance: Authorized Representative
          </div>
          <div className="mt-1 truncate font-medium text-slate-700">
            {data.buyer.name}
          </div>
        </div>
      </div>

      {/* Footer Watermark & Page Number */}
      <div className="mt-5 flex items-center justify-between text-[8px] text-slate-400">
        <span>{status === "draft" ? "DRAFT" : ""}</span>
        <span>1 / 1</span>
      </div>
    </div>
  );
}

function PackingListSheet({
  documentNo,
  documentDate,
  status,
  data,
  summary,
  displaySellerBrand,
  activeSection,
  onFocusSection,
}: {
  documentNo: string;
  documentDate: string;
  status: "draft" | "issued" | "void";
  data: TradeData;
  summary: ReturnType<typeof totals> | null;
  displaySellerBrand: string;
  activeSection?: PreviewSectionId | null;
  onFocusSection?: (section: PreviewSectionId) => void;
}) {
  const groupMap = new Map<string, PackingGroup>(
    data.packing_groups.map((g) => [g.id, g]),
  );
  const shownGroups = new Set<string>();

  return (
    <div className="relative mx-auto w-full select-none bg-white p-4 text-[#111827] shadow-[0_6px_28px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/90 sm:p-5">
      {status === "void" ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <span className="-rotate-12 rounded-xl border-4 border-rose-500/35 px-6 py-2 text-3xl font-black tracking-[0.25em] text-rose-500/25">
            VOID
          </span>
        </div>
      ) : null}

      {/* Header */}
      <ClickZone
        section="meta"
        label="编辑单据头"
        active={activeSection === "meta"}
        onFocus={onFocusSection}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/trade-rovon-logo.png"
              alt="ROVON"
              className="h-10 w-auto object-contain"
            />
            <div className="text-[10px] font-semibold text-slate-700">
              {displaySellerBrand || "ROVON GLOBAL Bag Manufacturing Co., Ltd."}
            </div>
          </div>
          <h1 className="text-[18px] font-extrabold tracking-tight text-[#2448aa]">
            PACKING LIST
          </h1>
        </div>
      </ClickZone>

      <div className="my-2.5 h-[4px] w-full bg-[#1f42a6]" />

      {/* SELLER / BUYER */}
      <div className="grid grid-cols-2 border border-slate-200/80 bg-[#f6f8fc] text-[9.5px]">
        <ClickZone
          section="seller"
          label="编辑卖方"
          active={activeSection === "seller"}
          onFocus={onFocusSection}
          className="border-r border-slate-200/80 px-2.5 py-1.5"
        >
          <div className="text-[8.5px] font-bold uppercase text-[#2448aa]">SELLER</div>
          <div className="mt-0.5 font-semibold text-slate-950">{data.seller.name || "—"}</div>
          <div className="text-slate-600">{data.seller.address}</div>
          <div className="text-slate-600">{data.seller.phone}</div>
        </ClickZone>
        <ClickZone
          section="buyer"
          label="编辑买方"
          active={activeSection === "buyer"}
          onFocus={onFocusSection}
          className="px-2.5 py-1.5"
        >
          <div className="text-[8.5px] font-bold uppercase text-[#2448aa]">BUYER</div>
          <div className="mt-0.5 font-semibold text-slate-950">
            {data.buyer.name || <span className="italic text-slate-300">待填写买方名称</span>}
          </div>
          <div className="text-slate-600">{data.buyer.address}</div>
          <div className="text-slate-600">{data.buyer.phone}</div>
        </ClickZone>
      </div>

      {/* Metadata 2-Row Grid */}
      <ClickZone
        section="terms_bar"
        label="编辑运输资料"
        active={activeSection === "terms_bar"}
        onFocus={onFocusSection}
        className="mt-2"
      >
        <div className="grid grid-cols-6 border border-slate-200/80 text-[8.5px]">
          <div className="bg-[#eef2f8] px-1.5 py-1 font-bold text-[#2448aa]">Invoice No.</div>
          <div className="truncate bg-white px-1.5 py-1 font-medium">
            {data.invoice_reference || documentNo}
          </div>
          <div className="bg-[#eef2f8] px-1.5 py-1 font-bold text-[#2448aa]">Invoice Date</div>
          <div className="bg-white px-1.5 py-1 tabular-nums">{documentDate || "—"}</div>
          <div className="bg-[#eef2f8] px-1.5 py-1 font-bold text-[#2448aa]">Mode of Delivery</div>
          <div className="truncate bg-white px-1.5 py-1">{data.delivery || "—"}</div>

          <div className="border-t border-slate-200/70 bg-[#eef2f8] px-1.5 py-1 font-bold text-[#2448aa]">
            Trade Term
          </div>
          <div className="border-t border-slate-200/70 bg-white px-1.5 py-1">
            {data.incoterm || "—"}
          </div>
          <div className="border-t border-slate-200/70 bg-[#eef2f8] px-1.5 py-1 font-bold text-[#2448aa]">
            From
          </div>
          <div className="truncate border-t border-slate-200/70 bg-white px-1.5 py-1">
            {data.departure || "—"}
          </div>
          <div className="border-t border-slate-200/70 bg-[#eef2f8] px-1.5 py-1 font-bold text-[#2448aa]">
            To
          </div>
          <div className="truncate border-t border-slate-200/70 bg-white px-1.5 py-1">
            {data.destination || "—"}
          </div>
        </div>
        <div className="border-x border-b border-slate-200/80 bg-slate-50/70 px-2 py-0.5 text-[7.5px] italic text-slate-500">
          Packing details should match product labels, carton labels, shipment documents, and customs declaration.
        </div>
      </ClickZone>

      {/* Bilingual Packing Table (Horizontal scroll-safe inside paper) */}
      <ClickZone
        section="items"
        label="编辑商品与装箱"
        active={activeSection === "items" || activeSection === "packing"}
        onFocus={onFocusSection}
        className="mt-2.5 overflow-x-auto"
      >
        <table className="w-full min-w-[540px] border-collapse text-[8px]">
          <thead>
            <tr className="bg-[#1f42a6] text-center font-bold text-white">
              <th className="border border-blue-400/30 px-1 py-1">#</th>
              <th className="border border-blue-400/30 px-1 py-1">PIC</th>
              <th className="border border-blue-400/30 px-1 py-1 text-left">DESCRIPTION / 品名</th>
              <th className="border border-blue-400/30 px-1 py-1">HS CODE</th>
              <th className="border border-blue-400/30 px-1 py-1">CTNS</th>
              <th className="border border-blue-400/30 px-1 py-1">QTY</th>
              <th className="border border-blue-400/30 px-1 py-1">G.W/Total</th>
              <th className="border border-blue-400/30 px-1 py-1">N.W/Total</th>
              <th className="border border-blue-400/30 px-1 py-1">DIM (cm)</th>
              <th className="border border-blue-400/30 px-1 py-1">CBM</th>
              <th className="border border-blue-400/30 px-1 py-1">BRAND/BAT</th>
            </tr>
            <tr className="bg-[#2a52be] text-center text-[7px] font-medium text-blue-100">
              <th className="border border-blue-400/30 px-1 py-0.5">序号</th>
              <th className="border border-blue-400/30 px-1 py-0.5">图片</th>
              <th className="border border-blue-400/30 px-1 py-0.5 text-left">英文 / 中文 / 材质</th>
              <th className="border border-blue-400/30 px-1 py-0.5">海关编码</th>
              <th className="border border-blue-400/30 px-1 py-0.5">箱数</th>
              <th className="border border-blue-400/30 px-1 py-0.5">件数</th>
              <th className="border border-blue-400/30 px-1 py-0.5">单/总毛重</th>
              <th className="border border-blue-400/30 px-1 py-0.5">单/总净重</th>
              <th className="border border-blue-400/30 px-1 py-0.5">长*宽*高</th>
              <th className="border border-blue-400/30 px-1 py-0.5">体积</th>
              <th className="border border-blue-400/30 px-1 py-0.5">品牌/带电</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item, idx) => {
              const group = groupMap.get(item.packing_group);
              const first = group && !shownGroups.has(group.id) ? group : undefined;
              if (first) shownGroups.add(first.id);
              const gt = first ? packingTotals(first) : null;
              const imgUrl = item.image_path
                ? `/api/trade-documents/assets?path=${encodeURIComponent(item.image_path)}`
                : "";
              return (
                <tr key={item.id} className="border-b border-slate-200/80 text-center">
                  <td className="border-x border-slate-200/70 px-1 py-1 tabular-nums">{idx + 1}</td>
                  <td className="border-r border-slate-200/70 px-1 py-1">
                    {imgUrl ? (
                      <img src={imgUrl} alt="" className="mx-auto h-7 w-7 object-contain" />
                    ) : (
                      <span className="text-[7px] text-slate-300">—</span>
                    )}
                  </td>
                  <td className="border-r border-slate-200/70 px-1 py-1 text-left">
                    <div className="font-medium text-slate-900">
                      {item.description || <span className="italic text-slate-300">未填描述</span>}
                    </div>
                    {(item.chinese_name || item.material) ? (
                      <div className="text-[7px] text-slate-500">
                        {[item.chinese_name, item.material].filter(Boolean).join(" · ")}
                      </div>
                    ) : null}
                  </td>
                  <td className="border-r border-slate-200/70 px-1 py-1 font-mono">{item.hs_code}</td>
                  <td className="border-r border-slate-200/70 px-1 py-1 font-semibold tabular-nums">
                    {first?.cartons ?? ""}
                  </td>
                  <td className="border-r border-slate-200/70 px-1 py-1 tabular-nums">
                    {item.quantity}
                  </td>
                  <td className="border-r border-slate-200/70 px-1 py-1 tabular-nums">
                    {first ? `${first.gross_weight} / ${gt?.gross}` : ""}
                  </td>
                  <td className="border-r border-slate-200/70 px-1 py-1 tabular-nums">
                    {first ? `${first.net_weight} / ${gt?.net}` : ""}
                  </td>
                  <td className="border-r border-slate-200/70 px-1 py-1">
                    {group ? (
                      <>
                        <div>{`${group.length}*${group.width}*${group.height}`}</div>
                        {group.label ? <div className="text-[7px] text-slate-500">{group.label}</div> : null}
                      </>
                    ) : (
                      <span className="text-amber-500">未选箱组</span>
                    )}
                  </td>
                  <td className="border-r border-slate-200/70 px-1 py-1 font-semibold tabular-nums">
                    {gt?.cbm ?? ""}
                  </td>
                  <td className="border-r border-slate-200/70 px-1 py-1 text-[7px] text-slate-600">
                    <div>{item.brand}</div>
                    <div>{item.battery}</div>
                  </td>
                </tr>
              );
            })}
            <tr className="border-b border-slate-300 bg-[#eef2f8] font-bold text-[#0f274a] tabular-nums">
              <td colSpan={4} className="border-x border-slate-200/70 px-2 py-1 text-right">
                TOTAL
              </td>
              <td className="border-r border-slate-200/70 px-1 py-1 text-center">
                {summary?.cartons ?? 0}
              </td>
              <td className="border-r border-slate-200/70 px-1 py-1 text-center">
                {summary?.quantity ?? 0}
              </td>
              <td className="border-r border-slate-200/70 px-1 py-1 text-center">
                {summary?.gross ?? "0.000"}
              </td>
              <td className="border-r border-slate-200/70 px-1 py-1 text-center">
                {summary?.net ?? "0.000"}
              </td>
              <td className="border-r border-slate-200/70 px-1 py-1" />
              <td className="border-r border-slate-200/70 px-1 py-1 text-center">
                {summary?.cbm ?? "0.000"}
              </td>
              <td className="border-r border-slate-200/70 px-1 py-1" />
            </tr>
          </tbody>
        </table>
      </ClickZone>

      {/* Remark & Declaration */}
      <ClickZone
        section="clauses"
        label="编辑备注与声明"
        active={activeSection === "clauses"}
        onFocus={onFocusSection}
        className="mt-2.5 border border-slate-200/80 text-[8.5px]"
      >
        <div className="grid grid-cols-[72px_1fr] border-b border-slate-200/70">
          <div className="bg-slate-50 px-1.5 py-1 font-bold text-[#2448aa]">REMARK:</div>
          <div className="whitespace-pre-line px-2 py-1 text-slate-700">
            {[data.shipment_label, data.remark].filter(Boolean).join("\n") || "—"}
          </div>
        </div>
        <div className="grid grid-cols-[72px_1fr]">
          <div className="bg-slate-50 px-1.5 py-1 font-bold text-[#2448aa]">DECLARATION:</div>
          <div className="whitespace-pre-line px-2 py-1 text-slate-700">
            {data.declaration || "—"}
          </div>
        </div>
      </ClickZone>

      {/* Signatures */}
      <div className="mt-5 grid grid-cols-2 gap-8 text-[8.5px] text-slate-500">
        <div className="border-t border-slate-400 pt-1">Seller Signature: Authorized Signatory</div>
        <div className="border-t border-slate-400 pt-1">Buyer Acceptance: Authorized Representative</div>
      </div>

      <div className="mt-3 flex items-center justify-between text-[8px] text-slate-400">
        <span>{status === "draft" ? "DRAFT" : ""}</span>
        <span>1 / 1</span>
      </div>
    </div>
  );
}
