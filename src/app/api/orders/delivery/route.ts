import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { invalidateDataTags } from "@/lib/cache-tags";
import { hongKongToday } from "@/lib/followups";
import { revalidatePath } from "next/cache";

export async function POST(request: Request) {
  const user = await requireApiUser();
  if (!user) return unauthorizedApiResponse();
  const db = getSupabaseAdminClient();
  try {
    const form = await request.formData();
    const id = String(form.get("id") ?? "");
    const date = String(form.get("date") ?? "");
    if (!date || date > hongKongToday()) throw new Error("请填写真实交付日期");
    const { error } = await db
      .from("orders")
      .update({ actual_delivered_date: date })
      .eq("id", id)
      .eq("shipping_status", "已发货")
      .eq("is_refund_or_cancelled", false)
      .is("actual_delivered_date", null)
      .in("delivery_milestone", ["交国内货代仓", "装船(FOB)"])
      .select("id")
      .single();
    if (error) throw new Error("请核对发货状态和交付日期");
    invalidateDataTags("orders");
    revalidatePath("/dashboard");
    revalidatePath("/orders");
    return Response.json({ id });
  } catch (e) {
    return Response.json({ error: (e as Error).message || "保存失败" }, { status: 400 });
  }
}
