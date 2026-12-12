import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { Button, FormSection, inputClassName, labelClassName } from "@/components/ui";
import { updateCustomerFollowFields } from "@/app/customers/actions";
import { getCustomerById } from "@/lib/data";
import { countryOptionsWithCurrent } from "@/lib/countries";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";

export const dynamic = "force-dynamic";

const followResultOptions = ["已联系-有兴趣", "已联系-暂不需要", "未回复", "已下新单", "不再跟进", "其他"];

export default async function EditCustomerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const { id } = await params;
  const { error, saved } = await searchParams;
  const result = await getCustomerById(id);
  const customer = result.data;
  if (!customer) notFound();

  const saveAction = updateCustomerFollowFields.bind(null, id);
  const countryOptions = countryOptionsWithCurrent(customer.country);

  return (
    <AppShell>
      <PageHeader title="客户跟进编辑" description="可修正客户名、国家/渠道和人工跟进记录；销售额、订单数等统计字段仍来自订单汇总。" />

      {error ? <Message tone="error" text={error} /> : null}
      {saved ? <Message tone="success" text="客户信息已保存。" /> : null}

      <form action={saveAction} className="business-form space-y-4">
        <section className="rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-sm shadow-slate-200/70">
          <h2 className="text-base font-semibold tracking-tight">客户基础信息与统计</h2>
          <p className="mt-1 text-sm text-slate-500">客户名和国家/渠道可人工修正；联系方式和订单统计保持只读，避免改乱历史订单数据。</p>
          <div className="customer-identity-grid mt-3">
            <label className={labelClassName}>
              客户名<span className="ml-1 text-rose-600">*</span>
              <input name="name" required defaultValue={customer.name} className={inputClassName} />
            </label>
            <ReadOnly label="联系方式" value={customer.contact ?? "-"} />
            <label className={labelClassName}>
              国家/渠道
              <select name="country" defaultValue={customer.country ?? ""} className={inputClassName}>
                <option value="">未填写</option>
                {countryOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="customer-stat-grid mt-3 border-t border-slate-100 pt-3">
            <ReadOnly label="首单日期" value={formatDate(customer.first_order_date)} />
            <ReadOnly label="最近下单日期" value={formatDate(customer.last_order_date)} />
            <ReadOnly label="历史订单数" value={formatNumber(customer.total_orders)} />
            <ReadOnly label="历史购买总数量" value={formatNumber(customer.total_quantity)} />
            <ReadOnly label="历史销售额RMB" value={formatRmb(Number(customer.total_sales_rmb ?? 0))} />
            <ReadOnly label="复购状态" value={customer.repurchase_status} />
            <ReadOnly label="客户价值等级" value={customer.customer_value_level} />
            <ReadOnly label="客户复购潜力" value={customer.repurchase_potential} />
            <ReadOnly label="跟进优先级" value={customer.follow_priority} />
            <ReadOnly label="建议跟进动作" value={customer.follow_suggestion ?? "-"} />
          </div>
        </section>

        <FormSection title="默认外贸单据资料（选填）" description="填写后，从客户详情页点「制作 PI」时会自动带入买方抬头、地址和常用条款。">
          <div className="business-field-grid">
            <FormField label="默认买方公司 / 抬头" name="default_buyer_name" defaultValue={customer.default_buyer_name ?? ""} />
            <FormField label="默认结算币种（如 USD / NGN / GHS）" name="default_currency" defaultValue={customer.default_currency ?? ""} />
            <FormField label="默认贸易条款（如 EXW / FOB）" name="default_incoterm" defaultValue={customer.default_incoterm ?? ""} />
            <FormField label="默认付款条款（如 T/T / Pay in Full）" name="default_payment_terms" defaultValue={customer.default_payment_terms ?? ""} />
          </div>
          <div className="mt-3">
            <FormField label="默认收货地址" name="default_buyer_address" textarea rows={2} defaultValue={customer.default_buyer_address ?? ""} />
          </div>
        </FormSection>

        <FormSection title="人工跟进字段" description="这里只维护跟进记录，不影响订单汇总出来的客户统计。">
          <div className="business-field-grid">
            <FormField label="最后跟进日期" name="last_follow_date" type="date" defaultValue={customer.last_follow_date ?? ""} />
            <label className={labelClassName}>
              最后跟进结果
              <select
                name="last_follow_result"
                defaultValue={customer.last_follow_result ?? ""}
                className={inputClassName}
              >
                <option value="">未填写</option>
                {followResultOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <FormField label="下次联系日期" name="next_follow_date" type="date" defaultValue={customer.next_follow_date ?? ""} />
          </div>
          <div className="mt-3">
            <FormField label="备注" name="remark" textarea defaultValue={customer.remark ?? ""} />
          </div>
        </FormSection>
        <div className="mt-4 flex flex-wrap justify-end gap-3">
          <Button href="/customers" variant="secondary">返回客户列表</Button>
          <Button type="submit">保存跟进信息</Button>
        </div>
      </form>
    </AppShell>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/80 p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 break-words text-sm font-medium text-slate-900">{value}</div>
    </div>
  );
}

function Message({ tone, text }: { tone: "success" | "error"; text: string }) {
  const className =
    tone === "success"
      ? "mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
      : "mb-4 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800";
  return <div className={className}>{text}</div>;
}
