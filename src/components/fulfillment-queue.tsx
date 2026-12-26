import Link from "next/link";
import { deliveryLabel } from "@/lib/fulfillment";
import { hongKongToday } from "@/lib/followups";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";
import type { Order } from "@/lib/types";
import { Badge } from "./ui";

export async function FulfillmentQueue() {
  if (!isSupabaseConfigured()) return null;
  const today = hongKongToday();
  const { data, error } = await getSupabaseAdminClient().rpc("fulfillment_queue", { today });
  if (error) return error.code === "PGRST202" ? null : <p role="alert" className="text-sm text-rose-700">样品和交期提醒加载失败</p>;
  const orders: Order[] = data.orders ?? [];
  const alerts = orders.filter((o) => o.promised_delivery_date && o.promised_delivery_date <= today);
  const soon = new Date(Date.parse(today) + 3 * 86400000).toISOString().slice(0, 10);
  const upcoming = orders.filter(
    (o) => o.promised_delivery_date && o.promised_delivery_date > today && o.promised_delivery_date <= soon,
  );
  const productionBlocked = Number(data.production_blocked ?? 0);
  const productionReady = Number(data.production_ready ?? 0);

  const pills: Array<{ label: string; count: number; href: string; tone: "neutral" | "warning" | "danger" | "success" | "info" }> = [
    { label: "待打样", count: Number(data.making ?? 0), href: "/samples?tab=进行中", tone: "neutral" },
    { label: "待寄样", count: Number(data.sending ?? 0), href: "/samples?tab=待寄出", tone: "info" },
    { label: "寄出7天未反馈", count: Number(data.feedback ?? 0), href: "/samples?tab=寄出待反馈", tone: "warning" },
    { label: "待收样费", count: Number(data.fees ?? 0), href: "/samples?tab=待收样费", tone: "warning" },
    { label: "生产阻塞/缺料", count: productionBlocked, href: "/production?view=blocked", tone: "danger" },
    { label: "生产完工待发", count: productionReady, href: "/production?view=done", tone: "success" },
  ];

  const activeTotal = pills.reduce((sum, item) => sum + item.count, 0) + orders.length;
  if (activeTotal === 0) return null;

  return (
    <section className="ui-panel space-y-3 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">样品与生产跟进</span>
        {pills.map((item) => (
          <Link
            key={item.label}
            href={item.href}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition hover:border-blue-300 hover:bg-blue-50/60 ${
              item.count > 0 && item.tone === "danger"
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : item.count > 0 && item.tone === "warning"
                  ? "border-amber-200 bg-amber-50 text-amber-800"
                  : item.count > 0 && item.tone === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 bg-slate-50 text-slate-600"
            }`}
          >
            <span>{item.label}</span>
            <strong className="tabular-nums">{item.count}</strong>
          </Link>
        ))}
      </div>

      {orders.length > 0 ? (
        <details open={alerts.length + upcoming.length > 0} className="rounded-xl border border-slate-200/80 bg-slate-50/50 px-3.5 py-2">
          <summary className="flex cursor-pointer flex-wrap items-center gap-2 py-0.5 text-xs font-semibold text-slate-800">
            <span>交期跟踪</span>
            <Badge tone="neutral">{orders.length} 单</Badge>
            {alerts.length > 0 ? <Badge tone="danger">今日到期及逾期 {alerts.length}</Badge> : null}
            {upcoming.length > 0 ? <Badge tone="warning">近 3 天到期 {upcoming.length}</Badge> : null}
          </summary>
          <div className="mt-2 max-h-52 divide-y divide-slate-200/70 overflow-y-auto">
            {orders.map((o) => {
              const isAlert = Boolean(o.promised_delivery_date && o.promised_delivery_date <= today);
              const isSoon = upcoming.includes(o);
              return (
                <Link
                  key={o.id}
                  href={`/orders/${o.id}/edit?tab=shipments`}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs transition hover:text-blue-700"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">{o.order_no}</span>
                    <span className="text-slate-500">{o.delivery_milestone}</span>
                    {o.promised_delivery_date ? (
                      <span className="text-slate-500 tabular-nums">承诺 {o.promised_delivery_date}</span>
                    ) : null}
                  </div>
                  <strong
                    className={
                      isAlert ? "text-rose-700" : isSoon ? "text-amber-700" : "text-slate-600"
                    }
                  >
                    {deliveryLabel(o, today) || (o.shipping_status === "已发货" ? "待确认交付" : "")}
                  </strong>
                </Link>
              );
            })}
          </div>
        </details>
      ) : null}
    </section>
  );
}
