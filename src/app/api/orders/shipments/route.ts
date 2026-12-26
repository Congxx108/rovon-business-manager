import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { invalidateDataTags } from "@/lib/cache-tags";
import { confirmShipment } from "@/lib/shipment-server";
import { revalidatePath } from "next/cache";

export async function POST(request: Request) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();
  try {
    const form = await request.formData();
    const order = String(form.get("order_id") ?? "");
    const actor = user.email || user.id;
    const action = form.get("action");
    if (action === "voidShipment") {
      if (!form.has("ack")) throw Error("请确认本批实际未发出");
      const { error } = await getSupabaseAdminClient().rpc("void_order_shipment", {
        p_order: order,
        p_shipment: form.get("shipment_id"),
        p_actor: actor,
        p_reason: form.get("reason"),
      });
      if (error) throw Error(error.message);
    } else if (action === "ship") {
      await confirmShipment(order, actor, form);
    } else throw Error("操作无效");
    invalidateDataTags("orders", "customers");
    for (const path of ["/orders", "/dashboard", "/production", "/orders/" + order + "/edit"])
      revalidatePath(path);
    return Response.json({ id: order });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
