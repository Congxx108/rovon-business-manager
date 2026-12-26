import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";
import { hongKongToday } from "@/lib/followups";
import { deliveryLabel } from "@/lib/fulfillment";
import { ProductionEditor, SheetActions } from "@/components/production-editor";
import { OrderAttachmentsPanel } from "@/components/order-attachments-panel";
import { WaTemplatePicker } from "@/components/wa-template-picker";
import { inputClassName } from "@/components/ui";
import type { Task } from "@/lib/production/model";
import type { OrderItem } from "@/lib/types";

type Filters = {
  order?: string;
  task?: string;
  factory?: string;
  owner?: string;
  type?: string;
  blocked?: string;
  page?: string;
};
const missing = <p>生产跟单尚未启用，请按顺序执行 Phase 1 和 Phase 2 迁移。</p>;
const link = "text-blue-700 hover:underline";
type BoardLine = { code: string; allocated: number; passed: number; repair: number; colors: string };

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
  if (!o || parent.error || tasks.error || drawings.error)
    return <p>请核对生产订单、数据库迁移和网络连接。</p>;
  const sample = o.source_sample_id
    ? await db.from("customer_samples").select("sample_no").eq("id",o.source_sample_id).maybeSingle()
    : null;
  const reference = sample?.data?.sample_no
    ? sample.data.sample_no + " · V" + o.source_sample_revision
    : o.sample_confirmation?.split(" · ").slice(0,2).join(" · ");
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
      <div className="flex flex-wrap gap-4">
        <Link className={link} href="/production">
          ← 生产跟单
        </Link>
        <Link className={link} href={"/orders/" + id + "/edit"}>
          {o.order_no} · 编辑订单
        </Link>
        客户交期 {o.promised_delivery_date || "未定"}　{deliveryLabel(o)}
      </div>
      <section className="ui-panel p-4">
        <h1 className="text-lg font-semibold">按工厂安排生产</h1>
        <p className="my-3 text-slate-600">
          {styles.map((s) => s.code + " 已分配 " + s.allocated + "/" + s.quantity).join("　") ||
            "请先编辑订单，选择生产款的供货方式。"}
        </p>
        <div className="flex flex-wrap gap-2">
          {all.map((t) => (
            <Link
              key={t.id}
              href={base + "&task=" + t.id}
              className={"rounded-lg px-3 py-2 " + (active === t ? "bg-blue-900 text-white" : "bg-slate-100")}
            >
              {t.factory_name} · {t.task_no} · {t.stage}
            </Link>
          ))}
          {editable && styles.some((s) => s.allocated < s.quantity) && (
            <Link className={link + " p-2"} href={base + "&task=new"}>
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
  const page = Math.max(0, Math.floor(Number(f.page) || 0));
  let query = getSupabaseAdminClient()
    .from("production_board")
    .select("*", { count: "exact" })
    .order("promised_delivery_date", { nullsFirst: false })
    .order("order_id")
    .order("task_no")
    .range(page * 40, page * 40 + 39);
  if (f.factory) query = query.ilike("factory_name", "%" + f.factory + "%");
  if (f.owner) query = query.ilike("owner_email", "%" + f.owner + "%");
  if (f.type) query = query.eq("factory_type", f.type);
  if (f.blocked) query = query.eq("blocked", true);
  const { data, error, count } = await query;
  if (error) return error.code === "PGRST205" ? missing : <p>读取生产任务失败，请稍后重试。</p>;
  const today = hongKongToday();
  const href = (n: number) => "/production?" + new URLSearchParams({ ...f, page: String(n) });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">生产跟单</h1>
      <form className="ui-panel grid items-center gap-3 p-4 text-sm md:grid-cols-5">
        <select name="type" className={inputClassName} defaultValue={f.type}>
          <option value="">全部生产单位</option>
          <option value="in_house">自有工厂</option>
          <option value="outsourced">外协加工</option>
        </select>
        <input className={inputClassName} name="factory" placeholder="工厂名称" defaultValue={f.factory} />
        <input className={inputClassName} name="owner" placeholder="跟单邮箱" defaultValue={f.owner} />
        <label>
          <input type="checkbox" name="blocked" defaultChecked={!!f.blocked} /> 仅阻塞或缺料
        </label>
        <div>
          <button className="rounded-lg bg-blue-900 px-4 py-2 text-white">筛选</button>　
          <Link href="/production">重置</Link>
        </div>
      </form>
      <div className="ui-panel overflow-x-auto">
        <table className="w-full min-w-[950px] text-left text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {[
                "任务 / 订单",
                "生产单位 / 跟单",
                "款号 · 分配 / 合格 / 返工",
                "阶段 / 阻塞",
                "计划完工 / 客户交期",
                "操作",
              ].map((h) => (
                <th key={h} className="p-3">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((t) => {
              const url = "/production?order=" + t.order_id + "&task=" + (t.task_id || "new");
              const days = t.promised_delivery_date
                ? (Date.parse(t.promised_delivery_date) - Date.parse(today)) / 86400000
                : Infinity;
              return (
                <tr key={t.task_id || t.order_id} className="border-t border-slate-100 [&>td]:p-3">
                  <td>
                    {t.task_no || "待拆单"}
                    <br />
                    <Link className={link} href={"/orders/" + t.order_id + "/edit"}>
                      {t.order_no}
                    </Link>
                  </td>
                  <td>
                    {t.factory_name || "待安排"}
                    <div className="text-xs text-slate-500">{t.owner_email}</div>
                  </td>
                  <td>
                    {(t.lines as BoardLine[] | null)?.map((l, i) => (
                      <div key={i}>
                        {l.code}　{l.allocated} / {l.passed} / {l.repair}　{l.colors}
                      </div>
                    ))}
                  </td>
                  <td>
                    {t.stage}
                    <div className="text-amber-700">
                      {t.blocker_note}
                      {Object.entries(t.material_checks ?? {}).map(([m, d]) => (
                        <div key={m}>
                          缺{m} {String(d)}
                        </div>
                      ))}
                    </div>
                  </td>
                  <td>
                    {t.planned_finish_date || "—"}
                    <div className={days < 0 ? "text-red-700" : days <= 3 ? "text-orange-700" : ""}>
                      {t.promised_delivery_date || "未约定"}
                    </div>
                  </td>
                  <td className="text-right">
                    <Link className={link} href={url}>
                      {t.task_id ? "更新进度" : "安排生产"}
                    </Link>
                    　
                    <Link className={link} href={url + "#photos"}>
                      验货实拍
                    </Link>
                    {t.task_id && (
                      <div>
                        <Link className={link} href={url + "#sheet"}>
                          生产单 PDF {t.current_sheet_version ? "V" + t.current_sheet_version : ""}
                        </Link>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!data.length && (
          <p className="p-8 text-center text-sm text-slate-500">
            暂无匹配任务。在订单的「交期与定制」中选择生产跟单，保存后即可安排生产。
          </p>
        )}
      </div>
      <div className="flex justify-end gap-4 text-sm">
        共 {count} 条 {page > 0 && <Link href={href(page - 1)}>上一页</Link>}
        {(count ?? 0) > (page + 1) * 40 && <Link href={href(page + 1)}>下一页</Link>}
      </div>
    </div>
  );
}
