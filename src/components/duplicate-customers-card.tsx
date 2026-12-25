"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { mergeCustomersAction } from "@/app/(admin)/customers/actions";
import { Badge, Button } from "@/components/ui";
import type { DuplicateCustomerGroup } from "@/lib/customer-dedup";
import { formatDate, formatNumber, formatRmb } from "@/lib/format";

export function DuplicateCustomersCard({ groups }: { groups: DuplicateCustomerGroup[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [primaryByGroup, setPrimaryByGroup] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      groups.map((g) => {
        const best = [...g.members].sort(
          (a, b) => Number(b.total_sales_rmb ?? 0) - Number(a.total_sales_rmb ?? 0) || Number(b.total_orders ?? 0) - Number(a.total_orders ?? 0),
        )[0];
        return [g.key, best?.id ?? g.members[0]?.id ?? ""];
      }),
    ),
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  function handleMerge(group: DuplicateCustomerGroup, sourceId: string) {
    const targetId = primaryByGroup[group.key] || group.members[0]?.id;
    if (!targetId || targetId === sourceId) return;
    const source = group.members.find((m) => m.id === sourceId);
    const target = group.members.find((m) => m.id === targetId);
    if (!source || !target) return;

    const ok = window.confirm(
      `确认将「${source.name}」合并到主档案「${target.name}」？\n\n` +
      `系统将在同一事务内自动把所有关联订单、单据、跟进记录、画册分享、展厅询盘与样品记录归并到主档案，并保留副号码与备注，操作不可撤销。`,
    );
    if (!ok) return;

    setBusyKey(sourceId);
    setFeedback(null);
    startTransition(async () => {
      const res = await mergeCustomersAction(sourceId, targetId);
      setBusyKey(null);
      if (!res.ok) {
        setFeedback({ tone: "error", text: res.error || "客户合并失败，请重试。" });
        return;
      }
      const extraParts = [
        res.mergedInquiries ? `${res.mergedInquiries} 条询盘` : "",
        res.mergedSamples ? `${res.mergedSamples} 条样品` : "",
      ].filter(Boolean);
      setFeedback({
        tone: "ok",
        text: `已将「${source.name}」合并到「${target.name}」（迁移 ${res.mergedOrders ?? 0} 笔订单、${res.mergedDocs ?? 0} 份单据、${res.mergedFollowups ?? 0} 条跟进、${res.mergedShares ?? 0} 条分享${extraParts.length ? `、${extraParts.join("、")}` : ""}）。`,
      });
      router.refresh();
    });
  }

  return (
    <section id="duplicate-customers" className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm shadow-slate-200/70">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-950">疑似重复客户排查与一键合并</h2>
          <p className="mt-1 text-sm text-slate-500">
            自动忽略 WhatsApp 号码中的加号、空格、横杠及国际区号差异。先勾选要保留的「主档案」，再点右侧「合并到主档案」即可事务归并全部订单、单据与跟进记录。
          </p>
        </div>
        <Badge tone={groups.length > 0 ? "warning" : "success"}>
          {groups.length > 0 ? `发现 ${groups.length} 组疑似重复` : "未发现疑似重复"}
        </Badge>
      </div>

      {feedback ? (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          className={`mt-4 rounded-xl border px-4 py-3 text-sm font-medium ${
            feedback.tone === "error"
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {groups.length > 0 ? (
        <div className="mt-4 space-y-3">
          {groups.slice(0, 20).map((group) => {
            const targetId = primaryByGroup[group.key] || group.members[0]?.id || "";
            return (
              <div
                key={group.key}
                className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5"
              >
                <div className="mb-2.5 flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone="warning">{group.matchValue}</Badge>
                  <span className="font-medium text-amber-950">{group.reason}</span>
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  {group.members.map((member) => {
                    const isPrimary = member.id === targetId;
                    return (
                      <div
                        key={member.id}
                        className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm transition ${
                          isPrimary ? "border-blue-300 bg-blue-50/40" : "border-slate-200 bg-white"
                        }`}
                      >
                        <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                          <input
                            type="radio"
                            name={`primary-${group.key}`}
                            checked={isPrimary}
                            disabled={isPending}
                            onChange={() => setPrimaryByGroup((prev) => ({ ...prev, [group.key]: member.id }))}
                            className="mt-1 h-4 w-4 shrink-0 accent-[#0f274a]"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate font-semibold text-slate-900">{member.name}</span>
                              {isPrimary ? <Badge tone="info">主档案</Badge> : null}
                              <span className="text-xs font-normal text-slate-500">
                                {member.country || "未填国家"}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-xs text-slate-500">
                              {member.contact || "未填联系方式"} · {formatNumber(member.total_orders)} 单 · {formatRmb(Number(member.total_sales_rmb ?? 0))}
                              {member.last_order_date ? ` · 最近 ${formatDate(member.last_order_date)}` : ""}
                            </div>
                          </div>
                        </label>
                        <div className="flex shrink-0 items-center gap-2">
                          <Link
                            href={`/customers/${member.id}`}
                            className="text-xs font-semibold text-blue-700 hover:underline"
                          >
                            档案
                          </Link>
                          {!isPrimary ? (
                            <Button
                              type="button"
                              variant="warning"
                              disabled={isPending}
                              onClick={() => handleMerge(group, member.id)}
                              className="h-7 px-2.5 text-xs"
                            >
                              {busyKey === member.id ? "合并中…" : "合并到主档案"}
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
