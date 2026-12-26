"use server";

import { requireUser } from "@/lib/auth";
import { invalidateDataTags } from "@/lib/cache-tags";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
import type { CostDraft } from "@/lib/order-costs";

export async function saveCosts(orderId: string, expected: string, draft: CostDraft, verified: boolean) {
  await requireUser();
  const { error } = await getSupabaseAdminClient().rpc("save_order_costs", {
    p_order: orderId,
    p_expected: expected,
    p_costs: Object.fromEntries(draft.lines.map(({ id, cost }) => [id, cost])),
    p_fees: { shipping: draft.shipping, processing: draft.processing, other: draft.other },
    p_verified: verified,
  });
  if (error) return error.code === "P0001" ? error.message : "核算保存失败，请检查数据与数据库迁移";
  invalidateDataTags("orders");
  revalidatePath("/orders/" + orderId + "/edit");
  revalidatePath("/orders/costs");
  return null;
}
