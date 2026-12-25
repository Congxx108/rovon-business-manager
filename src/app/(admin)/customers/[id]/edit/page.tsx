import Link from "next/link";
import { notFound } from "next/navigation";
import {
  CustomerPrimaryIdentityFields,
  CustomerSecondaryContactsEditor,
} from "@/components/customer-contacts-editor";
import { CustomerCrmFields } from "@/components/customer-crm-fields";
import { FormField } from "@/components/form-field";
import { CustomerReturnLink } from "@/components/list-position";
import { PageHeader } from "@/components/page-header";
import { Badge, Button, FormSection, inputClassName, labelClassName } from "@/components/ui";
import { updateCustomerFollowFields } from "@/app/(admin)/customers/actions";
import { getCustomerById } from "@/lib/data";
import { countryOptionsWithCurrent } from "@/lib/countries";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";
import { DEFAULT_SETTINGS, TRADE_SELECT_OPTIONS } from "@/lib/trade-documents/model";

export const dynamic = "force-dynamic";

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
        description="维护客户主/副联系方式、常用国内货代仓、默认外贸单据资料和人工跟进字段；订单统计自动汇总且保持只读。"
        actions={
          <>
            <Button href={`/customers/${id}`} variant="secondary">
              返回客户详情
            </Button>
            <CustomerReturnLink>返回客户列表</CustomerReturnLink>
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
          {customer.days_since_last_order != null ? `（距今 ${customer.days_since_last_order} 天）` : ""}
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
          title="基础身份与主联系方式"
          description="支持安全修正客户名、主联系方式与国家/渠道；更改主联系方式时系统会先锚定历史订单和单据归属。"
        >
          <CustomerPrimaryIdentityFields
            initialName={customer.name}
            initialContact={customer.contact ?? ""}
            initialCountry={customer.country ?? ""}
            countryOptions={countryOptions}
          />
        </FormSection>

        <FormSection
          title="商机阶段、获客来源与客户标签"
          description="维护意向客户的推进阶段（成单后自动锁定为「已成交」）、主沟通号（WA1–WA4）及定向推新品标签。"
        >
          <CustomerCrmFields
            totalOrders={customer.total_orders}
            initialStage={customer.pipeline_stage}
            initialLostReason={customer.lost_reason}
            initialLeadSource={customer.lead_source}
            initialWaChannel={customer.wa_channel}
            initialTags={customer.tags}
          />
        </FormSection>

        <FormSection
          title="副联系人 / 多渠道账号与常用货代仓"
          description="集中记录客户备用 WhatsApp、老板/采购/财务账号及国内货代仓库地址，方便发货和多人协作查找。"
        >
          <CustomerSecondaryContactsEditor initialContacts={customer.secondary_contacts} />
          <div className="mt-4">
            <FormField
              label="常用国内货代 / 仓库与唛头"
              name="shipping_warehouse"
              textarea
              rows={2}
              placeholder="例如：广州三元里 XX 货代仓（联系人张生 138xxxx），外箱唛头 ROVON-LAGOS"
              defaultValue={customer.shipping_warehouse ?? ""}
            />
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
          title="下次联系提醒与长期备注"
          description="可随时调整提醒日期与长期客户备忘；具体沟通记录与「不再跟进」状态请在客户详情页全景时间线追加，以保持记录与商机阶段同步。"
        >
          <input type="hidden" name="last_follow_date" value={customer.last_follow_date ?? ""} />
          <input type="hidden" name="last_follow_result" value={customer.last_follow_result ?? ""} />
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600">
            <span>
              最近一次跟进：
              <strong className="ml-1 text-slate-900">
                {customer.last_follow_date ? formatDate(customer.last_follow_date) : "暂无记录"}
              </strong>
              {customer.last_follow_result ? ` · ${customer.last_follow_result}` : ""}
            </span>
            <Link href={`/customers/${id}`} className="font-semibold text-blue-700 hover:underline">
              去全景时间线追加跟进 →
            </Link>
          </div>
          <div className="business-field-grid">
            <FormField label="下次联系提醒日期" name="next_follow_date" type="date" defaultValue={customer.next_follow_date ?? ""} />
          </div>
          <div className="mt-3">
            <FormField label="长期客户备注" name="remark" textarea defaultValue={customer.remark ?? ""} />
          </div>
        </FormSection>

        <div className="sticky bottom-2 z-10 flex flex-wrap items-center justify-end gap-2.5 rounded-2xl border border-slate-200/90 bg-white/95 px-4 py-3 shadow-lg shadow-slate-900/5 backdrop-blur">
          <Button href={`/customers/${id}`} variant="secondary">
            返回客户详情
          </Button>
          <CustomerReturnLink>返回客户列表</CustomerReturnLink>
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
