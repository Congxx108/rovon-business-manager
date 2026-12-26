import { readSamples } from "@/lib/sample-server";
import { SamplePanel } from "@/components/sample-panel";
import type { SampleDraftPrefill } from "@/components/sample-form";
import { getCatalogInquiryById } from "@/lib/catalog/catalogInquiryRepository";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { catalogEnabled } from "@/lib/catalog/dataSource";
import { CustomerFollowupPanel } from "@/components/customer-followup-panel";
import {
  CustomerPanoramicTabs,
  type CustomerPanoramicTabKey,
} from "@/components/customer-panoramic-tabs";
import { CustomerStageControl } from "@/components/customer-stage-control";
import { WaTemplatePicker } from "@/components/wa-template-picker";
import { OrderQuickTrigger } from "@/components/order-quick-drawer";
import { CopyInlineButton, OrderDocsCell } from "@/components/order-row-controls";
import { CustomerReturnLink } from "@/components/list-position";
import { PageHeader } from "@/components/page-header";
import { ShippingStatusBadge } from "@/components/shipping-status-badge";
import { StatusNote } from "@/components/status-note";
import {
  Badge,
  Button,
  EmptyState,
  tableHeadClassName,
  tableRowClassName,
  tableShellClassName,
} from "@/components/ui";
import { getCustomerWorkspace } from "@/lib/data";
import { summarizeCustomerFinancialRisk } from "@/lib/crm";
import { buildCustomerActivityTimeline } from "@/lib/crm-timeline";
import {
  classifyFollowDue,
  computeAverageRepurchaseCycleDays,
  normalizeSecondaryContacts,
  whatsAppHrefFromContact,
} from "@/lib/followups";
import { inquiryPiLabel } from "@/lib/catalog/inquiry-status";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { computeOrderBalance, formatPaymentCurrency } from "@/lib/payment";
import { DOCUMENT_TYPES } from "@/lib/trade-documents/model";
import { tradeDocPdfHref } from "@/lib/trade-documents/order-linkage";
import { readTradeDocsForOrders } from "@/lib/trade-documents/server";

export const dynamic = "force-dynamic";

function resolveInitialTab(tab?: string): CustomerPanoramicTabKey {
  if (tab === "samples" || tab === "quotes" || tab === "orders" || tab === "assets") return tab;
  return "timeline";
}

export default async function CustomerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    created?: string;
    exists?: string;
    followupSaved?: string;
    error?: string;
    tab?: string;
    fromInquiry?: string;
  }>;
}) {
  const { id } = await params;
  const { created, exists, followupSaved, error, tab, fromInquiry } = await searchParams;
  const workspace = await getCustomerWorkspace(id);
  if (!workspace?.customerResult.data) notFound();
  const { customerResult, ordersResult, followupsResult, panoramic } = workspace;
  const customer = workspace.customerResult.data;
  if (!customer) notFound();

  const [docsByOrder, samples, sourceInq] = await Promise.all([
    readTradeDocsForOrders(ordersResult.data),
    readSamples(customer.id),
    fromInquiry ? getCatalogInquiryById(fromInquiry).catch(() => null) : Promise.resolve(null),
  ]);
  const samplePrefill: SampleDraftPrefill | null = sourceInq
    ? {
        sku_summary: (sourceInq.items || [])
          .slice(0, 4)
          .map((it: { orderCode?: string; sku?: string }) => it.orderCode || it.sku)
          .filter(Boolean)
          .join(" / ")
          .slice(0, 180) || `#${sourceInq.shortCode}`,
        sample_type: sourceInq.orderMode === "oem" ? "OEM打样" : "现货样",
        quantity: Math.max(1, Math.min(20, (sourceInq.items || []).length || 1)),
        notes: `来源展厅询盘 #${sourceInq.shortCode}${sourceInq.destination ? ` · 目的地 ${sourceInq.destination}` : ""}`,
      }
    : null;
  const convertedPiIds = new Set(
    ordersResult.data
      .map((o) => o.source_pi_id)
      .filter((piId): piId is string => typeof piId === "string" && piId.length > 0),
  );

  const waHref = whatsAppHrefFromContact(customer.contact);
  const due = classifyFollowDue(customer.next_follow_date);
  const isProspect = Number(customer.total_orders ?? 0) === 0;
  const secondaryContacts = normalizeSecondaryContacts(customer.secondary_contacts);
  const risk = summarizeCustomerFinancialRisk(customer);
  const avgOrderValue =
    Number(customer.avg_order_value_rmb ?? 0) > 0
      ? Number(customer.avg_order_value_rmb)
      : Number(customer.total_orders ?? 0) > 0
        ? Number(customer.total_sales_rmb ?? 0) / Number(customer.total_orders)
        : 0;
  const customerTags = Array.isArray(customer.tags) ? customer.tags : [];
  const avgCycle = computeAverageRepurchaseCycleDays(
    customer.first_order_date,
    customer.last_order_date,
    customer.total_orders,
  );
  const overCycle =
    avgCycle != null &&
    customer.days_since_last_order != null &&
    customer.days_since_last_order > avgCycle &&
    customer.follow_priority !== "不再跟进";
  const initialTab = followupSaved ? "timeline" : resolveInitialTab(tab);

  const effectiveSamples = samples?.rows ?? panoramic.samples;
  const timelineEvents = buildCustomerActivityTimeline({
    followups: followupsResult.data,
    shares: panoramic.shareLinks,
    inquiries: panoramic.inquiries,
    documents: panoramic.tradeDocuments,
    orders: ordersResult.data,
    payments: panoramic.payments,
    samples: effectiveSamples,
  });

  const latestShare = panoramic.shareLinks[0] ?? null;
  const latestPi = panoramic.tradeDocuments.find((d) => d.document_type === "pi" && d.status !== "void") ?? null;
  const latestSample = effectiveSamples.find((s) => s.status !== "已取消") ?? null;
  const hasActiveSamples = effectiveSamples.some((s) =>
    s.status === "准备中" || s.status === "已寄出" || s.status === "客户已收" || s.status === "需修改",
  );
  const piOptions = panoramic.tradeDocuments
    .filter((d) => d.document_type === "pi" && d.status !== "void")
    .slice(0, 15)
    .map((d) => ({ id: d.id, document_no: d.document_no, document_date: d.document_date }));

  const timelinePanel = (
    <CustomerFollowupPanel
      embedded
      customerId={customer.id}
      followups={followupsResult.data}
      timelineEvents={timelineEvents}
      tableMissing={followupsResult.tableMissing}
      legacySummary={{
        lastFollowDate: customer.last_follow_date,
        lastFollowResult: customer.last_follow_result,
        nextFollowDate: customer.next_follow_date,
        remark: customer.remark,
      }}
    />
  );

  const samplesPanel = samples ? (
    <SamplePanel
      customer={customer.id}
      rows={samples.rows}
      pi={piOptions}
      orders={ordersResult.data
        .filter((o) => !o.is_refund_or_cancelled && o.customer_id === customer.id)
        .map(({ id, order_no }) => ({ id, order_no }))}
      initialPrefill={samplePrefill}
    />
  ) : (
    <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      样品与打样模块尚未启用，请先执行样品履约数据库迁移。
    </p>
  );

  const quotesPanel = (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-950">历史报价与成交价速查</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            汇总历史 PI / CI 报价及已成交工厂款均价，老客返单或二次询价时一眼对照。
          </p>
        </div>
        <Button
          href={`/trade-documents/new?type=pi&customer=${customer.id}`}
          variant="secondary"
          className="h-8 px-3 text-xs"
        >
          新建报价 PI
        </Button>
      </div>
      {panoramic.quoteHistory.length > 0 ? (
        <div className={`mt-3 ${tableShellClassName}`}>
          <table className="w-full min-w-[860px] table-fixed text-left text-sm">
            <colgroup>
              <col className="w-[11%]" />
              <col className="w-[17%]" />
              <col className="w-[14%]" />
              <col className="w-[21%]" />
              <col className="w-[8%]" />
              <col className="w-[12%]" />
              <col className="w-[9%]" />
              <col className="w-[8%]" />
            </colgroup>
            <thead className={tableHeadClassName}>
              <tr>
                <th className="px-4 py-2.5 font-medium">日期</th>
                <th className="px-4 py-2.5 font-medium">来源单据</th>
                <th className="px-4 py-2.5 font-medium">款号 / 型号</th>
                <th className="px-4 py-2.5 font-medium">品名描述</th>
                <th className="px-4 py-2.5 font-medium">数量</th>
                <th className="px-4 py-2.5 font-medium">报价 / 均价</th>
                <th className="px-4 py-2.5 font-medium">目录参考</th>
                <th className="px-4 py-2.5 font-medium">状态</th>
              </tr>
            </thead>
            <tbody>
              {panoramic.quoteHistory.map((row) => (
                <tr key={row.id} className={tableRowClassName}>
                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-600 tabular-nums">{formatDate(row.date)}</td>
                  <td className="truncate px-4 py-2.5">
                    <Link href={row.sourceHref} className="font-medium text-blue-700 hover:underline">
                      {row.source} · {row.sourceNo}
                    </Link>
                  </td>
                  <td className="truncate px-4 py-2.5 font-semibold text-slate-900" title={row.skuOrModel}>
                    {row.skuOrModel}
                  </td>
                  <td className="truncate px-4 py-2.5 text-slate-600" title={row.description}>
                    {row.description}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">{row.quantity}</td>
                  <td className="px-4 py-2.5 font-semibold text-slate-950 whitespace-nowrap tabular-nums">
                    {row.unitPriceText}
                  </td>
                  <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap tabular-nums">
                    {row.referenceCny !== null ? `¥${row.referenceCny}` : "-"}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <Badge>{row.status}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-3">
          <EmptyState message="暂无关联的 PI/CI 报价或工厂货号成交记录。" />
        </div>
      )}
    </div>
  );

  const ordersPanel = (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-950">历史订单列表</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            点击订单号可就地速览明细、收款与单据链；匹配规则为联系方式优先，次选姓名 + 国家。
          </p>
        </div>
        <Button href={`/orders/new?customer=${customer.id}`} className="h-8 px-3 text-xs">
          新增订单
        </Button>
      </div>
      {ordersResult.data.length ? (
        <div className={`mt-3 ${tableShellClassName}`}>
          <table className="w-full min-w-[960px] table-fixed text-left text-sm">
            <colgroup>
              <col className="w-[14%]" />
              <col className="w-[12%]" />
              <col className="w-[12%]" />
              <col className="w-[13%]" />
              <col className="w-[13%]" />
              <col className="w-[16%]" />
              <col className="w-[12%]" />
              <col className="w-[8%]" />
            </colgroup>
            <thead className={tableHeadClassName}>
              <tr>
                <th className="px-4 py-2.5 font-medium">订单编号 / 日期</th>
                <th className="px-4 py-2.5 font-medium">国家 / 品类</th>
                <th className="px-4 py-2.5 font-medium">金额 / 数量</th>
                <th className="px-4 py-2.5 font-medium">付款状态</th>
                <th className="px-4 py-2.5 font-medium">履约状态</th>
                <th className="px-4 py-2.5 font-medium">物流信息</th>
                <th className="px-4 py-2.5 font-medium">外贸单据</th>
                <th className="px-4 py-2.5 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {ordersResult.data.map((order) => {
                const linkedDocs = docsByOrder.get(order.id) ?? [];
                const logisticsHeadline = [order.shipping_method, order.shipping_company].filter(Boolean).join(" · ");
                return (
                  <tr key={order.id} className={tableRowClassName}>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <OrderQuickTrigger
                          orderId={order.id}
                          orderNo={order.order_no}
                          isCancelled={order.is_refund_or_cancelled}
                          legacyOrderNo={order.legacy_order_no}
                        />
                      </div>
                      <div className="mt-0.5 text-xs text-slate-400 tabular-nums">{formatDate(order.order_date)}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="truncate text-slate-800">{order.country ?? "-"}</div>
                      <div className="mt-0.5 truncate text-xs text-slate-500">{order.product_line ?? "-"}</div>
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">
                      <div className={`font-semibold ${order.is_refund_or_cancelled ? "text-slate-400 line-through" : "text-slate-950"}`}>
                        {formatRmb(Number(order.sales_amount_rmb ?? 0))}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">{formatNumber(order.quantity)} 件</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="truncate text-slate-800">
                        {order.is_refund_or_cancelled && "原单"}{formatPaymentStatus(order.payment_status, Number(order.deposit_amount_rmb ?? 0))}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">{formatPaymentCurrency(order.payment_currency)} {!order.is_refund_or_cancelled && <>余额 {computeOrderBalance(order).dueLabel ?? formatRmb(computeOrderBalance(order).balanceRmb)}{Number(order.sample_credit_applied_rmb)>0 && <> · 样费抵 {formatRmb(Number(order.sample_credit_applied_rmb))}</>}</>}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <ShippingStatusBadge value={order.shipping_status} cancelled={order.is_refund_or_cancelled} />
                      {order.shipping_date ? (
                        <div className="mt-1 text-xs text-slate-500 tabular-nums">{formatDate(order.shipping_date)}</div>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5" title={[logisticsHeadline, order.tracking_no].filter(Boolean).join(" / ")}>
                      <div className="truncate text-slate-800">{logisticsHeadline || "-"}</div>
                      {order.tracking_no ? (
                        <div className="group/copy mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                          <span className="truncate font-mono">{order.tracking_no}</span>
                          <CopyInlineButton value={order.tracking_no} label="复制单号" />
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5">
                      <OrderDocsCell cancelled={order.is_refund_or_cancelled} orderId={order.id} docs={linkedDocs} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Button href={`/orders/${order.id}/edit`} variant="secondary" className="h-7 px-2.5 text-xs">
                        编辑
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-3">
          <EmptyState message="暂无匹配订单" />
        </div>
      )}
    </div>
  );

  const assetsPanel = (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/40 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold tracking-tight text-slate-950">
              关联外贸单据（{panoramic.tradeDocuments.length}）
            </h2>
            <p className="mt-0.5 text-xs leading-5 text-slate-500">
              包含关联订单的及按客户名称/联系方式匹配到的 PI、CI 和装箱单（含未成单 PI）。
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              href={`/trade-documents/new?type=pi&customer=${customer.id}`}
              variant="secondary"
              className="h-7 shrink-0 px-2.5 text-xs"
            >
              + PI
            </Button>
            <Button
              href={`/trade-documents/new?type=ci&customer=${customer.id}`}
              variant="secondary"
              className="h-7 shrink-0 px-2.5 text-xs"
            >
              + CI
            </Button>
            <Button
              href={`/trade-documents/new?type=packing&customer=${customer.id}`}
              variant="secondary"
              className="h-7 shrink-0 px-2.5 text-xs"
            >
              + 装箱单
            </Button>
          </div>
        </div>
        {panoramic.tradeDocuments.length > 0 ? (
          <ul className="mt-3 divide-y divide-slate-200/70 rounded-xl border border-slate-200/80 bg-white px-3">
            {panoramic.tradeDocuments.slice(0, 12).map((doc) => {
              const isConverted = Boolean(doc.order_id) || convertedPiIds.has(doc.id);
              const pdfHref = tradeDocPdfHref({
                id: doc.id,
                status: doc.status,
                current_version: doc.current_version,
              });
              return (
                <li
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/trade-documents/${doc.id}`}
                      className="font-mono font-semibold text-blue-700 hover:underline"
                    >
                      {doc.document_no}
                    </Link>
                    <span className="ml-2 text-xs text-slate-500">
                      {DOCUMENT_TYPES[doc.document_type]} · {formatDate(doc.document_date)}
                    </span>
                  </div>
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
                        ? `v${doc.current_version}`
                        : doc.status === "void"
                          ? "作废"
                          : "草稿"}
                    </Badge>
                    <a
                      href={pdfHref}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-6 items-center rounded border border-blue-200 bg-blue-50 px-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      PDF
                    </a>
                    {doc.document_type === "pi" && doc.status !== "void" && doc.data?.document_purpose !== "sample" && doc.document_purpose !== "sample" && !isConverted ? (
                      <Link
                        href={`/orders/new?fromDoc=${doc.id}`}
                        className="inline-flex h-6 items-center rounded border border-emerald-200 bg-emerald-50 px-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        转订单
                      </Link>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="mt-3">
            <EmptyState message="暂无匹配的外贸单据。" />
          </div>
        )}
      </div>

      <div className="space-y-4">
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-slate-950">
                展厅选品询盘（{panoramic.inquiries.length}）
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                客户通过画册提交的 #INQ 选品单，支持直接转 PI 或录订单。
              </p>
            </div>
            <Button href="/catalog/shares?tab=inquiries" variant="secondary" className="h-7 px-2.5 text-xs">
              全部询盘台
            </Button>
          </div>
          {panoramic.inquiries.length > 0 ? (
            <div className="mt-3 space-y-2.5">
              {panoramic.inquiries.slice(0, 8).map((inq) => {
                const statusMap: Record<string, { label: string; tone: "info" | "warning" | "success" | "neutral" }> = {
                  new: { label: "新询盘", tone: "info" },
                  quoted: { label: "报价跟进", tone: "warning" },
                  ordered: { label: "已转订单", tone: "success" },
                  archived: { label: "已归档", tone: "neutral" },
                };
                const st = statusMap[inq.status] ?? statusMap.new;
                return (
                  <div
                    key={inq.id}
                    className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="font-mono text-slate-950">#{inq.shortCode}</strong>
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {inq.linkedPiId ? (
                          <Badge>{inquiryPiLabel(inq.piStatus, inq.piVersion)}</Badge>
                        ) : null}
                        <Badge>{inq.orderMode === "oem" ? "OEM定制" : "现货批发"}</Badge>
                        <span className="text-slate-400 tabular-nums">{formatDate(inq.createdAt)}</span>
                      </div>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {inq.totalStyles} 款 · {formatNumber(inq.totalPcs)} 件
                        {inq.estPrimaryTotal !== null
                          ? ` · ${inq.currencyPrimary} ${inq.estPrimaryTotal.toLocaleString("en-US")}`
                          : ""}
                      </span>
                    </div>
                    {inq.items.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] text-slate-600">
                        {inq.items.slice(0, 6).map((it, idx) => (
                          <span
                            key={`${it.orderCode}-${idx}`}
                            className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono"
                          >
                            #{it.orderCode}×{it.qty}
                          </span>
                        ))}
                        {inq.items.length > 6 ? (
                          <span className="self-center text-slate-400">等 {inq.items.length} 款</span>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {inq.linkedPiId ? (
                        <Link
                          href={`/trade-documents/${inq.linkedPiId}`}
                          className="inline-flex h-6 items-center rounded border border-blue-200 bg-blue-50 px-2 font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          查看 PI
                        </Link>
                      ) : (
                        <Link
                          href={`/trade-documents/new?type=pi&fromInquiry=${encodeURIComponent(inq.id)}`}
                          className="inline-flex h-6 items-center rounded border border-blue-200 bg-blue-50 px-2 font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          生成 PI
                        </Link>
                      )}
                      {inq.linkedOrderId ? (
                        <Link
                          href={`/orders/${inq.linkedOrderId}/edit`}
                          className="inline-flex h-6 items-center rounded border border-emerald-200 bg-emerald-50 px-2 font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          查看订单
                        </Link>
                      ) : (
                        <Link
                          href={`/orders/new?fromInquiry=${encodeURIComponent(inq.id)}`}
                          className="inline-flex h-6 items-center rounded border border-slate-200 bg-slate-50 px-2 font-medium text-slate-700 hover:bg-slate-100"
                        >
                          录订单
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 py-5 text-center text-xs text-slate-500">
              暂无关联到该客户的展厅选品询盘（#INQ）。
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-slate-950">
              已发手册链接（{panoramic.shareLinks.length}）
            </h2>
            <Button href={`/catalog/shares?customer=${customer.id}`} variant="secondary" className="h-8 px-3 text-xs">
              制作客户画册
            </Button>
          </div>
          {panoramic.shareLinks.length > 0 ? (
            <div className="mt-3 space-y-2">
              {panoramic.shareLinks.slice(0, 6).map((share) => (
                <div
                  key={share.id}
                  className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-slate-900">
                      {share.title} (#{share.shortCode})
                    </strong>
                    <Badge tone={share.viewCount > 0 ? "info" : "neutral"}>
                      打开 {share.viewCount} 次
                    </Badge>
                  </div>
                  {share.topClickedSkus.length > 0 ? (
                    <div className="mt-1.5 text-blue-700">
                      常看款：
                      {share.topClickedSkus
                        .slice(0, 3)
                        .map((x) => `${x.sku}(${x.count})`)
                        .join("、")}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 py-6 text-center text-xs text-slate-500">
              暂无匹配到该客户的手册分享链接。
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/40 p-4">
          <h2 className="text-base font-semibold tracking-tight text-slate-950">
            历史买过的工厂款号（{panoramic.purchasedSkus.length}）
          </h2>
          {panoramic.purchasedSkus.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {panoramic.purchasedSkus.slice(0, 16).map((sku) => (
                <div
                  key={sku.orderCode}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-2xs"
                >
                  <strong className="font-mono text-slate-900">#{sku.orderCode}</strong>
                  <span className="ml-1.5 text-slate-500 tabular-nums">
                    {sku.totalQty} 件 · {formatRmb(sku.totalSalesRmb)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 py-6 text-center text-xs text-slate-500">
              暂无已关联工厂款号的成交记录。
            </p>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <PageHeader
        title={customer.name}
        description={
          isProspect
            ? "意向客户（尚未下首单）：下首单后将按联系方式自动合并转正，保留全部跟进记录与单据。"
            : "客户全景档案：跟进时间线、历史报价/成交价、关联外贸单据、分享手册与历史订单。"
        }
        actions={
          <>
            <Button href={`/orders/new?customer=${customer.id}`}>新增订单</Button>
            <Button href={`/trade-documents/new?type=pi&customer=${customer.id}`} variant="secondary">
              制作 PI
            </Button>
            {catalogEnabled() ? (
              <Button href={`/catalog/shares?customer=${customer.id}`} variant="secondary">
                制作客户画册
              </Button>
            ) : null}
            <WaTemplatePicker
              contact={customer.contact}
              context={{
                customerName: customer.name,
                country: customer.country,
                shareToken: latestShare?.token ?? null,
                waChannel: customer.wa_channel ?? null,
                hotSkus: latestShare?.topClickedSkus.map((x) => x.sku) ?? [],
                piNo: latestPi?.document_no ?? null,
                sampleSku: latestSample?.sku_summary ?? null,
                trackingNo: latestSample?.tracking_no ?? null,
                unpaidRmb: risk.unpaidBalanceRmb,
              }}
            />
            {waHref ? (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                title="直接打开 WhatsApp 聊天"
                aria-label="直接打开 WhatsApp 聊天"
                className="inline-flex size-10 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50/70 text-emerald-700 transition hover:bg-emerald-100"
              >
                <MessageCircle className="size-4" aria-hidden />
              </a>
            ) : null}
            <Button href={`/customers/${customer.id}/edit`} variant="secondary">
              编辑资料
            </Button>
            <CustomerReturnLink>返回列表</CustomerReturnLink>
          </>
        }
      />

      <StatusNote
        configured={customerResult.configured}
        error={customerResult.error ?? ordersResult.error ?? followupsResult.error}
      />

      {error ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      ) : null}
      {created ? (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          意向客户已建档。你可以继续记录跟进、直接制作 PI，等客户下单时系统会自动合并转正。
        </div>
      ) : null}
      {exists ? (
        <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
          系统检测到相同联系方式/客户档案已存在，已自动为你跳转到原客户页，避免重复建档。
        </div>
      ) : null}
      {followupSaved ? (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          跟进时间线已更新。
        </div>
      ) : null}

      {/* Compact KPI Strip */}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 shadow-xs">
          <div className="text-xs text-slate-500">历史销售额</div>
          <div className="mt-1 text-xl font-bold text-slate-950 tabular-nums">
            {formatRmb(Number(customer.total_sales_rmb ?? 0))}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {formatNumber(customer.total_orders)} 单 · {formatNumber(customer.total_quantity)} 件
            {avgOrderValue > 0 ? ` · 客均 ${formatRmb(avgOrderValue)}` : ""}
          </div>
        </div>
        <div className={`rounded-2xl border px-4 py-3 shadow-xs ${risk.isUrgentShippedUnpaid ? "border-rose-200 bg-rose-50/40" : "border-slate-200/80 bg-white/95"}`}>
          <div className="text-xs text-slate-500">回款与履约状态</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {risk.isUrgentShippedUnpaid ? (
              <Badge tone="danger">已发未结 {formatRmb(risk.shippedUnpaidRmb)}</Badge>
            ) : risk.unpaidBalanceRmb > 0 ? (
              <Badge tone="warning">待收尾款 {formatRmb(risk.unpaidBalanceRmb)}</Badge>
            ) : (
              <Badge tone="success">{isProspect ? "无未结风险" : "尾款已结清"}</Badge>
            )}
            {risk.pendingShipCount > 0 ? <Badge tone="info">待发 {risk.pendingShipCount} 单</Badge> : null}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            {customer.customer_value_level} · {isProspect ? "意向未成单" : customer.repurchase_status} · {customer.repurchase_potential}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 shadow-xs">
          <div className="text-xs text-slate-500">下单节奏</div>
          <div className="mt-1 text-base font-bold text-slate-950 tabular-nums">
            最近 {formatDate(customer.last_order_date)}
          </div>
          <div className={`mt-0.5 text-xs tabular-nums ${overCycle ? "font-medium text-amber-700" : "text-slate-500"}`}>
            首单 {formatDate(customer.first_order_date)}
            {customer.days_since_last_order != null ? ` · 距今 ${customer.days_since_last_order} 天` : ""}
            {avgCycle != null ? ` · 惯常约 ${avgCycle} 天复购` : ""}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 shadow-xs">
          <div className="text-xs text-slate-500">跟进提醒</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Badge
              tone={
                customer.follow_priority === "优先跟进"
                  ? "danger"
                  : customer.follow_priority === "可跟进"
                    ? "warning"
                    : "neutral"
              }
            >
              {isProspect ? "意向跟进" : customer.follow_priority}
            </Badge>
            {due.status !== "none" ? (
              <Badge tone={due.status === "overdue" ? "danger" : due.status === "today" ? "warning" : "info"}>
                {due.label}
              </Badge>
            ) : null}
          </div>
          <div className="mt-0.5 truncate text-xs text-slate-500" title={customer.follow_suggestion ?? ""}>
            {customer.next_follow_date
              ? `下次 ${formatDate(customer.next_follow_date)}`
              : customer.follow_suggestion || "暂无下次提醒"}
          </div>
        </div>
      </section>

      {/* Compact Two-Column Key-Value Profile Summary */}
      <section className="mt-3 grid gap-3 rounded-2xl border border-slate-200/80 bg-white/95 p-4 text-xs shadow-xs lg:grid-cols-2">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
          <div>
            <dt className="text-slate-400">联系方式</dt>
            <dd className="group/copy mt-0.5 flex items-center gap-1 font-medium text-slate-900">
              <span className="truncate">{customer.contact ?? "-"}</span>
              {customer.contact ? <CopyInlineButton value={customer.contact} label="复制联系方式" /> : null}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">国家 / 渠道</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{customer.country ?? "-"}</dd>
          </div>
          <div>
            <dt className="text-slate-400">主要产品线</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{customer.main_product_line ?? "-"}</dd>
          </div>
          <div>
            <dt className="text-slate-400">默认单据抬头</dt>
            <dd className="mt-0.5 truncate font-medium text-slate-900" title={customer.default_buyer_name ?? ""}>
              {customer.default_buyer_name ?? "-"}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">默认币种 / 条款</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {[customer.default_currency, customer.default_incoterm, customer.default_payment_terms]
                .filter(Boolean)
                .join(" · ") || "-"}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">默认收货地址</dt>
            <dd className="mt-0.5 truncate font-medium text-slate-900" title={customer.default_buyer_address ?? ""}>
              {customer.default_buyer_address ?? "-"}
            </dd>
          </div>
        </dl>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-3 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4">
          <div>
            <dt className="text-slate-400">最后跟进</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {formatDate(customer.last_follow_date)}
              {customer.last_follow_result ? ` · ${customer.last_follow_result}` : ""}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">建议跟进动作</dt>
            <dd className="mt-0.5 truncate font-medium text-slate-900" title={customer.follow_suggestion ?? ""}>
              {customer.follow_suggestion ?? "-"}
            </dd>
          </div>
          <div className="col-span-2">
            <dt className="text-slate-400">常用国内货代 / 仓库</dt>
            <dd className="group/copy mt-0.5 flex items-start gap-1 text-slate-700">
              <span className="line-clamp-2 whitespace-pre-wrap">{customer.shipping_warehouse || "-"}</span>
              {customer.shipping_warehouse ? (
                <CopyInlineButton value={customer.shipping_warehouse} label="复制货代仓信息" />
              ) : null}
            </dd>
          </div>
          <div className="col-span-2">
            <dt className="text-slate-400">客户备注</dt>
            <dd className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-slate-700">{customer.remark ?? "-"}</dd>
          </div>
        </dl>

        <div className="col-span-full flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400">商机阶段：</span>
            <CustomerStageControl
              compact
              customerId={customer.id}
              totalOrders={customer.total_orders}
              initialStage={customer.pipeline_stage}
              initialLostReason={customer.lost_reason}
            />
            {customer.wa_channel ? (
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-medium text-slate-700">
                主号：{customer.wa_channel}
              </span>
            ) : null}
            {customer.lead_source ? (
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-medium text-slate-700">
                来源：{customer.lead_source}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {customerTags.length > 0 ? (
              customerTags.map((tag) => (
                <Link
                  key={tag}
                  href={`/customers?tag=${encodeURIComponent(tag)}`}
                  className="rounded-full border border-blue-200/80 bg-blue-50/80 px-2.5 py-0.5 text-[11px] font-medium text-blue-800 hover:bg-blue-100"
                >
                  #{tag}
                </Link>
              ))
            ) : (
              <Link
                href={`/customers/${customer.id}/edit`}
                className="text-slate-400 hover:text-blue-700 hover:underline"
              >
                + 添加标签 / 归属来源
              </Link>
            )}
          </div>
        </div>

        {secondaryContacts.length > 0 ? (
          <div className="col-span-full border-t border-slate-100 pt-3">
            <div className="text-slate-400">副联系人 / 多渠道账号（{secondaryContacts.length}）</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {secondaryContacts.map((sc) => {
                const scWa = sc.channel === "WhatsApp" || sc.channel === "电话" ? whatsAppHrefFromContact(sc.value) : null;
                return (
                  <div
                    key={sc.id}
                    className="group/copy inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-xs text-slate-800"
                  >
                    <Badge tone="neutral">{sc.role}</Badge>
                    <span className="text-slate-400">{sc.channel}</span>
                    <span className="font-medium text-slate-900">{sc.value}</span>
                    {sc.note ? <span className="text-slate-500">({sc.note})</span> : null}
                    <CopyInlineButton value={sc.value} label={`复制 ${sc.role} 联系方式`} />
                    {scWa ? (
                      <a
                        href={scWa}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-emerald-700 hover:underline"
                      >
                        WA
                      </a>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </section>

      <CustomerPanoramicTabs
        initialTab={initialTab}
        counts={{
          timeline: timelineEvents.length,
          samples: effectiveSamples.length,
          quotes: panoramic.quoteHistory.length,
          orders: ordersResult.data.length,
          assets:
            panoramic.tradeDocuments.length +
            panoramic.inquiries.length +
            panoramic.shareLinks.length +
            panoramic.purchasedSkus.length,
        }}
        followDueStatus={due.status}
        hasActiveSamples={hasActiveSamples}
        timelinePanel={timelinePanel}
        samplesPanel={samplesPanel}
        quotesPanel={quotesPanel}
        ordersPanel={ordersPanel}
        assetsPanel={assetsPanel}
      />
    </>
  );
}

function formatPaymentStatus(paymentStatus: string, depositAmount: number) {
  return paymentStatus === "定金"
    ? `定金 ${depositAmount > 0 ? formatRmb(depositAmount) : ""}`.trim()
    : "已付全款";
}
