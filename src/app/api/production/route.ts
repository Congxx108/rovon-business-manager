import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { invalidateDataTags } from "@/lib/cache-tags";
import { hongKongToday } from "@/lib/followups";
import { taskPayload } from "@/lib/production/model";
import { readProductionClientDataset } from "@/lib/production-server";
import { revalidatePath } from "next/cache";

export async function GET() {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  try {
    const dataset = await readProductionClientDataset();
    if (dataset.errorCode) {
      return Response.json(
        { error: dataset.errorCode === "PGRST205" ? "生产跟单尚未启用" : "读取生产任务失败" },
        { status: dataset.errorCode === "PGRST205" ? 404 : 500, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const today = hongKongToday();
    const soonDate = new Date(Date.parse(today) + 3 * 86400000).toISOString().slice(0, 10);
    return Response.json(
      { ...dataset, today, soonDate },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return Response.json(
      { error: (error as Error).message || "读取生产任务失败" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}

export async function POST(request: Request) {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  try {
    const form = await request.formData();
    const { data, error } = await getSupabaseAdminClient().rpc("save_production_task", {
      p_order: form.get("order"),
      p_task: form.get("task"),
      p_expected: form.get("expected"),
      p_data: taskPayload(form),
    });
    if (error) throw Error(error.message);
    invalidateDataTags("production", "orders");
    revalidatePath("/production");
    return Response.json({ id: data });
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  try {
    const q = new URL(request.url).searchParams;
    const order = q.get("order");
    const task = q.get("task");
    if (!order || !task) throw Error("缺少订单或任务标识");
    const { error } = await getSupabaseAdminClient().rpc("delete_production_task", {
      p_order: order,
      p_task: task,
    });
    if (error) {
      throw Error(error.code === "PGRST202" ? "请先执行最新数据库迁移后删除生产任务" : error.message);
    }
    invalidateDataTags("production", "orders");
    revalidatePath("/production");
    revalidatePath(`/orders/${order}/edit`);
    return Response.json({ ok: true, id: task });
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 400 });
  }
}
