import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { SampleCreateTrigger } from "@/components/sample-create-trigger";
import { SamplePanel } from "@/components/sample-panel";
import { SamplesWorkspace } from "@/components/samples-workspace";
import { Button } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { hongKongToday } from "@/lib/followups";
import {
  readSampleClientDataset,
  readSamples,
  readSampleTabCounts,
  SAMPLE_TABS,
  type SampleTab,
} from "@/lib/sample-server";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const missingNotice = (
  <div className="space-y-4">
    <PageHeader title="样品管理" description="跟踪打样、寄送、客户确认与样费抵扣" />
    <div className="ui-panel p-6 text-sm text-slate-600">样品管理尚未启用，请先执行 Phase 1 数据库迁移。</div>
  </div>
);

export default async function Samples({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; page?: string; tab?: string; q?: string }>;
}) {
  await requireUser();
  const { id, page, tab: rawTab = "全部", q: rawQ = "" } = await searchParams;
  const tab: SampleTab = SAMPLE_TABS.includes(rawTab as SampleTab) ? (rawTab as SampleTab) : "全部";
  const q = rawQ.trim();
  const index = Math.max(0, Math.trunc(Number(page) || 0));

  if (!isSupabaseConfigured()) return missingNotice;

  if (id) {
    const result = await readSamples(undefined, id, 0, "全部", "");
    if (!result) return missingNotice;
    const s = result.rows[0];
    if (!s) {
      return (
        <div className="space-y-4">
          <PageHeader title="样品详情" actionHref="/samples" actionLabel="返回样品列表" />
          <div className="ui-panel p-8 text-center text-sm text-slate-600">
            未找到该样品记录，
            <Link className="font-medium text-blue-700 hover:underline" href="/samples">
              返回样品列表
            </Link>
          </div>
        </div>
      );
    }
    const db = getSupabaseAdminClient();
    const [pi, orders] = await Promise.all([
      db
        .from("trade_documents")
        .select("id,document_no")
        .eq("customer_id", s.customer_id)
        .eq("document_type", "pi")
        .order("document_date", { ascending: false }),
      db
        .from("orders")
        .select("id,order_no")
        .eq("customer_id", s.customer_id)
        .eq("is_refund_or_cancelled", false)
        .order("order_date", { ascending: false }),
    ]);
    return (
      <div className="space-y-4">
        <PageHeader
          title={s.customer_name + " · " + (s.sample_no || "历史样品")}
          description="查看样品版本记录、客户反馈与样费抵扣流水"
          actions={
            <Button href="/samples" variant="secondary">
              返回全部样品
            </Button>
          }
        />
        <SamplePanel
          customer={s.customer_id}
          rows={[s]}
          pi={pi.data ?? []}
          orders={orders.data ?? []}
          expanded
        />
      </div>
    );
  }

  const today = hongKongToday();
  const clientDataset = await readSampleClientDataset();
  if (!clientDataset) return missingNotice;

  let serverFallback:
    | { rows: typeof clientDataset.rows; total: number; tabCounts: Record<SampleTab, number> | null }
    | undefined;

  if (clientDataset.truncated) {
    const [result, tabCounts] = await Promise.all([
      readSamples(undefined, undefined, index, tab, q),
      readSampleTabCounts(),
    ]);
    if (!result) return missingNotice;
    serverFallback = { rows: result.rows, total: result.total, tabCounts };
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="样品管理"
        description="跟踪打样、寄送、客户确认与样费抵扣"
        actions={<SampleCreateTrigger />}
      />
      <SamplesWorkspace
        initialData={{ ...clientDataset, today }}
        initialTab={tab}
        initialQuery={q}
        initialPage={index}
        serverFallback={serverFallback}
      />
    </div>
  );
}
