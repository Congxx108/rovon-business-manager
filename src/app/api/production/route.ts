import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { invalidateDataTags } from "@/lib/cache-tags";
import { taskPayload } from "@/lib/production/model";
import { revalidatePath } from "next/cache";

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
