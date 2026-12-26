import { FilterForm } from "@/components/list-feedback";
import { ListPosition } from "@/components/list-position";
import Link from "next/link";
import { ArrowRightLeft, FileDown, Plus, Sparkles } from "lucide-react";
import { ExchangeRateStrip } from "@/components/exchange-rate-strip";
import { OrderQuickTrigger } from "@/components/order-quick-drawer";
import { PageHeader } from "@/components/page-header";
import {
  Badge,
  Button,
  EmptyState,
  FilterBar,
  inputClassName,
  labelClassName,
  tableHeadClassName,
  tableRowClassName,
  tableShellClassName,
} from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getOrderById } from "@/lib/data";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  DOCUMENT_TYPES,
  isDocumentType,
  totals,
  type DocumentType,
  type TradeData,
} from "@/lib/trade-documents/model";
import {
  buildOrderDocChain,
  tradeDocPdfHref,
  type LinkedTradeDocSummary,
} from "@/lib/trade-documents/order-linkage";
import {
  UUID,
  readLinkedOrdersForDocs,
  readTradeDocsForOrder,
} from "@/lib/trade-documents/server";

export const dynamic = "force-dynamic";

const TYPE_BADGE: Record<DocumentType, { label: string; className: string }> = {
  pi: { label: "PI", className: "border-blue-200 bg-blue-50 text-blue-800" },
  ci: { label: "CI", className: "border-indigo-200 bg-indigo-50 text-indigo-800" },
  packing: { label: "装箱单", className: "border-teal-200 bg-teal-50 text-teal-800" },
};

export default async function TradeDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{
    type?: string;
    status?: string;
    search?: string;
    page?: string;
    order?: string;
  }>;
}) {
  await requireUser();
  const p = await searchParams,
    page = Math.max(1, Number.parseInt(p.page ?? "1") || 1),
    size = 30;

  const filteredOrder = p.order && UUID.test(p.order) ? (await getOrderById(p.order)).data : null;

  let query = getSupabaseAdminClient()
    .from("trade_documents")
    .select(
      "id,document_type,document_no,document_date,status,current_version,order_id,data,updated_at",
      { count: "exact" },
    );
  if (isDocumentType(p.type)) query = query.eq("document_type", p.type);
  if (["draft", "issued", "void"].includes(p.status ?? ""))
    query = query.eq("status", p.status);
  if (p.order && UUID.test(p.order)) {
    query = filteredOrder?.source_pi_id
      ? query.or(`order_id.eq.${p.order},id.eq.${filteredOrder.source_pi_id}`)
      : query.eq("order_id", p.order);
  }
  if (p.search) {
    const search = p.search.replace(/[%_(),"\\]/g, "").slice(0, 80);
    if (search)
      query = query.or(
        `document_no.ilike.%${search}%,data->buyer->>name.ilike.%${search}%`,
      );
  }
  const list = async () => {
    const { data, error, count } = await query
      .order("document_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range((page - 1) * size, page * size - 1);

    const linkedOrders = await readLinkedOrdersForDocs(
      (data ?? []).map((doc) => ({ id: doc.id, order_id: doc.order_id })),
    );
    return { data, error, count, linkedOrders };
  };
  const [{ data, error, count, linkedOrders }, filteredOrderDocs] = await Promise.all([
    list(),
    filteredOrder ? readTradeDocsForOrder(filteredOrder) : [],
  ]);
  const filteredOrderChain = filteredOrder ? buildOrderDocChain(filteredOrder.id, filteredOrderDocs) : [];

  const link = (next: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(p)) if (v && k !== "page") q.set(k, v);
    q.set("page", String(next));
    return `/trade-documents?${q}`;
  };

  return (
    <>
      <PageHeader
        title="外贸单据"
        description="按客户需要制作 PI、CI 和装箱单。单据独立于成交订单，未成单 PI 可以保留，成单后可一键转单或向下派生。"
        actions={
          <>
            <Button href="/trade-documents/new?type=pi">新建 PI</Button>
            <Button href="/trade-documents/new?type=ci" variant="secondary">
              新建 CI
            </Button>
            <Button href="/trade-documents/new?type=packing" variant="secondary">
              新建装箱单
            </Button>
            <Button href="/trade-documents/calculator" variant="secondary">
              装柜估算
            </Button>
            <Button href="/trade-documents/settings" variant="ghost">
              公司与箱规设置
            </Button>
          </>
        }
      />

      {filteredOrder ? (
        <section className="mb-4 rounded-2xl border border-blue-200/90 bg-gradient-to-r from-blue-50/90 to-slate-50 p-4 shadow-sm">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-[#0f274a] px-2 py-0.5 text-xs font-semibold text-white">
                  订单上下文
                </span>
                <OrderQuickTrigger
                  orderId={filteredOrder.id}
                  orderNo={filteredOrder.order_no}
                  isCancelled={filteredOrder.is_refund_or_cancelled}
                  legacyOrderNo={filteredOrder.legacy_order_no}
                />
                <span className="text-sm font-medium text-slate-800">{filteredOrder.customer_name}</span>
                {filteredOrder.country ? (
                  <span className="text-xs text-slate-500">· {filteredOrder.country}</span>
                ) : null}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
                <span>下单日期：{formatDate(filteredOrder.order_date)}</span>
                <span>数量：{formatNumber(filteredOrder.quantity)} 件</span>
                <span>金额：{formatRmb(Number(filteredOrder.sales_amount_rmb || 0))}</span>
                <span>已关联 {filteredOrderDocs.length} 份单据</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {filteredOrder.is_refund_or_cancelled ? <Badge>取消 / 退款</Badge> : filteredOrderChain.map((slot) => (
                <Link
                  key={slot.type}
                  href={slot.createHref}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 text-xs font-semibold text-blue-800 shadow-sm transition hover:border-blue-300 hover:bg-blue-50"
                >
                  <Plus className="size-3.5" />
                  <span>新建 {slot.shortLabel}</span>
                  {slot.inheritedFromType ? (
                    <span className="inline-flex items-center gap-0.5 rounded bg-blue-50 px-1 py-0.5 text-[10px] text-blue-700">
                      <Sparkles className="size-2.5" />
                      继承 {slot.inheritedFromType.toUpperCase()}
                    </span>
                  ) : null}
                </Link>
              ))}
              <Button href={`/orders/${filteredOrder.id}/edit`} variant="secondary" className="h-8 px-3 text-xs">
                编辑该订单
              </Button>
              <Button href="/trade-documents" variant="ghost" className="h-8 px-2.5 text-xs">
                查看全部单据
              </Button>
            </div>
          </div>
        </section>
      ) : null}

      <ExchangeRateStrip />

      <ListPosition list="/trade-documents" />
      <FilterForm action="/trade-documents" key={JSON.stringify(p)}>
        <FilterBar className="grid gap-3 md:grid-cols-4">
          <label className={labelClassName}>
            单据类型
            <select
              name="type"
              defaultValue={p.type ?? ""}
              className={inputClassName}
            >
              <option value="">全部</option>
              {Object.entries(DOCUMENT_TYPES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClassName}>
            状态
            <select
              name="status"
              defaultValue={p.status ?? ""}
              className={inputClassName}
            >
              <option value="">全部</option>
              <option value="draft">草稿</option>
              <option value="issued">已出具</option>
              <option value="void">已作废</option>
            </select>
          </label>
          <label className={labelClassName}>
            编号 / 买方
            <input
              name="search"
              defaultValue={p.search}
              placeholder="单据编号或买方名称"
              className={inputClassName}
            />
          </label>
          {p.order && <input type="hidden" name="order" value={p.order} />}
          <div className="flex items-end gap-2">
            <Button type="submit">筛选</Button>
            <Button href={p.order ? `/trade-documents?order=${p.order}` : "/trade-documents"} variant="secondary">
              清空
            </Button>
          </div>
        </FilterBar>
      </FilterForm>

      {error ? (
        <div
          role="alert"
          className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800"
        >
          单据读取失败：{error.message}
        </div>
      ) : !data?.length ? (
        <EmptyState
          message={
            filteredOrder?.is_refund_or_cancelled
              ? "本单已取消或退款，当前没有匹配的关联单据。"
              : filteredOrder
              ? `订单 ${filteredOrder.order_no} 暂未制作外贸单据，可点击上方按钮一键生成 PI / CI / 装箱单。`
              : "暂无单据。客户需要时，可独立新建，也可从订单页面进入。"
          }
        />
      ) : (
        <div className={tableShellClassName}>
          <table className="w-full min-w-[1020px] table-fixed text-left text-sm">
            <colgroup>
              <col className="w-[20%]" />
              <col className="w-[10%]" />
              <col className="w-[20%]" />
              <col className="w-[14%]" />
              <col className="w-[10%]" />
              <col className="w-[10%]" />
              <col className="w-[16%]" />
            </colgroup>
            <thead className={tableHeadClassName}>
              <tr>
                <th className="px-4 py-3 text-left">单据编号 / 类型</th>
                <th className="px-4 py-3 text-left">单据日期</th>
                <th className="px-4 py-3 text-left">买方</th>
                <th className="px-4 py-3 text-left">金额 / 装箱汇总</th>
                <th className="px-4 py-3 text-left">状态 / 版本</th>
                <th className="px-4 py-3 text-left">关联订单</th>
                <th className="sticky right-0 z-10 border-l border-slate-200/80 bg-slate-50/95 px-4 py-3 text-right shadow-[-6px_0_12px_-12px_rgba(15,23,42,0.35)]">
                  操作
                </th>
              </tr>
            </thead>
            <tbody>
              {data.map((doc) => {
                const docData = doc.data as TradeData | null;
                const docType = doc.document_type as DocumentType;
                const badge = TYPE_BADGE[docType] ?? { label: docType.toUpperCase(), className: "border-slate-200 bg-slate-100 text-slate-700" };
                const buyerName = String(docData?.buyer?.name ?? "");
                const linkedOrder = linkedOrders.get(doc.id);
                const canConvertToOrder = doc.data?.document_purpose !== "sample" && docType === "pi" && doc.status !== "void" && !linkedOrder;
                let summaryText = "-";
                let subSummary = "";
                if (docData) {
                  try {
                    const t = totals(docData);
                    if (docType === "packing") {
                      summaryText = `${t.cartons} 箱 · ${t.cbm} CBM`;
                      subSummary = `${t.quantity} 件`;
                    } else {
                      const amountNum = Number(t.amount);
                      const formatted = Number.isFinite(amountNum)
                        ? amountNum.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                        : t.amount;
                      summaryText = `${docData.currency || "USD"} ${formatted}`;
                      subSummary = `${t.quantity} 件`;
                    }
                  } catch {
                    summaryText = docData.currency || "-";
                  }
                }
                const pdfHref = tradeDocPdfHref({
                  id: doc.id,
                  status: doc.status as LinkedTradeDocSummary["status"],
                  current_version: doc.current_version,
                });

                return (
                  <tr data-row-id={doc.id} data-version={doc.updated_at} key={doc.id} className={`${tableRowClassName} group bg-white`}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className={`inline-flex h-5 shrink-0 items-center rounded border px-1.5 text-[11px] font-semibold ${badge.className}`}>
                          {badge.label}
                        </span>
                        <Link
                          href={`/trade-documents/${doc.id}`}
                          className="font-mono text-sm font-semibold text-slate-950 hover:text-blue-700 hover:underline"
                        >
                          {doc.document_no}
                        </Link>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600 tabular-nums">
                      {doc.document_date}
                    </td>
                    <td
                      className="truncate px-4 py-3 text-slate-900"
                      title={buyerName}
                    >
                      {buyerName || <span className="text-slate-400">未填写</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                      <div className="font-semibold text-slate-950">{summaryText}</div>
                      {subSummary ? <div className="text-xs text-slate-500">{subSummary}</div> : null}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          tone={
                            doc.status === "issued"
                              ? "success"
                              : doc.status === "void"
                                ? "danger"
                                : "neutral"
                          }
                        >
                          {doc.status === "issued"
                            ? "已出具"
                            : doc.status === "void"
                              ? "已作废"
                              : "草稿"}
                        </Badge>
                        {doc.current_version > 0 ? (
                          <span className="text-xs font-medium text-slate-500 tabular-nums">v{doc.current_version}</span>
                        ) : null}
                        {doc.data?.document_purpose === "sample" ? (
                          <span className="inline-flex items-center rounded-full border border-purple-200 bg-purple-50 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800">
                            样品 PI
                          </span>
                        ) : null}
                        {Array.isArray(doc.data?.send_logs) && doc.data.send_logs.length > 0 ? (
                          <span
                            title={`已登记 ${doc.data.send_logs.length} 次外发记录`}
                            className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700"
                          >
                            已外发 {doc.data.send_logs.length}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {linkedOrder ? (
                        <div className="flex items-center gap-1.5">
                          <OrderQuickTrigger
                            orderId={linkedOrder.id}
                            orderNo={linkedOrder.order_no}
                            isCancelled={linkedOrder.is_refund_or_cancelled}
                          />
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">独立单据</span>
                      )}
                    </td>
                    <td className="sticky right-0 z-[1] border-l border-slate-100 bg-white px-4 py-3 text-right shadow-[-6px_0_12px_-12px_rgba(15,23,42,0.35)] transition-colors group-hover:bg-blue-50/40">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {canConvertToOrder ? (
                          <Link
                            href={`/orders/new?fromDoc=${doc.id}`}
                            title="将此 PI 一键转为正式成交订单"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                          >
                            <ArrowRightLeft className="size-3.5" />
                            <span>转订单</span>
                          </Link>
                        ) : null}
                        {!(doc.status === "void" && doc.current_version === 0) ? (
                          <a
                            href={pdfHref}
                            target="_blank"
                            rel="noreferrer"
                            title="新标签预览 PDF"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                          >
                            <FileDown className="size-3.5" />
                            <span>PDF</span>
                          </a>
                        ) : null}
                        <Button
                          href={`/trade-documents/${doc.id}`}
                          variant="secondary"
                          className="h-8 px-3 text-xs"
                        >
                          编辑
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
        <span>
          共 {count ?? 0} 份 · 第 {page} 页
        </span>
        <div className="flex gap-2">
          {page > 1 && (
            <Button href={link(page - 1)} variant="secondary">
              上一页
            </Button>
          )}
          {page * size < (count ?? 0) && (
            <Button href={link(page + 1)} variant="secondary">
              下一页
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
