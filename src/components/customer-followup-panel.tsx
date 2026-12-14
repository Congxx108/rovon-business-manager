"use client";

import { useFormStatus } from "react-dom";
import { addCustomerFollowup, deleteCustomerFollowup } from "@/app/(admin)/customers/actions";
import { Badge, Button, inputClassName, textareaClassName } from "@/components/ui";
import {
  FOLLOWUP_ACTION_TYPES,
  FOLLOWUP_CHANNELS,
  FOLLOWUP_RESULT_OPTIONS,
  classifyFollowDue,
  hongKongToday,
} from "@/lib/followups";
import { formatDate } from "@/lib/format";
import type { CustomerFollowup } from "@/lib/types";

export function CustomerFollowupPanel({
  customerId,
  followups,
  tableMissing,
  legacySummary,
  embedded = false,
}: {
  customerId: string;
  followups: CustomerFollowup[];
  tableMissing?: boolean;
  legacySummary: {
    lastFollowDate: string | null;
    lastFollowResult: string | null;
    nextFollowDate: string | null;
    remark: string | null;
  };
  embedded?: boolean;
}) {
  const addAction = addCustomerFollowup.bind(null, customerId);
  const due = classifyFollowDue(legacySummary.nextFollowDate);

  const content = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-slate-950">跟进时间线</h2>
            {due.status === "overdue" ? <Badge tone="danger">{due.label}</Badge> : null}
            {due.status === "today" ? <Badge tone="warning">{due.label}</Badge> : null}
            {due.status === "soon" ? <Badge tone="info">{due.label}</Badge> : null}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            补录旧记录只更新历史。登记最新跟进时，可以设置或取消下次提醒，留空则保留现有提醒。
          </p>
        </div>
      </div>

      {tableMissing ? (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
          数据库执行跟进时间线迁移后，即可追加记录。
        </div>
      ) : null}

      <form action={addAction} className="mt-4 rounded-xl border border-slate-200/90 bg-slate-50/70 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="block text-xs font-medium text-slate-700">
            跟进日期
            <input name="follow_date" type="date" defaultValue={hongKongToday()} className={`${inputClassName} h-9!`} />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            沟通渠道
            <select name="channel" defaultValue="WhatsApp" className={`${inputClassName} h-9!`}>
              {FOLLOWUP_CHANNELS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-slate-700">
            动作类型
            <select name="action_type" defaultValue="常规跟进" className={`${inputClassName} h-9!`}>
              {FOLLOWUP_ACTION_TYPES.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-slate-700">
            跟进结果
            <select name="result" defaultValue="已联系-有兴趣" className={`${inputClassName} h-9!`}>
              <option value="">未选择</option>
              {FOLLOWUP_RESULT_OPTIONS.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-slate-700">
            下次联系提醒
            <input name="next_follow_date" type="date" className={`${inputClassName} h-9!`} />
          </label>
        </div>

        <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" name="clear_reminder" className="h-4 w-4 rounded border-slate-300" />
          取消现有提醒
        </label>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block flex-1 text-xs font-medium text-slate-700">
            本次跟进内容 / 客户反馈<span className="ml-1 text-rose-600">*</span>
            <textarea
              name="summary"
              required
              rows={2}
              placeholder="例如：发了新款旅行包 H5 链接，客户看中 TR-1001 和 SC-3005，下周一确认数量与报价。"
              className={`${textareaClassName} mt-1!`}
            />
          </label>
          <SubmitFollowupButton />
        </div>
      </form>

      <div className="mt-5">
        {followups.length > 0 ? (
          <ol className="space-y-3 border-l-2 border-slate-200 pl-4">
            {followups.map((item) => (
              <li key={item.id} className="relative rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
                <span className="absolute top-4 -left-[23px] h-2.5 w-2.5 rounded-full border-2 border-white bg-blue-600" />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <strong className="text-sm text-slate-950">{formatDate(item.follow_date)}</strong>
                    <Badge tone="info">{item.channel}</Badge>
                    <Badge>{item.action_type}</Badge>
                    {item.result ? <Badge tone="success">{item.result}</Badge> : null}
                    {item.next_follow_date ? (
                      <span className="text-slate-500">下次提醒：{formatDate(item.next_follow_date)}</span>
                    ) : null}
                  </div>
                  <form action={deleteCustomerFollowup.bind(null, customerId, item.id)}>
                    <button type="submit" className="text-xs font-medium text-slate-400 hover:text-rose-600">
                      删除
                    </button>
                  </form>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.summary}</p>
              </li>
            ))}
          </ol>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-4 text-sm text-slate-500">
            {legacySummary.lastFollowDate || legacySummary.remark ? (
              <div>
                <div className="font-medium text-slate-700">已有历史人工记录（时间线启用前）：</div>
                <div className="mt-1">
                  最后跟进：{formatDate(legacySummary.lastFollowDate)} · 结果：{legacySummary.lastFollowResult ?? "-"} · 备注：{legacySummary.remark ?? "-"}
                </div>
              </div>
            ) : (
              "暂无跟进记录，请在上方快速录入第一条沟通脉络。"
            )}
          </div>
        )}
      </div>
    </>
  );

  if (embedded) return <div>{content}</div>;

  return (
    <section className="mt-6 rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm shadow-slate-200/70">
      {content}
    </section>
  );
}

function SubmitFollowupButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="shrink-0">
      {pending ? "保存中..." : "追加跟进记录"}
    </Button>
  );
}
