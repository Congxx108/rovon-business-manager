import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { catalogEnabled } from "@/lib/catalog/dataSource";
import { CustomerFollowupPanel } from "@/components/customer-followup-panel";
import {
  CustomerPanoramicTabs,
  type CustomerPanoramicTabKey,
} from "@/components/customer-panoramic-tabs";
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
import {
  getCustomerById,
  getCustomerFollowups,
  getCustomerPanoramicData,
  getOrdersForCustomer,
} from "@/lib/data";
import { classifyFollowDue, whatsAppHrefFromContact } from "@/lib/followups";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { formatPaymentCurrency } from "@/lib/payment";
import { DOCUMENT_TYPES } from "@/lib/trade-documents/model";

export const dynamic = "force-dynamic";

function resolveInitialTab(tab?: string): CustomerPanoramicTabKey {
  if (tab === "quotes" || tab === "orders" || tab === "assets") return tab;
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
  }>;
}) {
  const { id } = await params;
  const { created, exists, followupSaved, error, tab } = await searchParams;
  const customerResult = await getCustomerById(id);
  const customer = customerResult.data;
  if (!customer) notFound();

  const [ordersResult, followupsResult] = await Promise.all([
    getOrdersForCustomer(customer),
    getCustomerFollowups(customer.id),
  ]);
  const panoramic = await getCustomerPanoramicData(customer, ordersResult.data);
  const waHref = whatsAppHrefFromContact(customer.contact);
  const due = classifyFollowDue(customer.next_follow_date);
  const isProspect = Number(customer.total_orders ?? 0) === 0;
  const initialTab = followupSaved ? "timeline" : resolveInitialTab(tab);

  const timelinePanel = (
    <CustomerFollowupPanel
      embedded
      customerId={customer.id}
      followups={followupsResult.data}
      tableMissing={followupsResult.tableMissing}
      legacySummary={{
        lastFollowDate: customer.last_follow_date,
        lastFollowResult: customer.last_follow_result,
        nextFollowDate: customer.next_follow_date,
        remark: customer.remark,
      }}
    />
  );

  const quotesPanel = (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-950">历史报价与成交价速查</h2>
          <p className="mt-1 text-sm text-slate-500">
            自动汇总历史上给该客户做过的 PI / CI 报价及已成交工厂款均价，老客返单或二次询价时一眼对照，避免报价前后打架。
          </p>
        </div>
        <Button
          href={`/trade-documents/new?type=pi&customer=${customer.id}`}
          variant="secondary"
          className="h-9 px-3 text-xs"
        >
          新建报价 PI
        </Button>
      </div>
      {panoramic.quoteHistory.length > 0 ? (
        <div className={`mt-4 ${tableShellClassName}`}>
          <table className="w-full min-w-[920px] text-left text-sm">
            <thead className={tableHeadClassName}>
              <tr>
                <th className="px-4 py-2.5 font-medium">日期</th>
                <th className="px-4 py-2.5 font-medium">来源单据</th>
                <th className="px-4 py-2.5 font-medium">款号 / 型号</th>
                <th className="px-4 py-2.5 font-medium">品名描述</th>
                <th className="px-4 py-2.5 text-right font-medium">数量</th>
                <th className="px-4 py-2.5 text-right font-medium">报价 / 成交均价</th>
                <th className="px-4 py-2.5 text-right font-medium">工厂目录参考价</th>
                <th className="px-4 py-2.5 font-medium">状态</th>
              </tr>
            </thead>
            <tbody>
              {panoramic.quoteHistory.map((row) => (
                <tr key={row.id} className={tableRowClassName}>
                  <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">{formatDate(row.date)}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <Link href={row.sourceHref} className="font-medium text-blue-700 hover:underline">
                      {row.source} · {row.sourceNo}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5 font-semibold text-slate-900">{row.skuOrModel}</td>
                  <td className="max-w-[240px] truncate px-4 py-2.5 text-slate-600" title={row.description}>
                    {row.description}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">{row.quantity}</td>
                  <td className="px-4 py-2.5 text-right font-semibold text-slate-950 whitespace-nowrap tabular-nums">
                    {row.unitPriceText}
                  </td>
                  <td className="px-4 py-2.5 text-right text-slate-500 whitespace-nowrap tabular-nums">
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
        <div className="mt-4">
          <EmptyState message="暂无关联的 PI/CI 报价或工厂货号成交记录。" />
        </div>
      )}
    </div>
  );

  const ordersPanel = (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-950">历史订单列表</h2>
          <p className="mt-1 text-sm text-slate-500">
            匹配规则：有联系方式时按联系方式匹配；没有联系方式时按客户名 + 国家/渠道匹配。
          </p>
        </div>
        <Button href={`/orders/new?customer=${customer.id}`} className="h-9 px-3 text-xs">
          新增订单
        </Button>
      </div>
      {ordersResult.data.length ? (
        <div className={`mt-4 ${tableShellClassName}`}>
          <table className="w-full min-w-[1500px] table-fixed text-left text-sm [&_td]:whitespace-nowrap">
            <colgroup>
              <col className="w-[90px]" />
              <col className="w-[130px]" />
              <col className="w-[100px]" />
              <col className="w-[90px]" />
              <col className="w-[80px]" />
              <col className="w-[120px]" />
              <col className="w-[100px]" />
              <col className="w-[100px]" />
              <col className="w-[100px]" />
              <col className="w-[90px]" />
              <col className="w-[130px]" />
              <col className="w-[150px]" />
              <col className="w-[100px]" />
              <col className="w-[100px]" />
            </colgroup>
            <thead className={tableHeadClassName}>
              <tr>
                <th className="px-4 py-3 font-medium">订单日期</th>
                <th className="px-4 py-3 font-medium">订单编号</th>
                <th className="px-4 py-3 font-medium">国家/渠道</th>
                <th className="px-4 py-3 font-medium">产品线</th>
                <th className="px-4 py-3 text-right font-medium">数量</th>
                <th className="px-4 py-3 text-right font-medium">销售额RMB</th>
                <th className="px-4 py-3 font-medium">订单状态</th>
                <th className="px-4 py-3 font-medium">付款状态</th>
                <th className="px-4 py-3 font-medium">发货状态</th>
                <th className="px-4 py-3 font-medium">物流方式</th>
                <th className="px-4 py-3 font-medium">物流/快运公司</th>
                <th className="px-4 py-3 font-medium">物流单号/货运单号</th>
                <th className="px-4 py-3 font-medium">发货日期</th>
                <th className="px-4 py-3 font-medium">取消/退款</th>
              </tr>
            </thead>
            <tbody>
              {ordersResult.data.map((order) => (
                <tr key={order.id} className={tableRowClassName}>
                  <td className="px-4 py-3 tabular-nums">{formatDate(order.order_date)}</td>
                  <td className="truncate px-4 py-3 font-medium" title={order.order_no}>
                    <Link href={`/orders/${order.id}/edit`} className="text-blue-700 hover:underline">
                      {order.order_no}
                    </Link>
                  </td>
                  <td className="truncate px-4 py-3" title={order.country ?? ""}>
                    {order.country ?? "-"}
                  </td>
                  <td className="truncate px-4 py-3" title={order.product_line ?? ""}>
                    {order.product_line ?? "-"}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatNumber(order.quantity)}</td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">
                    {formatRmb(Number(order.sales_amount_rmb ?? 0))}
                  </td>
                  <td className="px-4 py-3">{order.order_status}</td>
                  <td className="px-4 py-3">
                    {formatPaymentStatus(
                      order.payment_status,
                      Number(order.deposit_amount_rmb ?? 0),
                      order.payment_currency
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <ShippingStatusBadge value={order.shipping_status} />
                  </td>
                  <td className="truncate px-4 py-3" title={order.shipping_method ?? ""}>
                    {order.shipping_method ?? "-"}
                  </td>
                  <td className="truncate px-4 py-3" title={order.shipping_company ?? ""}>
                    {order.shipping_company ?? "-"}
                  </td>
                  <td className="truncate px-4 py-3" title={order.tracking_no ?? ""}>
                    {order.tracking_no ?? "-"}
                  </td>
                  <td className="px-4 py-3 tabular-nums">{formatDate(order.shipping_date)}</td>
                  <td className="px-4 py-3">
                    {order.is_refund_or_cancelled ? <Badge tone="danger">取消/退款</Badge> : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-4">
          <EmptyState message="暂无匹配订单" />
        </div>
      )}
    </div>
  );

  const assetsPanel = (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/40 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold tracking-tight text-slate-950">
              关联外贸单据（{panoramic.tradeDocuments.length}）
            </h2>
            <p className="mt-0.5 text-xs leading-5 text-slate-500">
              包含关联订单的及按客户名称/联系方式匹配到的 PI、CI 和装箱单（含未成单 PI）。
            </p>
          </div>
          <Button
            href={`/trade-documents/new?type=pi&customer=${customer.id}`}
            variant="secondary"
            className="h-8 shrink-0 px-3 text-xs"
          >
            制作 PI
          </Button>
        </div>
        {panoramic.tradeDocuments.length > 0 ? (
          <ul className="mt-3 divide-y divide-slate-200/70 rounded-xl border border-slate-200/80 bg-white px-3">
            {panoramic.tradeDocuments.slice(0, 10).map((doc) => (
              <li
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
              >
                <div className="min-w-0">
                  <Link
                    href={`/trade-documents/${doc.id}`}
                    className="font-semibold text-blue-700 hover:underline"
                  >
                    {doc.document_no}
                  </Link>
                  <span className="ml-2 text-xs text-slate-500">
                    {DOCUMENT_TYPES[doc.document_type]} · {formatDate(doc.document_date)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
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
                      ? `已出具 v${doc.current_version}`
                      : doc.status === "void"
                        ? "已作废"
                        : "草稿"}
                  </Badge>
                  {doc.document_type === "pi" && doc.status !== "void" && !doc.order_id ? (
                    <Link
                      href={`/orders/new?fromDoc=${doc.id}`}
                      className="text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      转正式订单
                    </Link>
                  ) : null}
                </div>
              </li>
            ))}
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
            <h2 className="text-base font-semibold tracking-tight text-slate-950">
              已发手册链接（{panoramic.shareLinks.length}）
            </h2>
            <Button href="/catalog?module=catalog" variant="secondary" className="h-8 px-3 text-xs">
              去产品手册发册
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
                  <strong className="text-slate-900">{sku.orderCode}</strong>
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
    <AppShell>
      <PageHeader
        title={customer.name}
        description={
          isProspect
            ? "意向客户（尚未下首单）：下首单后将按联系方式自动合并转正，保留全部跟进记录与单据。"
            : "客户全景档案：跟进时间线、历史报价/成交价、关联外贸单据、分享手册与历史订单。"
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

      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        <Button href={`/orders/new?customer=${customer.id}`}>新增订单</Button>
        <Button href={`/trade-documents/new?type=pi&customer=${customer.id}`} variant="secondary">
          制作 PI
        </Button>
        {catalogEnabled() && <Button href={`/catalog?module=catalog&customer=${customer.id}`} variant="secondary">制作客户画册</Button>}
        {waHref ? (
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center justify-center rounded-xl border border-emerald-300 bg-emerald-50 px-4 text-sm font-semibold text-emerald-800 shadow-xs transition hover:bg-emerald-100"
          >
            WhatsApp 直聊
          </a>
        ) : null}
        <Button href={`/customers/${customer.id}/edit`} variant="secondary">
          编辑资料 / 默认单据
        </Button>
        <Button href="/customers" variant="ghost">
          返回客户列表
        </Button>
        {isProspect ? <Badge tone="info">意向未成单</Badge> : null}
        {due.status === "overdue" ? <Badge tone="danger">{due.label}</Badge> : null}
        {due.status === "today" ? <Badge tone="warning">{due.label}</Badge> : null}
      </div>

      <section className="grid gap-5 lg:grid-cols-3">
        <InfoPanel
          title="基础信息与默认单据"
          items={[
            ["联系方式", customer.contact ?? "-"],
            ["国家/渠道", customer.country ?? "-"],
            ["主要产品线", customer.main_product_line ?? "-"],
            ["默认单据抬头", customer.default_buyer_name ?? "-"],
            ["默认收货地址", customer.default_buyer_address ?? "-"],
            [
              "默认币种 / 条款",
              [customer.default_currency, customer.default_incoterm, customer.default_payment_terms]
                .filter(Boolean)
                .join(" · ") || "-",
            ],
          ]}
        />
        <InfoPanel
          title="自动统计"
          items={[
            [
              "首单 / 最近下单",
              `${formatDate(customer.first_order_date)} / ${formatDate(customer.last_order_date)}`,
            ],
            ["历史订单数", formatNumber(customer.total_orders)],
            ["历史购买总数量", formatNumber(customer.total_quantity)],
            ["历史销售额RMB", formatRmb(Number(customer.total_sales_rmb ?? 0))],
            ["复购状态", isProspect ? "意向未成单" : customer.repurchase_status],
            [
              "价值等级 / 复购潜力",
              `${customer.customer_value_level} · ${customer.repurchase_potential}`,
            ],
          ]}
        />
        <InfoPanel
          title="最新跟进状态"
          items={[
            ["跟进优先级", isProspect ? "意向跟进" : customer.follow_priority],
            ["建议跟进动作", customer.follow_suggestion ?? "-"],
            ["最后跟进日期", formatDate(customer.last_follow_date)],
            ["最后跟进结果", customer.last_follow_result ?? "-"],
            [
              "下次联系日期",
              customer.next_follow_date
                ? `${formatDate(customer.next_follow_date)}${due.label ? `（${due.label}）` : ""}`
                : "-",
            ],
            ["备注", customer.remark ?? "-"],
          ]}
        />
      </section>

      <CustomerPanoramicTabs
        initialTab={initialTab}
        counts={{
          followups: followupsResult.data.length,
          quotes: panoramic.quoteHistory.length,
          orders: ordersResult.data.length,
          assets:
            panoramic.tradeDocuments.length +
            panoramic.shareLinks.length +
            panoramic.purchasedSkus.length,
        }}
        followDueStatus={due.status}
        timelinePanel={timelinePanel}
        quotesPanel={quotesPanel}
        ordersPanel={ordersPanel}
        assetsPanel={assetsPanel}
      />
    </AppShell>
  );
}

function InfoPanel({ title, items }: { title: string; items: Array<[string, string]> }) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm shadow-slate-200/70 transition duration-200 hover:shadow-md hover:shadow-slate-200/70">
      <h2 className="text-base font-semibold tracking-tight">{title}</h2>
      <div className="mt-4 space-y-2.5">
        {items.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2">
            <div className="text-xs text-slate-500">{label}</div>
            <div className="mt-0.5 text-sm font-medium text-slate-950 break-words">{value}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function formatPaymentStatus(
  paymentStatus: string,
  depositAmount: number,
  paymentCurrency?: string | null
) {
  const status =
    paymentStatus === "定金"
      ? `定金 ${depositAmount > 0 ? formatRmb(depositAmount) : ""}`.trim()
      : "已付全款";
  return paymentCurrency ? `${status} / ${formatPaymentCurrency(paymentCurrency)}` : status;
}
