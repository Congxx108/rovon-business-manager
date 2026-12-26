import Link from "next/link";
import { ArrowRight, Building2, Database, Layers, Palette, RefreshCw, ShieldAlert } from "lucide-react";
import { refreshCustomerStatsAction } from "@/app/(admin)/customers/actions";
import { PageHeader } from "@/components/page-header";
import { StaffRolesCard } from "@/components/staff-roles-card";
import { Button } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { catalogEnabled } from "@/lib/catalog/dataSource";
import { catalogHref } from "@/lib/catalog/navigation";

export const dynamic = "force-dynamic";

export default async function SettingsHubPage({
  searchParams,
}: {
  searchParams: Promise<{ refreshed?: string }>;
}) {
  await requireUser();
  const { refreshed } = await searchParams;
  const hasCatalog = catalogEnabled();

  const sections = [
    ...(hasCatalog
      ? [
          {
            title: "品牌、展厅与多币种汇率",
            description: "配置 WhatsApp 多业务号码分流、展厅工厂实拍照、双币种折算汇率、MOQ、颜色库与手册外观模板。",
            href: catalogHref("settings"),
            cta: "进入品牌与模板设置",
            icon: Palette,
          },
          {
            title: "品类、材质与工厂货号规则",
            description: "维护动态产品品类、材质库与工厂 4 位正式货号发号段（尾货专区独立流水编号，不占用此处号段）。",
            href: catalogHref("taxonomy"),
            cta: "进入品类与材质管理",
            icon: Layers,
          },
        ]
      : []),
    {
      title: "外贸单据主体、银行与箱规模板",
      description: "维护卖方公司抬头、共用收款银行账号、默认条款以及常用的装柜外箱尺寸与毛重模板。",
      href: "/trade-documents/settings",
      cta: "进入单据与箱规设置",
      icon: Building2,
    },
    {
      title: "数据体检与重复客户归并",
      description: "全量核对订单、客户与发货完整性，排查疑似重复建档的同一客户并支持一键事务合并。",
      href: "/data-check",
      cta: "进入数据检查",
      icon: Database,
    },
  ];

  return (
    <>
      <PageHeader
        title="系统设置"
        description="统一收口品牌展厅、品类货号、单据银行与数据维护入口。"
      />

      {refreshed ? (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          已完成全部客户统计重算，订单汇总与复购分层已同步。
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        {sections.map((section) => {
          const Icon = section.icon;
          return (
            <Link
              key={section.href}
              href={section.href}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm shadow-slate-200/60 transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md"
            >
              <div>
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-blue-700 ring-1 ring-blue-100">
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  <h2 className="text-base font-semibold tracking-tight text-slate-950">{section.title}</h2>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">{section.description}</p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 group-hover:gap-2">
                <span>{section.cta}</span>
                <ArrowRight className="h-4 w-4 transition-transform" aria-hidden />
              </div>
            </Link>
          );
        })}
      </div>

      <StaffRolesCard />

      <section className="mt-6 rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm shadow-slate-200/60">
        <h2 className="text-base font-semibold tracking-tight text-slate-950">低频数据维护工具</h2>
        <p className="mt-1 text-sm text-slate-500">
          日常录单会自动增量刷新客户统计；仅在批量导入或手动修复异常数据后需要执行以下兜底操作。
        </p>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <RefreshCw className="h-4 w-4 text-slate-600" aria-hidden />
                重算全部客户统计
              </div>
              <p className="mt-1 text-xs text-slate-500">按全部有效订单重新汇总客户订单数、销售额与复购分层。</p>
            </div>
            <form action={refreshCustomerStatsAction}>
              <input type="hidden" name="return_to" value="/settings" />
              <Button type="submit" variant="secondary" className="h-9 shrink-0 px-3 text-xs">
                执行重算
              </Button>
            </form>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200/80 bg-amber-50/50 p-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
                <ShieldAlert className="h-4 w-4 text-amber-700" aria-hidden />
                测试数据清理
              </div>
              <p className="mt-1 text-xs text-amber-900">预览并清理明确标记为测试的订单和客户记录，真实导入前可用。</p>
            </div>
            <Button href="/data-cleanup" variant="warning" className="h-9 shrink-0 px-3 text-xs">
              进入清理页
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
