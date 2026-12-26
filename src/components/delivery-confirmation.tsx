import Link from "next/link";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Order } from "@/lib/types";
import { Field, MutationForm } from "./fulfillment-form";
import { hongKongToday } from "@/lib/followups";

export async function DeliveryConfirmation({ order: o }: { order: Order }) {
  if (!o.delivery_milestone) return null;
  const { data } = await getSupabaseAdminClient()
    .from("sample_credits")
    .select("id,sample_id,reversal_of")
    .eq("target_order_id", o.id);
  const ids = new Set(
    data?.filter((e) => !e.reversal_of && !data.some((r) => r.reversal_of === e.id)).map((e) => e.sample_id),
  );
  if (o.source_sample_id) ids.add(o.source_sample_id);
  return (
    <>
      {[...ids].map((id) => (
        <Link
          className="my-3 block rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
          key={id}
          href={"/samples?id=" + id}
        >
          {o.is_refund_or_cancelled
            ? "订单已取消，请核对样费台账，按约释放抵扣或退款 →"
            : "查看样品并登记抵扣或报价折价 →"}
        </Link>
      ))}
      {!o.is_refund_or_cancelled &&
        o.shipping_status === "已发货" &&
        (o.actual_delivered_date ? (
          <p>实际交付 · {o.actual_delivered_date}</p>
        ) : ["装船(FOB)", "交国内货代仓"].includes(o.delivery_milestone) ? (
          <MutationForm action="deliver" label="确认已交付">
            <input type="hidden" name="id" value={o.id} />
            <p className="col-span-full text-slate-600">请按实际交仓或装船日期确认，可在订单附件中留存交仓或装船回执。</p>
            <Field
              title={"实际" + o.delivery_milestone + "日期"}
              name="date"
              required
              type="date"
              value={hongKongToday()}
            />
          </MutationForm>
        ) : (
          <p>请补录发货日期以确认交付。</p>
        ))}
    </>
  );
}
