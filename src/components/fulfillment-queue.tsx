import Link from "next/link";
import { deliveryLabel } from "@/lib/fulfillment";
import { hongKongToday } from "@/lib/followups";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";
import type { Order } from "@/lib/types";

export async function FulfillmentQueue() {
  if (!isSupabaseConfigured()) return null;
  const today = hongKongToday();
  const { data, error } = await getSupabaseAdminClient().rpc("fulfillment_queue", { today });
  if (error) return error.code === "PGRST202" ? null : <p role="alert">样品和交期提醒加载失败</p>;
  const orders: Order[] = data.orders;
  const alerts = orders.filter((o) => o.promised_delivery_date && o.promised_delivery_date <= today);
  const soon = new Date(Date.parse(today) + 3 * 86400000).toISOString().slice(0, 10);
  const upcoming = orders.filter(
    (o) => o.promised_delivery_date && o.promised_delivery_date > today && o.promised_delivery_date <= soon,
  );
  const samples = [
    ["待打样", data.making, "进行中"],
    ["待寄出", data.sending, "待寄出"],
    ["寄出满 7 天未反馈", data.feedback, "寄出待反馈"],
    ["待收样费", data.fees, "待收样费"],
  ];
  return (
    <section className="ui-panel space-y-3 p-4 text-sm">
      <div className="flex flex-wrap gap-4">
        <strong>样品待办</strong>
        {samples.map(([label, count, tab]) => (
          <Link className="text-slate-600 hover:text-blue-700" href={"/samples?tab=" + tab} key={label}>
            {label} <b>{count}</b>
          </Link>
        ))}
      </div>
      {!!orders.length && (
        <details open={alerts.length + upcoming.length > 0}>
          <summary className="cursor-pointer font-semibold">
            交期跟踪 {orders.length}　<span className="text-red-700">今日到期及逾期 {alerts.length}</span>　
            <span className="text-amber-700">近 3 天到期 {upcoming.length}</span>
          </summary>
          <div className="mt-2 max-h-52 divide-y divide-slate-100 overflow-y-auto">
            {orders.map((o) => (
              <Link
                key={o.id}
                href={"/orders/" + o.id + "/edit"}
                className="flex flex-wrap justify-between gap-2 py-2"
              >
                <span>
                  {o.order_no}　{o.delivery_milestone}　{o.promised_delivery_date}
                </span>
                <strong
                  className={
                    o.promised_delivery_date && o.promised_delivery_date <= today
                      ? "text-red-700"
                      : upcoming.includes(o)
                        ? "text-amber-700"
                        : "text-slate-600"
                  }
                >
                  {deliveryLabel(o, today) || (o.shipping_status === "已发货" ? "待确认交付" : "")}
                </strong>
              </Link>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
