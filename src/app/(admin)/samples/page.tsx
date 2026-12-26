import Image from "next/image";
import { factoryImageSrc } from "@/lib/catalog/catalogAssetUrl";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { SamplePanel } from "@/components/sample-panel";
import { inputClassName } from "@/components/ui";
import { formatRmb } from "@/lib/format";
import { readSamples } from "@/lib/sample-server";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/auth";
import { searchOrderCustomers } from "../orders/actions";

const tabs = ["全部", "进行中", "待寄出", "寄出待反馈", "需修改", "待收样费", "可抵扣余额"];
export default async function Samples({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; page?: string; tab?: string; q?: string }>;
}) {
  await requireUser();
  const { id, page, tab = "全部", q = "" } = await searchParams;
  const index = Math.max(0, Math.trunc(Number(page) || 0));
  const [result, customers] = await Promise.all([
    isSupabaseConfigured() ? readSamples(undefined, id, index, id ? "全部" : tab) : null,
    q ? searchOrderCustomers(q) : [],
  ]);
  if (!result) return <p>样品管理尚未启用，请先执行 Phase 1 数据库迁移。</p>;
  if (id) {
    const s = result.rows[0];
    if (!s) return <Link href="/samples">未找到样品，返回列表</Link>;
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
          actionHref="/samples"
          actionLabel="全部样品"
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
  const href = (i: number) => "/samples?tab=" + encodeURIComponent(tab) + "&page=" + i;
  return (
    <div className="space-y-4">
      <PageHeader title="样品管理" description="跟踪打样、寄送、客户确认和样费抵扣" />
      <details open={!!q} className="ui-panel p-4 text-sm">
        <summary className="cursor-pointer font-semibold text-blue-700">＋ 为客户新增样品</summary>
        <form className="mt-3 flex max-w-lg gap-3">
          <input
            name="q"
            minLength={2}
            required
            defaultValue={q}
            className={inputClassName}
            placeholder="客户名或联系方式"
          />
          <button className="shrink-0">查找客户</button>
        </form>
        {customers.map((o) => (
          <Link className="mt-2 block text-blue-700" href={"/customers/" + o.id + "?tab=samples"} key={o.id}>
            {o.name} · {o.country} · {o.contact} → 新增样品
          </Link>
        ))}
        {q && !customers.length && <Link href="/customers">暂无匹配，前往客户管理</Link>}
      </details>
      <nav className="flex flex-wrap gap-2 text-sm">
        {tabs.map((t) => (
          <Link
            key={t}
            href={"/samples?tab=" + t}
            className={
              "rounded-lg px-3 py-2 " + (t === tab ? "bg-blue-700 text-white" : "bg-white text-slate-600")
            }
          >
            {t}
          </Link>
        ))}
      </nav>
      <div className="ui-panel divide-y divide-slate-100 text-sm">
        {result.rows.map((s) => (
          <div
            key={s.id}
            className="grid items-center gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1.3fr_1fr_1fr_auto]"
          >
            <div>
              <Link className="font-semibold text-blue-700" href={"/samples?id=" + s.id}>
                {s.sample_no || "历史样品"}
              </Link>
              <p>
                {s.customer_name} · {s.country}
              </p>
            </div>
            <div className="break-words">
              {s.catalog_snapshot?.imageUrl && (
                <Image
                  unoptimized
                  className="float-left mr-2 rounded object-cover"
                  alt=""
                  width={40}
                  height={40}
                  src={factoryImageSrc(s.catalog_snapshot.imageUrl, 0, "thumb")}
                />
              )}
              {s.sku_summary}
              <p className="text-slate-500">
                V{s.revisions[0]?.revision_no ?? 1} · {s.status}
              </p>
            </div>
            <div>
              承诺寄样<p>{s.promised_ship_date || "—"}</p>
            </div>
            <div>
              {s.fee_status} · {formatRmb(s.sample_fee_rmb)}
              <p className="text-emerald-700">可抵 {formatRmb(s.available)}</p>
            </div>
            <Link className="font-semibold text-blue-700" href={"/samples?id=" + s.id}>
              详情 / 编辑 →
            </Link>
          </div>
        ))}
        <footer className="flex gap-4 p-4">
          共 {result.total} 条 {index > 0 && <Link href={href(index - 1)}>上一页</Link>}
          {(index + 1) * 25 < result.total && <Link href={href(index + 1)}>下一页</Link>}
        </footer>
      </div>
    </div>
  );
}
