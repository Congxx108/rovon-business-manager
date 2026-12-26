import Link from "next/link";
import { deliveryLabel, milestones } from "@/lib/fulfillment";
import type { Order } from "@/lib/types";
import { inputClassName } from "./ui";

export function DeliveryFields({ order = {} }: { order?: Partial<Order> }) {
  return (
    <details
      open={
        !!(
          order.promised_delivery_date ||
          order.source_sample_id ||
          order.customization_notes ||
          order.fulfillment_mode === "production"
        )
      }
      className="ui-panel p-4 text-sm"
    >
      <summary className="cursor-pointer font-semibold">交期与定制　{deliveryLabel(order)}</summary>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <label>
          履约方式
          <select className={inputClassName} name="fulfillment_mode" defaultValue={order.fulfillment_mode}>
            <option value="spot">现货快单</option>
            <option value="production">生产跟单</option>
          </select>
        </label>
        <label>
          承诺交期 {order.original_promised_date && "· 首次 " + order.original_promised_date}
          <input
            className={inputClassName}
            type="date"
            name="promised_delivery_date"
            defaultValue={order.promised_delivery_date ?? ""}
          />
        </label>
        <label>
          交货节点
          <select
            className={inputClassName}
            name="delivery_milestone"
            defaultValue={order.delivery_milestone}
          >
            {milestones.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          跟单邮箱
          <input
            className={inputClassName}
            type="email"
            name="owner_email"
            defaultValue={order.owner_email ?? ""}
          />
        </label>
        <label>
          定制工艺
          <textarea
            className={inputClassName}
            name="customization_notes"
            defaultValue={order.customization_notes ?? ""}
          />
        </label>
        <label>
          样品确认依据
          <textarea
            className={inputClassName}
            name="sample_confirmation"
            defaultValue={order.sample_confirmation ?? ""}
          />
        </label>
        {order.source_sample_id && (
          <>
            <input type="hidden" name="source_sample_id" value={order.source_sample_id} />
            <input type="hidden" name="source_sample_revision" value={order.source_sample_revision ?? ""} />
            <Link prefetch={false} className="text-blue-700" href={"/samples?id=" + order.source_sample_id}>
              查看确认样 V{order.source_sample_revision}
            </Link>
          </>
        )}
      </div>
    </details>
  );
}
