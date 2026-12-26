import Link from "next/link";
import { OrderAttachmentsPanel } from "@/components/order-attachments-panel";
import { PageHeader } from "@/components/page-header";
import { ProductionEditor, SheetActions } from "@/components/production-editor";
import { ProductionWorkspace } from "@/components/production-workspace";
import { Button } from "@/components/ui";
import { WaTemplatePicker } from "@/components/wa-template-picker";
import { requireUser } from "@/lib/auth";
import { hongKongToday } from "@/lib/followups";
import { deliveryLabel } from "@/lib/fulfillment";
import { type Task } from "@/lib/production/model";
import {
  readProductionBoard,
  readProductionClientDataset,
  readProductionTabCounts,
  type ProductionView,
} from "@/lib/production-server";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";
import type { OrderItem } from "@/lib/types";

export const dynamic = "force-dynamic";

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

const missing = (
  <div className="space-y-4">
    <PageHeader title="生产跟单" description="跟踪工厂排产拆单、生产进度、缺料阻塞与客户交期" />
    <div className="ui-panel p-6 text-sm text-slate-600">
      生产跟单尚未启用，请按顺序执行 Phase 1 和 Phase 2 迁移。
    </div>
  </div>
);

function normalizeView(f: Filters): ProductionView {
  if (f.view && ["all", "unscheduled", "active", "blocked", "urgent", "done"].includes(f.view)) {
    return f.view as ProductionView;
  }
  if (f.blocked) return "blocked";
  return "all";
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
  const [sample, sampleRev] = o.source_sample_id
    ? await Promise.all([
        db.from("customer_samples").select("sample_no").eq("id", o.source_sample_id).maybeSingle(),
        db
          .from("sample_revisions")
          .select("factory_name")
          .eq("sample_id", o.source_sample_id)
          .order("revision_no", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ])
    : [null, null];
  const sampleFactoryName = sampleRev?.data?.factory_name ?? null;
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
            defaultFactoryName={sampleFactoryName}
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

  const clientDataset = await readProductionClientDataset();
  if (clientDataset.errorCode) {
    return clientDataset.errorCode === "PGRST205" ? (
      missing
    ) : (
      <div className="space-y-4">
        <PageHeader title="生产跟单" description="跟踪工厂排产拆单、生产进度、缺料阻塞与客户交期" />
        <div className="ui-panel p-6 text-sm text-rose-700">读取生产任务失败，请稍后重试。</div>
      </div>
    );
  }

  let serverFallback:
    | {
        rows: typeof clientDataset.rows;
        total: number;
        tabCounts: Record<ProductionView, number> | null;
      }
    | undefined;

  if (clientDataset.truncated) {
    const [boardRes, tabCounts] = await Promise.all([
      readProductionBoard({
        view: activeView,
        soonDate,
        factory: f.factory,
        owner: f.owner,
        type: f.type,
        stage: f.stage,
        page,
      }),
      readProductionTabCounts(soonDate),
    ]);

    if (boardRes.errorCode) {
      return boardRes.errorCode === "PGRST205" ? (
        missing
      ) : (
        <div className="space-y-4">
          <PageHeader title="生产跟单" description="跟踪工厂排产拆单、生产进度、缺料阻塞与客户交期" />
          <div className="ui-panel p-6 text-sm text-rose-700">读取生产任务失败，请稍后重试。</div>
        </div>
      );
    }

    serverFallback = { rows: boardRes.rows, total: boardRes.count, tabCounts };
  }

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
      <ProductionWorkspace
        initialData={{
          rows: clientDataset.rows,
          total: clientDataset.total,
          truncated: clientDataset.truncated,
          today,
          soonDate,
        }}
        initialFilters={{
          view: activeView,
          type: f.type ?? "",
          factory: f.factory ?? "",
          owner: f.owner ?? "",
          stage: f.stage ?? "",
          page,
        }}
        serverFallback={serverFallback}
      />
    </div>
  );
}
