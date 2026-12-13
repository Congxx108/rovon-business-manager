import { buildCustomerMatchKey } from "@/lib/followups";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export type CustomerRefreshTarget = {
  customerId?: string | null;
  contact?: string | null;
  customerName?: string | null;
  country?: string | null;
};

export async function refreshCustomersFromOrders(targets?: CustomerRefreshTarget[]) {
  const supabase = getSupabaseAdminClient();

  if (targets?.length) {
    const keys = Array.from(
      new Set(
        targets
          .map((t) => buildCustomerMatchKey(t.contact, t.customerName, t.country))
          .filter((k): k is string => Boolean(k)),
      ),
    );
    const customerIds = Array.from(
      new Set(targets.map((t) => t.customerId).filter((id): id is string => Boolean(id))),
    );
    if (keys.length || customerIds.length) {
      const { data, error } = await supabase.rpc("refresh_customer_stats_for_keys", {
        p_keys: keys,
        p_customer_ids: customerIds.length ? customerIds : null,
      });
      if (!error) return Number(data ?? 0);
      if (error.code !== "PGRST202" && error.code !== "42883") {
        throw new Error(`刷新客户统计失败：${error.message}`);
      }
    }
  }

  const { data, error } = await supabase.rpc("refresh_customers_from_orders");

  if (error) {
    throw new Error(`刷新客户统计失败：${error.message}`);
  }

  return Number(data ?? 0);
}
