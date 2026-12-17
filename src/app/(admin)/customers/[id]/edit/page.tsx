import { notFound } from "next/navigation";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { Badge, Button, FormSection, inputClassName, labelClassName } from "@/components/ui";
import { updateCustomerFollowFields } from "@/app/(admin)/customers/actions";
import { getCustomerById } from "@/lib/data";
import { countryOptionsWithCurrent } from "@/lib/countries";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { DEFAULT_SETTINGS, TRADE_SELECT_OPTIONS } from "@/lib/trade-documents/model";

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
    <>
      <PageHeader
        title={`编辑客户 · ${customer.name}`}
        description="维护客户名称、国家/渠道、默认外贸单据资料和人工跟进字段；订单统计自动汇总且保持只读。"
        actions={
          <>
            <Button href={`/customers/${id}`} variant="secondary">
              返回客户详情
            </Button>
            <Button href="/customers" variant="ghost">
              返回客户列表
            </Button>
          </>
        }
      />

      {error ? <Message tone="error" text={error} /> : null}
      {saved ? <Message tone="success" text="客户信息已保存。" /> : null}

      {/* Compact Read-Only Stats Strip */}
      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 text-xs text-slate-600 shadow-xs">
        <span className="tabular-nums">
          历史订单 <strong className="text-slate-950">{formatNumber(customer.total_orders)}</strong> 单 ·{" "}
          <strong className="text-slate-950">{formatNumber(customer.total_quantity)}</strong> 件
        </span>
        <span className="tabular-nums">
          历史销售额 <strong className="text-slate-950">{formatRmb(Number(customer.total_sales_rmb ?? 0))}</strong>
        </span>
        <span className="tabular-nums">
          首单 / 最近 <strong className="text-slate-800">{formatDate(customer.first_order_date)}</strong> /{" "}
          <strong className="text-slate-800">{formatDate(customer.last_order_date)}</strong>
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge>{customer.customer_value_level}</Badge>
          <Badge tone={customer.total_orders > 0 ? "success" : "info"}>{customer.repurchase_status}</Badge>
          <Badge
            tone={
              customer.follow_priority === "优先跟进"
                ? "danger"
                : customer.follow_priority === "可跟进"
                  ? "warning"
                  : "neutral"
            }
          >
            {customer.follow_priority}
          </Badge>
        </div>
      </div>

      <form action={saveAction} className="business-form space-y-4">
        <FormSection
          title="基础信息"
          description="客户名和国家/渠道可人工修正；联系方式保持只读，避免影响历史订单归属。"
        >
          <div className="customer-identity-grid">
            <label className={labelClassName}>
              客户名<span className="ml-1 text-rose-600">*</span>
              <input name="name" required defaultValue={customer.name} className={inputClassName} />
            </label>
            <div className="min-w-0">
              <div className={labelClassName}>联系方式（只读）</div>
              <div className="mt-2 flex h-10 items-center truncate rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-600">
                {customer.contact ?? "-"}
              </div>
            </div>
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
        </FormSection>

        <FormSection
          title="默认外贸单据资料（选填）"
          description="填写后，从客户页或该客户的订单一键制作 PI / CI 时会自动带入买方抬头、地址、币种与常用条款。"
        >
          <div className="business-field-grid">
            <FormField
              label="默认买方公司 / 抬头"
              name="default_buyer_name"
              defaultValue={customer.default_buyer_name ?? ""}
            />
            <label className={labelClassName}>
              默认结算币种
              <input
                name="default_currency"
                list="customer-currency-options"
                placeholder="如 USD / CNY / NGN"
                defaultValue={customer.default_currency ?? ""}
                className={inputClassName}
              />
              <datalist id="customer-currency-options">
                {DEFAULT_SETTINGS.currencies.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label className={labelClassName}>
              默认贸易条款
              <input
                name="default_incoterm"
                list="customer-incoterm-options"
                placeholder="如 EXW / FOB"
                defaultValue={customer.default_incoterm ?? ""}
                className={inputClassName}
              />
              <datalist id="customer-incoterm-options">
                {TRADE_SELECT_OPTIONS.incoterms.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
            </label>
            <label className={labelClassName}>
              默认付款条款
              <input
                name="default_payment_terms"
                list="customer-payment-terms-options"
                placeholder="如 Pay in Full / T/T"
                defaultValue={customer.default_payment_terms ?? ""}
                className={inputClassName}
              />
              <datalist id="customer-payment-terms-options">
                {TRADE_SELECT_OPTIONS.payment_terms.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
            </label>
          </div>
          <div className="mt-3">
            <FormField
              label="默认收货地址"
              name="default_buyer_address"
              textarea
              rows={2}
              defaultValue={customer.default_buyer_address ?? ""}
            />
          </div>
        </FormSection>

        <FormSection
          title="人工跟进摘要与提醒"
          description="用于快速修改提醒日期与备注；如需记录带渠道的完整跟进日志，建议在客户详情页「跟进时间线」追加。"
        >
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

        <div className="sticky bottom-2 z-10 flex flex-wrap items-center justify-end gap-2.5 rounded-2xl border border-slate-200/90 bg-white/95 px-4 py-3 shadow-lg shadow-slate-900/5 backdrop-blur">
          <Button href={`/customers/${id}`} variant="secondary">
            返回客户详情
          </Button>
          <Button href="/customers" variant="ghost">
            返回客户列表
          </Button>
          <Button type="submit">保存客户资料</Button>
        </div>
      </form>
    </>
  );
}

function Message({ tone, text }: { tone: "success" | "error"; text: string }) {
  const className =
    tone === "success"
      ? "mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
      : "mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800";
  return <div className={className}>{text}</div>;
}
