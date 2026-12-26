import Image from "next/image";
import Link from "next/link";
import { PackageCheck } from "lucide-react";
import { FilterForm, LinkProgress } from "@/components/list-feedback";
import { PageHeader } from "@/components/page-header";
import { SampleCreateTrigger } from "@/components/sample-create-trigger";
import { SamplePanel } from "@/components/sample-panel";
import {
  Badge,
  Button,
  FilterBar,
  inputClassName,
  labelClassName,
  tableHeadClassName,
  tableRowClassName,
} from "@/components/ui";
import { factoryImageSrc } from "@/lib/catalog/catalogAssetUrl";
import { requireUser } from "@/lib/auth";
import { hongKongToday } from "@/lib/followups";
import { formatRmb } from "@/lib/format";
import { readSampleTabCounts, readSamples, SAMPLE_TABS, type SampleTab } from "@/lib/sample-server";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const TAB_TONES: Record<SampleTab, "neutral" | "warning" | "danger" | "success"> = {
  全部: "neutral",
  进行中: "neutral",
  待寄出: "warning",
  寄出待反馈: "warning",
  需修改: "danger",
  待收样费: "warning",
  可抵扣余额: "success",
};

function sampleStatusTone(status: string): "neutral" | "success" | "warning" | "danger" | "info" {
  switch (status) {
    case "确认满意":
      return "success";
    case "需修改":
      return "danger";
    case "已寄出":
    case "客户已收":
      return "info";
    case "准备中":
      return "warning";
    default:
      return "neutral";
  }
}

function feeStatusTone(status: string): "neutral" | "success" | "warning" | "danger" | "info" {
  switch (status) {
    case "已收样费":
    case "已抵扣":
      return "success";
    case "待收样费":
      return "warning";
    case "已退还":
      return "info";
    default:
      return "neutral";
  }
}

function sampleListHref(tab: string, q?: string, page?: number) {
  const params = new URLSearchParams();
  if (tab && tab !== "全部") params.set("tab", tab);
  if (q?.trim()) params.set("q", q.trim());
  if (page && page > 0) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/samples?${qs}` : "/samples";
}

export default async function Samples({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; page?: string; tab?: string; q?: string }>;
}) {
  await requireUser();
  const { id, page, tab: rawTab = "全部", q: rawQ = "" } = await searchParams;
  const tab: SampleTab = SAMPLE_TABS.includes(rawTab as SampleTab) ? (rawTab as SampleTab) : "全部";
  const q = rawQ.trim();
  const index = Math.max(0, Math.trunc(Number(page) || 0));

  const [result, tabCounts] = await Promise.all([
    isSupabaseConfigured() ? readSamples(undefined, id, index, id ? "全部" : tab, id ? "" : q) : null,
    id ? Promise.resolve(null) : readSampleTabCounts(),
  ]);

  if (!result) {
    return (
      <div className="space-y-4">
        <PageHeader title="样品管理" description="跟踪打样、寄送、客户确认与样费抵扣" />
        <div className="ui-panel p-6 text-sm text-slate-600">样品管理尚未启用，请先执行 Phase 1 数据库迁移。</div>
      </div>
    );
  }

  if (id) {
    const s = result.rows[0];
    if (!s) {
      return (
        <div className="space-y-4">
          <PageHeader title="样品详情" actionHref="/samples" actionLabel="返回样品列表" />
          <div className="ui-panel p-8 text-center text-sm text-slate-600">
            未找到该样品记录，<Link className="font-medium text-blue-700 hover:underline" href="/samples">返回样品列表</Link>
          </div>
        </div>
      );
    }
    const db = getSupabaseAdminClient();
    const [pi, orders] = await Promise.all([
      db
        .from("trade_documents")
        .select("id,document_no")
        .eq("customer_id", s.customer_id)
        .eq("document_type", "pi")
        .order("document_date", { ascending: false }),
      db
        .from("orders")
        .select("id,order_no")
        .eq("customer_id", s.customer_id)
        .eq("is_refund_or_cancelled", false)
        .order("order_date", { ascending: false }),
    ]);
    return (
      <div className="space-y-4">
        <PageHeader
          title={s.customer_name + " · " + (s.sample_no || "历史样品")}
          description="查看样品版本记录、客户反馈与样费抵扣流水"
          actions={
            <Button href="/samples" variant="secondary">
              返回全部样品
            </Button>
          }
        />
        <SamplePanel
          customer={s.customer_id}
          rows={[s]}
          pi={pi.data ?? []}
          orders={orders.data ?? []}
          expanded
        />
      </div>
    );
  }

  const today = hongKongToday();
  const hasFilter = Boolean(q || tab !== "全部");
  const totalPages = Math.max(1, Math.ceil(result.total / 25));

  return (
    <div className="space-y-4">
      <PageHeader
        title="样品管理"
        description="跟踪打样、寄送、客户确认与样费抵扣"
        actions={<SampleCreateTrigger />}
      />

      <div className="order-status-links flex flex-wrap items-center gap-2" role="navigation" aria-label="样品状态视图">
        {SAMPLE_TABS.map((t) => {
          const isActive = t === tab;
          const tone = TAB_TONES[t];
          const count = tabCounts?.[t];
          const activeLook =
            tone === "danger"
              ? "border-rose-700 bg-rose-700 text-white shadow-sm"
              : tone === "warning"
                ? "border-amber-700 bg-amber-700 text-white shadow-sm"
                : tone === "success"
                  ? "border-emerald-700 bg-emerald-700 text-white shadow-sm"
                  : "border-[#0f274a] bg-[#0f274a] text-white shadow-sm";
          const countPill = isActive
            ? "bg-white/20 text-white"
            : tone === "danger" && (count ?? 0) > 0
              ? "bg-rose-100 text-rose-700"
              : tone === "warning" && (count ?? 0) > 0
                ? "bg-amber-100 text-amber-800"
                : tone === "success" && (count ?? 0) > 0
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-slate-100 text-slate-600";

          return (
            <Link
              key={t}
              href={sampleListHref(t, q)}
              aria-current={isActive ? "page" : undefined}
              className={`inline-flex h-9 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition ${
                isActive
                  ? activeLook
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <LinkProgress />
              <span>{t}</span>
              {typeof count === "number" ? (
                <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${countPill}`}>
                  {count}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>

      <FilterBar className="list-filter-panel !mb-0">
        <FilterForm
          key={`${tab}:${q}`}
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          action="/samples"
        >
          {tab !== "全部" ? <input type="hidden" name="tab" value={tab} /> : null}
          <label className={`${labelClassName} min-w-0 flex-1`}>
            <span className="block text-xs font-medium text-slate-600">搜索样品</span>
            <input
              name="q"
              defaultValue={q}
              placeholder="搜索样品编号、客户名称、国家、款号或跟单邮箱"
              className={`${inputClassName} block`}
            />
          </label>
          <div className="flex shrink-0 items-center gap-2">
            <Button type="submit">筛选</Button>
            {q ? (
              <Button href={sampleListHref(tab)} variant="secondary">
                清除搜索
              </Button>
            ) : tab !== "全部" ? (
              <Button href="/samples" variant="secondary">
                查看全部
              </Button>
            ) : null}
          </div>
        </FilterForm>
      </FilterBar>

      <div className="ui-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="ui-table w-full min-w-[780px] text-left text-sm">
            <thead className={tableHeadClassName}>
              <tr>
                <th className="px-4 py-3">样品编号 / 客户</th>
                <th className="px-4 py-3">款式与版本</th>
                <th className="px-4 py-3">状态</th>
                <th className="px-4 py-3">承诺寄样</th>
                <th className="px-4 py-3">样费与可抵扣</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map((s) => {
                const overdueShip =
                  Boolean(s.promised_ship_date) && s.status === "准备中" && s.promised_ship_date < today;
                return (
                  <tr key={s.id} className={tableRowClassName}>
                    <td className="px-4 py-3">
                      <Link className="font-semibold text-blue-700 hover:underline" href={"/samples?id=" + s.id}>
                        {s.sample_no || "历史样品"}
                      </Link>
                      <div className="mt-0.5 text-xs text-slate-500">
                        <Link className="hover:text-slate-900 hover:underline" href={`/customers/${s.customer_id}?tab=samples`}>
                          {s.customer_name}
                        </Link>
                        {s.country ? ` · ${s.country}` : ""}
                      </div>
                    </td>
                    <td className="max-w-[280px] px-4 py-3">
                      <div className="flex items-center gap-3">
                        {s.catalog_snapshot?.imageUrl ? (
                          <Image
                            unoptimized
                            className="size-10 shrink-0 rounded-lg border border-slate-200 object-cover"
                            alt=""
                            width={40}
                            height={40}
                            src={factoryImageSrc(s.catalog_snapshot.imageUrl, 0, "thumb")}
                          />
                        ) : null}
                        <div className="min-w-0">
                          <div className="break-words font-medium text-slate-900">{s.sku_summary || "未填写款式摘要"}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                              V{s.revisions[0]?.revision_no ?? 1}
                            </span>
                            {s.sample_type ? <span>{s.sample_type}</span> : null}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={sampleStatusTone(s.status)}>{s.status}</Badge>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <span className={overdueShip ? "font-semibold text-rose-700" : "text-slate-700"}>
                        {s.promised_ship_date || "—"}
                      </span>
                      {overdueShip ? <div className="mt-0.5 text-xs text-rose-600">已逾承诺寄样日</div> : null}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <div className="flex items-center gap-2">
                        <Badge tone={feeStatusTone(s.fee_status)}>{s.fee_status}</Badge>
                        <span className="font-medium text-slate-800">{formatRmb(s.sample_fee_rmb)}</span>
                      </div>
                      <div className="mt-1 text-xs text-emerald-700">可抵扣 {formatRmb(s.available)}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700"
                        href={"/samples?id=" + s.id}
                      >
                        详情 / 编辑
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {result.rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center">
            <div className="flex size-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
              <PackageCheck className="size-5" aria-hidden />
            </div>
            <div className="text-sm font-medium text-slate-800">
              {hasFilter ? "当前筛选条件下暂无样品记录" : "还没有登记任何样品记录"}
            </div>
            <p className="max-w-md text-xs leading-5 text-slate-500">
              {hasFilter
                ? "试试切换其他状态标签或清空搜索关键词。"
                : "点击右上角「为客户新增样品」，选择客户后即可创建打样版本、记录寄送单号与样费抵扣。"}
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
              {hasFilter ? (
                <Button href="/samples" variant="secondary">
                  查看全部样品
                </Button>
              ) : (
                <SampleCreateTrigger variant="secondary" />
              )}
            </div>
          </div>
        ) : null}

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-xs text-slate-500">
          <span className="tabular-nums">
            共 <strong className="font-semibold text-slate-700">{result.total}</strong> 条记录
            {result.total > 25 ? ` · 第 ${index + 1} / ${totalPages} 页` : ""}
          </span>
          <div className="flex items-center gap-2">
            {index > 0 ? (
              <Link
                href={sampleListHref(tab, q, index - 1)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50"
              >
                上一页
              </Link>
            ) : null}
            {(index + 1) * 25 < result.total ? (
              <Link
                href={sampleListHref(tab, q, index + 1)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50"
              >
                下一页
              </Link>
            ) : null}
          </div>
        </footer>
      </div>
    </div>
  );
}
