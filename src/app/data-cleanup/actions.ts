"use server";

import { revalidatePath } from "next/cache";
import { invalidateDataTags } from "@/lib/cache-tags";
import { requireUser } from "@/lib/auth";
import { refreshCustomersFromOrders } from "@/lib/customers";
import { getDataCleanupPreview } from "@/lib/data";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";

export type DataCleanupState = {
  ok: boolean;
  message: string;
  summary?: {
    deletedOrders: number;
    refreshedCustomers: number;
  };
};

export async function cleanupTestDataAction(_previousState: DataCleanupState | null, formData: FormData): Promise<DataCleanupState> {
  await requireUser();
  const confirmation = formData.get("confirmation");
  if (confirmation !== "我确认只清理测试数据") {
    return { ok: false, message: "请输入确认文字：我确认只清理测试数据" };
  }

  if (!isSupabaseConfigured()) {
    return { ok: false, message: "Supabase 环境变量尚未配置，无法清理数据。" };
  }

  const preview = await getDataCleanupPreview();
  if (preview.error) return { ok: false, message: `读取清理预览失败：${preview.error}` };

  const orderIds = preview.data.testOrders.map((order) => order.id);
  const supabase = getSupabaseAdminClient();

  if (orderIds.length) {
    const { error } = await supabase.from("orders").delete().in("id", orderIds);
    if (error) return { ok: false, message: `删除测试订单失败：${error.message}` };
  }

  const refreshedCustomers = await refreshCustomersFromOrders();

  invalidateDataTags("orders", "customers");
  revalidatePath("/data-cleanup");
  revalidatePath("/data-check");
  revalidatePath("/orders");
  revalidatePath("/customers");
  revalidatePath("/dashboard");

  return {
    ok: true,
    message: "测试订单清理完成，客户统计已刷新。",
    summary: {
      deletedOrders: orderIds.length,
      refreshedCustomers,
    },
  };
}
