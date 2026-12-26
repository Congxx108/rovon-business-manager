"use client";

import { MutationForm, Field } from "./fulfillment-form";
import { useState } from "react";
import { CatalogPicker } from "./catalog-picker";
import { inputClassName } from "./ui";
import { SAMPLE_TYPES, SAMPLE_STATUSES } from "@/lib/crm-timeline";
import type { Sample } from "@/lib/samples";
import { normalizeCatalogLine } from "@/lib/catalog/sales-selection";

export type Option = { id: string; document_no: string };
export type SampleDraftPrefill = {
  sku_summary?: string;
  sample_type?: "现货样" | "OEM打样" | "色卡/配件";
  quantity?: number;
  notes?: string;
};

export function SampleForm({
  sample: s,
  customer,
  pi,
  next = false,
  prefill,
  done,
}: {
  sample?: Sample;
  customer: string;
  pi: Option[];
  next?: boolean;
  prefill?: SampleDraftPrefill | null;
  done: (id: string) => void;
}) {
  const r = next ? undefined : s?.revisions[0];
  const [line, setLine] = useState(s?.catalog_snapshot);
  const [picker, setPicker] = useState(false);
  const [sku, setSku] = useState(s?.sku_summary ?? prefill?.sku_summary ?? "");
  return (
    <>
      <MutationForm action="save" label={next ? "创建下一版" : "保存样品"} done={done}>
        <input type="hidden" name="id" value={s?.id ?? ""} />
        <input type="hidden" name="customer_id" value={customer} />
        <input type="hidden" name="updated_at" value={s?.updated_at ?? ""} />
        <input type="hidden" name="next" value={next ? "on" : ""} />
        <input type="hidden" name="catalog_snapshot" value={line ? JSON.stringify(line) : ""} />
        <div className="col-span-full flex flex-wrap items-center gap-3 font-semibold">
          <button type="button" className="text-blue-700" onClick={() => setPicker(true)}>
            从产品库选参考款
          </button>
          {line && (
            <button type="button" onClick={() => setLine(null)}>
              {line.orderCode} ×
            </button>
          )}
        </div>
        <label>
          款号 / 来样说明
          <input
            className={inputClassName}
            required
            name="sku_summary"
            maxLength={200}
            value={sku}
            onChange={(e) => setSku(e.target.value)}
          />
        </label>
        <label>
          样品类型
          <select className={inputClassName} name="sample_type" defaultValue={s?.sample_type ?? prefill?.sample_type ?? "OEM打样"}>
            {SAMPLE_TYPES.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <Field name="quantity" title="件数" type="number" required value={s?.quantity ?? prefill?.quantity ?? 1} />
        <Field name="owner_email" title="跟单邮箱" type="email" value={s?.owner_email} />
        <Field
          name="promised_ship_date"
          title="承诺寄样日"
          type="date"
          value={next ? null : s?.promised_ship_date}
        />
        <label>
          关联 PI
          <select className={inputClassName} name="linked_pi_id" defaultValue={s?.linked_pi_id ?? ""}>
            <option value="">无</option>
            {pi.map((d) => (
              <option key={d.id} value={d.id}>
                {d.document_no}
              </option>
            ))}
          </select>
        </label>
        <Field name="fee_currency" title="样费币种" required value={s?.fee_currency ?? "RMB"} />
        <Field name="foreign_amount" title="样费原币金额" type="number" value={s?.foreign_amount} />
        <Field
          name="sample_fee_rmb"
          title="应收样费 ¥"
          type="number"
          required
          value={s?.sample_fee_rmb ?? 0}
        />
        <Field
          name="express_fee_rmb"
          title="快递费 ¥（不抵扣）"
          type="number"
          required
          value={s?.express_fee_rmb ?? 0}
        />
        <label>
          抵扣约定
          <select
            className={inputClassName}
            name="deductible_policy"
            defaultValue={s?.deductible_policy ?? "不抵扣"}
          >
            {["免费", "不抵扣", "可抵扣"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <Field
          name="deductible_limit_rmb"
          title="约定抵扣上限 ¥"
          type="number"
          required
          value={s?.deductible_limit_rmb ?? 0}
        />
        <h4 className="col-span-full border-t pt-3 font-semibold">
          打样与寄送 · V{(s?.revisions[0]?.revision_no ?? 0) + (next || !s?.revisions.length ? 1 : 0)}
        </h4>
        <label>
          状态
          <select
            className={inputClassName}
            name="status"
            defaultValue={next ? "准备中" : (s?.status ?? "准备中")}
          >
            {SAMPLE_STATUSES.map((v) => (
              <option key={v} value={v}>
                {v === "已取消" ? "已归档 / 未成单" : v}
              </option>
            ))}
          </select>
        </label>
        <Field name="factory_name" title="制作单位" value={r?.factory_name} />
        <Field name="completed_date" type="date" title="完成日" value={r?.completed_date} />
        <Field name="changes_summary" title="本版工艺 / 改动" value={r?.changes_summary} />
        <Field name="courier" title="快递渠道" value={next ? null : s?.courier} />
        <Field name="tracking_no" title="快递单号" value={next ? null : s?.tracking_no} />
        <Field name="shipped_date" type="date" title="寄出日" value={next ? null : s?.shipped_date} />
        <Field name="received_date" type="date" title="签收日" value={next ? null : s?.received_date} />
        <Field name="auto_reminder_days" type="number" title="寄出后提醒天数（0 关闭）" value={7} />
        <Field name="customer_feedback" title="客户反馈" value={r?.customer_feedback} />
        <Field name="confirmed_evidence" title="确认依据（确认满意必填）" value={r?.confirmed_evidence} />
        <Field name="notes" title="备注" value={s?.notes ?? prefill?.notes} />
      </MutationForm>
      <CatalogPicker
        open={picker}
        max={1}
        onClose={() => setPicker(false)}
        onPick={([item]) => {
          setLine(normalizeCatalogLine(item));
          setSku([item.orderCode, item.specification].filter(Boolean).join(" "));
          setPicker(false);
        }}
      />
    </>
  );
}
