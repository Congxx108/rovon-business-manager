import Link from "next/link";
import { Factory } from "lucide-react";
import { FilterForm, LinkProgress } from "@/components/list-feedback";
import { OrderAttachmentsPanel } from "@/components/order-attachments-panel";
import { PageHeader } from "@/components/page-header";
import { ProductionEditor, SheetActions } from "@/components/production-editor";
import {
  Badge,
  Button,
  FilterBar,
  inputClassName,
  tableHeadClassName,
  tableRowClassName,
} from "@/components/ui";
import { WaTemplatePicker } from "@/components/wa-template-picker";
import { requireUser } from "@/lib/auth";
import { hongKongToday } from "@/lib/followups";
import { deliveryLabel } from "@/lib/fulfillment";
import { stages, type Task } from "@/lib/production/model";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";
import type { OrderItem } from "@/lib/types";

export const dynamic = "force-dynamic";

type ProductionView = "all" | "unscheduled" | "active" | "blocked" | "urgent" | "done";

type Filters = {
  order?: string;
  task?: string;
  factory?: string;
  owner?: string;
  type?: string;
  stage?: string;
  blocked?: string;
  view?: string;
  page?: string;
};

type BoardLine = { code: string; allocated: number; passed: number; repair: number; colors: string };

const missing = (
  <div className="space-y-4">
    <PageHeader title="生产跟单" description="跟踪工厂排产拆单、生产进度、缺料阻塞与客户交期" />
    <div className="ui-panel p-6 text-sm text-slate-600">
      生产跟单尚未启用，请按顺序执行 Phase 1 和 Phase 2 迁移。
    </div>
  </div>
);

const link = "text-blue-700 hover:underline";

function normalizeView(f: Filters): ProductionView {
  if (f.view && ["all", "unscheduled", "active", "blocked", "urgent", "done"].includes(f.view)) {
    return f.view as ProductionView;
  }
  if (f.blocked) return "blocked";
  return "all";
}

function stageTone(stage: string): "neutral" | "success" | "warning" | "danger" | "info" {
  switch (stage) {
    case "已完工":
      return "success";
    case "暂停":
      return "danger";
    case "验货/返工":
      return "warning";
    case "生产中":
    case "备料/产前样":
      return "info";
    default:
      return "neutral";
  }
}

function productionHref(
  view: ProductionView,
  filters: Pick<Filters, "factory" | "owner" | "type" | "stage">,
  page?: number,
) {
  const params = new URLSearchParams();
  if (view !== "all") params.set("view", view);
  if (filters.type) params.set("type", filters.type);
  if (filters.factory?.trim()) params.set("factory", filters.factory.trim());
  if (filters.owner?.trim()) params.set("owner", filters.owner.trim());
  if (filters.stage) params.set("stage", filters.stage);
  if (page && page > 0) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/production?${qs}` : "/production";
}

function createProductionQuery(view: ProductionView, soonDate: string, headOnly: boolean) {
  const db = getSupabaseAdminClient();
  let query = headOnly
    ? db.from("production_board").select("order_id", { count: "exact", head: true })
    : db.from("production_board").select("*", { count: "exact" });
  switch (view) {
    case "unscheduled":
      query = query.eq("stage", "待排产");
      break;
    case "active":
      query = query.in("stage", ["备料/产前样", "生产中", "验货/返工"]);
      break;
    case "blocked":
      query = query.eq("blocked", true);
      break;
    case "urgent":
      query = query.lte("promised_delivery_date", soonDate).neq("stage", "已完工");
      break;
    case "done":
      query = query.eq("stage", "已完工");
      break;
  }
  return query;
}

async function Schedule({ id, selected }: { id: string; selected?: string }) {
  const db = getSupabaseAdminClient();
  const [parent, tasks, drawings] = await Promise.all([
    db
      .from("orders")
      .select(
        "id,order_no,owner_email,contact,sample_confirmation,customization_notes,source_sample_id,source_sample_revision,promised_delivery_date,shipping_status,is_refund_or_cancelled,order_items(id,sort_order,quantity,supply_mode,catalog_snapshot,manual_code,product_line,color_breakdown)",
      )
      .eq("id", id)
      .eq("fulfillment_mode", "production")
      .maybeSingle(),
    db
      .from("production_tasks")
      .select(
        "*,production_task_items(*),production_task_versions(version,issued_by,issued_at,change_summary)",
      )
      .eq("order_id", id)
      .order("task_no"),
    db
      .from("order_attachments")
      .select("id,file_name")
      .eq("order_id", id)
      .eq("category", "生产工艺图")
      .like("mime_type", "image/%"),
  ]);
  if (tasks.error?.code === "PGRST205") return missing;
  const o = parent.data;
  if (!o || parent.error || tasks.error || drawings.error) {
    return (
      <div className="space-y-4">
        <PageHeader title="生产排产" actions={<Button href="/production" variant="secondary">返回生产跟单</Button>} />
        <div className="ui-panel p-6 text-sm text-slate-600">请核对生产订单、数据库迁移和网络连接。</div>
      </div>
    );
  }
  const sample = o.source_sample_id
    ? await db.from("customer_samples").select("sample_no").eq("id", o.source_sample_id).maybeSingle()
    : null;
  const reference = sample?.data?.sample_no
    ? sample.data.sample_no + " · V" + o.source_sample_revision
    : o.sample_confirmation?.split(" · ").slice(0, 2).join(" · ");
  const all = tasks.data as Task[];
  const styles = (o.order_items as OrderItem[])
    .filter((i) => i.supply_mode !== "spot")
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((i) => ({
      id: i.id,
      code: i.catalog_snapshot?.orderCode || i.manual_code || i.product_line,
      quantity: i.quantity,
      mode: i.supply_mode!,
      colors: i.color_breakdown ?? null,
      allocated: all
        .flatMap((t) => t.production_task_items)
        .reduce((n, l) => n + (l.order_item_id === i.id ? l.allocated_qty : 0), 0),
    }));
  const base = "/production?order=" + id;
  const task = all.find((t) => t.id === selected);
  const editable = !o.is_refund_or_cancelled && ["未发货", "备货中", "部分发货"].includes(o.shipping_status);
  const active = task ?? (selected === "new" ? undefined : all[0]);
  const release = active?.stage === "已完工" && !o.is_refund_or_cancelled;
  return (
    <div className="space-y-4 text-sm">
      <PageHeader
        title={`${o.order_no} · 按工厂安排生产`}
        description={`客户交期 ${o.promised_delivery_date || "未定"} · ${deliveryLabel(o)}`}
        actions={
          <>
            <Button href={"/orders/" + id + "/edit"} variant="secondary">
              编辑订单
            </Button>
            <Button href="/production" variant="secondary">
              返回生产跟单
            </Button>
          </>
        }
      />
      <section className="ui-panel p-5">
        <div className="mb-3 flex flex-wrap gap-2 text-xs text-slate-600">
          {styles.length ? (
            styles.map((s) => (
              <span key={s.id} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 tabular-nums">
                <strong className="font-semibold text-slate-800">{s.code}</strong> 已分配 {s.allocated}/{s.quantity}
              </span>
            ))
          ) : (
            <span className="text-slate-500">请先编辑订单，选择生产款的供货方式。</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {all.map((t) => (
            <Link
              key={t.id}
              href={base + "&task=" + t.id}
              className={
                "rounded-xl border px-3 py-2 text-xs font-semibold transition " +
                (active === t
                  ? "border-[#0f274a] bg-[#0f274a] text-white"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100")
              }
            >
              {t.factory_name} · {t.task_no} · {t.stage}
            </Link>
          ))}
          {editable && styles.some((s) => s.allocated < s.quantity) && (
            <Link
              className="rounded-xl border border-dashed border-blue-300 bg-blue-50/60 px-3 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-50"
              href={base + "&task=new"}
            >
              {all.length ? "＋ 拆给另一家工厂" : "＋ 新建生产任务"}
            </Link>
          )}
        </div>
        {editable && !!styles.length && (
          <ProductionEditor
            key={active?.updated_at ?? "new"}
            order={id}
            owner={o.owner_email}
            defaultCraft={o.customization_notes}
            sampleReference={reference}
            hasSample={!!o.source_sample_id}
            styles={styles}
            task={active}
            drawings={drawings.data}
          />
        )}
        {active && <SheetActions hasSample={!!o.source_sample_id} key={active.id} task={active} />}
        {active && release && (
          <WaTemplatePicker
            context={{}}
            contact={o.contact}
            triggerLabel="WhatsApp 验货放行摘要"
            confirmation={[
              "Bulk inspection | " + o.order_no,
              ...active.production_task_items.map(
                (l) =>
                  styles.find((s) => s.id === l.order_item_id)?.code +
                  " | " +
                  l.passed_qty +
                  " pcs | " +
                  (l.qc_status === "免验" ? "Inspection waived" : "Passed") +
                  " | " +
                  (l.task_color_breakdown || styles.find((s) => s.id === l.order_item_id)?.colors || ""),
              ),
              "Please confirm the items above and reply APPROVED for shipment.",
            ].join("\n")}
          />
        )}
      </section>
      <section id="photos">
        <OrderAttachmentsPanel key={active?.id} orderId={id} taskNo={active?.task_no} />
      </section>
    </div>
  );
}

export default async function Production({ searchParams }: { searchParams: Promise<Filters> }) {
  await requireUser();
  if (!isSupabaseConfigured()) return missing;
  const f = await searchParams;
  if (f.order) return <Schedule id={f.order} selected={f.task} />;

  const activeView = normalizeView(f);
  const page = Math.max(0, Math.floor(Number(f.page) || 0));
  const today = hongKongToday();
  const soonDate = new Date(Date.parse(today) + 3 * 86400000).toISOString().slice(0, 10);
  let query = createProductionQuery(activeView, soonDate, false)
    .order("promised_delivery_date", { nullsFirst: false })
    .order("order_id")
    .order("task_no")
    .range(page * 40, page * 40 + 39);

  if (f.factory?.trim()) query = query.ilike("factory_name", "%" + f.factory.trim() + "%");
  if (f.owner?.trim()) query = query.ilike("owner_email", "%" + f.owner.trim() + "%");
  if (f.type) query = query.eq("factory_type", f.type);
  if (f.stage) query = query.eq("stage", f.stage);

  const viewKeys: ProductionView[] = ["all", "unscheduled", "active", "blocked", "urgent", "done"];
  const [boardRes, ...countResults] = await Promise.all([
    query,
    ...viewKeys.map((v) => createProductionQuery(v, soonDate, true)),
  ]);

  const { data, error, count } = boardRes;
  if (error) {
    return error.code === "PGRST205" ? (
      missing
    ) : (
      <div className="space-y-4">
        <PageHeader title="生产跟单" description="跟踪工厂排产拆单、生产进度、缺料阻塞与客户交期" />
        <div className="ui-panel p-6 text-sm text-rose-700">读取生产任务失败，请稍后重试。</div>
      </div>
    );
  }

  const tabCounts = Object.fromEntries(
    viewKeys.map((v, i) => [v, countResults[i]?.error ? undefined : (countResults[i]?.count ?? 0)]),
  ) as Record<ProductionView, number | undefined>;

  const quickTabs: Array<{
    key: ProductionView;
    label: string;
    tone: "neutral" | "warning" | "danger" | "success";
  }> = [
    { key: "all", label: "全部任务", tone: "neutral" },
    { key: "unscheduled", label: "待排产", tone: "warning" },
    { key: "active", label: "生产中", tone: "neutral" },
    { key: "blocked", label: "阻塞 / 缺料", tone: "danger" },
    { key: "urgent", label: "临期 / 逾期", tone: "danger" },
    { key: "done", label: "已完工", tone: "success" },
  ];

  const hasFilters = Boolean(activeView !== "all" || f.type || f.factory?.trim() || f.owner?.trim() || f.stage);
  const totalCount = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / 40));

  return (
    <div className="space-y-4">
      <PageHeader
        title="生产跟单"
        description="跟踪工厂排产拆单、生产进度、缺料阻塞与客户交期"
        actions={
          <Button href="/orders" variant="secondary">
            前往订单安排生产
          </Button>
        }
      />

      <div className="order-status-links flex flex-wrap items-center gap-2" role="navigation" aria-label="生产状态视图">
        {quickTabs.map((tab) => {
          const isActive = activeView === tab.key;
          const tabCount = tabCounts[tab.key];
          const activeLook =
            tab.tone === "danger"
              ? "border-rose-700 bg-rose-700 text-white shadow-sm"
              : tab.tone === "warning"
                ? "border-amber-700 bg-amber-700 text-white shadow-sm"
                : tab.tone === "success"
                  ? "border-emerald-700 bg-emerald-700 text-white shadow-sm"
                  : "border-[#0f274a] bg-[#0f274a] text-white shadow-sm";
          const countPill = isActive
            ? "bg-white/20 text-white"
            : tab.tone === "danger" && (tabCount ?? 0) > 0
              ? "bg-rose-100 text-rose-700"
              : tab.tone === "warning" && (tabCount ?? 0) > 0
                ? "bg-amber-100 text-amber-800"
                : tab.tone === "success" && (tabCount ?? 0) > 0
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-slate-100 text-slate-600";

          return (
            <Link
              key={tab.key}
              href={productionHref(tab.key, f)}
              aria-current={isActive ? "page" : undefined}
              className={`inline-flex h-9 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition ${
                isActive
                  ? activeLook
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <LinkProgress />
              <span>{tab.label}</span>
              {typeof tabCount === "number" ? (
                <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${countPill}`}>
                  {tabCount}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>

      <FilterBar className="list-filter-panel !mb-0">
        <FilterForm
          key={`${activeView}:${f.type ?? ""}:${f.factory ?? ""}:${f.owner ?? ""}:${f.stage ?? ""}`}
          className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto]"
          action="/production"
        >
          {activeView !== "all" ? <input type="hidden" name="view" value={activeView} /> : null}
          <label className="flex flex-col text-sm font-medium text-slate-700">
            <span className="text-xs font-medium text-slate-600">生产单位</span>
            <select name="type" className={inputClassName} defaultValue={f.type ?? ""}>
              <option value="">全部生产单位</option>
              <option value="in_house">自有工厂</option>
              <option value="outsourced">外协加工</option>
            </select>
          </label>
          <label className="flex flex-col text-sm font-medium text-slate-700">
            <span className="text-xs font-medium text-slate-600">工厂名称</span>
            <input
              className={inputClassName}
              name="factory"
              placeholder="输入工厂名称"
              defaultValue={f.factory ?? ""}
            />
          </label>
          <label className="flex flex-col text-sm font-medium text-slate-700">
            <span className="text-xs font-medium text-slate-600">跟单负责人</span>
            <input
              className={inputClassName}
              name="owner"
              placeholder="输入跟单邮箱"
              defaultValue={f.owner ?? ""}
            />
          </label>
          <label className="flex flex-col text-sm font-medium text-slate-700">
            <span className="text-xs font-medium text-slate-600">生产阶段</span>
            <select name="stage" className={inputClassName} defaultValue={f.stage ?? ""}>
              <option value="">全部阶段</option>
              {stages.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-1">
            <Button type="submit">筛选</Button>
            {hasFilters ? (
              <Button href="/production" variant="secondary">
                重置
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
                <th className="px-4 py-3">任务 / 订单</th>
                <th className="px-4 py-3">生产单位 / 跟单</th>
                <th className="px-4 py-3">款号与进度（分配 / 合格 / 返工）</th>
                <th className="px-4 py-3">阶段 / 阻塞</th>
                <th className="px-4 py-3">计划完工 / 客户交期</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {data.map((t) => {
                const url = "/production?order=" + t.order_id + "&task=" + (t.task_id || "new");
                const days = t.promised_delivery_date
                  ? (Date.parse(t.promised_delivery_date) - Date.parse(today)) / 86400000
                  : Infinity;
                const missingMaterials = Object.entries(t.material_checks ?? {});
                const unitTypeLabel =
                  t.factory_type === "in_house" ? "自有" : t.factory_type === "outsourced" ? "外协" : null;

                return (
                  <tr key={t.task_id || t.order_id} className={tableRowClassName}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">
                        {t.task_no || <span className="text-slate-400 font-medium">待拆单</span>}
                      </div>
                      <Link className={`${link} mt-0.5 block text-xs font-medium`} href={"/orders/" + t.order_id + "/edit"}>
                        {t.order_no}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className={t.factory_name ? "font-medium text-slate-900" : "text-slate-400"}>
                          {t.factory_name || "待安排工厂"}
                        </span>
                        {unitTypeLabel ? (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                            {unitTypeLabel}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">{t.owner_email || "—"}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="space-y-1">
                        {(t.lines as BoardLine[] | null)?.length ? (
                          (t.lines as BoardLine[]).map((l, i) => (
                            <div key={i} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                              <span className="font-semibold text-slate-900">{l.code}</span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-700">
                                {l.allocated} / {l.passed} / {l.repair}
                              </span>
                              {l.colors ? <span className="text-slate-500">{l.colors}</span> : null}
                            </div>
                          ))
                        ) : (
                          <span className="text-xs text-slate-400">尚未分配款式数量</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={stageTone(t.stage)}>{t.stage}</Badge>
                      {t.blocker_note || missingMaterials.length > 0 ? (
                        <div className="mt-1.5 space-y-1 text-xs">
                          {t.blocker_note ? (
                            <div className="rounded-md bg-rose-50 px-2 py-0.5 text-rose-700">{t.blocker_note}</div>
                          ) : null}
                          {missingMaterials.map(([m, d]) => (
                            <div key={m} className="rounded-md bg-amber-50 px-2 py-0.5 text-amber-800">
                              缺{m}
                              {d ? ` · ${String(d)}` : ""}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <div className="text-xs text-slate-500">
                        计划 <span className="font-medium text-slate-800">{t.planned_finish_date || "—"}</span>
                      </div>
                      <div
                        className={`mt-1 text-xs font-medium ${
                          days < 0
                            ? "text-rose-700"
                            : days <= 3
                              ? "text-amber-700"
                              : "text-slate-600"
                        }`}
                      >
                        交期 {t.promised_delivery_date || "未约定"}
                        {days < 0 ? "（已逾期）" : days <= 3 && t.promised_delivery_date ? "（临期）" : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <Link
                          className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700"
                          href={url}
                        >
                          {t.task_id ? "更新进度" : "安排生产"}
                        </Link>
                        <Link
                          className="inline-flex h-8 items-center rounded-lg px-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                          href={url + "#photos"}
                        >
                          验货实拍
                        </Link>
                        {t.task_id ? (
                          <Link
                            className="inline-flex h-8 items-center rounded-lg px-2 text-xs font-medium text-blue-700 transition hover:bg-blue-50"
                            href={url + "#sheet"}
                          >
                            生产单 PDF{t.current_sheet_version ? ` V${t.current_sheet_version}` : ""}
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {data.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center">
            <div className="flex size-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
              <Factory className="size-5" aria-hidden />
            </div>
            <div className="text-sm font-medium text-slate-800">
              {hasFilters ? "当前筛选条件下暂无生产任务" : "暂无待跟进的生产任务"}
            </div>
            <p className="max-w-md text-xs leading-5 text-slate-500">
              {hasFilters
                ? "试试切换其他状态标签或重置筛选条件。"
                : "在订单的「交期与定制」中选择「生产跟单」并保存后，订单会自动进入此处进行排产与进度跟进。"}
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
              {hasFilters ? (
                <Button href="/production" variant="secondary">
                  查看全部任务
                </Button>
              ) : (
                <Button href="/orders" variant="secondary">
                  前往订单管理
                </Button>
              )}
            </div>
          </div>
        ) : null}

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-xs text-slate-500">
          <span className="tabular-nums">
            共 <strong className="font-semibold text-slate-700">{totalCount}</strong> 条记录
            {totalCount > 40 ? ` · 第 ${page + 1} / ${totalPages} 页` : ""}
          </span>
          <div className="flex items-center gap-2">
            {page > 0 ? (
              <Link
                href={productionHref(activeView, f, page - 1)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50"
              >
                上一页
              </Link>
            ) : null}
            {totalCount > (page + 1) * 40 ? (
              <Link
                href={productionHref(activeView, f, page + 1)}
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
