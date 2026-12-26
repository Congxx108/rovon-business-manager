"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { materials, stages, type Task, type Style, type Drawing } from "@/lib/production/model";
import { Field, MutationForm } from "./fulfillment-form";
import { Badge, Button, inputClassName } from "./ui";

export function ProductionEditor({
  order,
  owner,
  styles,
  task,
  drawings,
  defaultCraft,
  defaultFactoryName,
  sampleReference,
  hasSample,
}: {
  order: string;
  owner?: string | null;
  styles: Style[];
  task?: Task;
  drawings: Drawing[];
  defaultCraft?: string | null;
  defaultFactoryName?: string | null;
  sampleReference?: string | null;
  hasSample: boolean;
}) {
  const router = useRouter();
  const [missing, setMissing] = useState(task?.material_checks ?? {});
  const [stage, setStage] = useState(task?.stage ?? stages[0]);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const factoryType = task?.factory_type ?? styles.find((i) => i.allocated < i.quantity)?.mode;
  const canDeleteTask =
    Boolean(task) &&
    (task?.production_task_versions?.length ?? 0) === 0 &&
    (task?.production_task_items ?? []).every((l) => l.passed_qty === 0 && l.rework_qty === 0);

  async function handleDeleteTask() {
    if (!task || !window.confirm(`确认删除未下发的生产任务 ${task.task_no} 吗？`)) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const res = await fetch(
        `/api/production?order=${encodeURIComponent(order)}&task=${encodeURIComponent(task.id)}`,
        { method: "DELETE" },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "删除任务失败");
      router.replace("/production?order=" + order);
      router.refresh();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "删除任务失败");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-3">
      <MutationForm
        action="production"
        label={task ? "保存生产进度" : "创建生产任务"}
        done={(id) => router.replace("/production?order=" + order + "&task=" + id)}
      >
        <input type="hidden" name="order" value={order} />
        {task ? (
          <>
            <input type="hidden" name="task" value={task.id} />
            <input type="hidden" name="expected" value={task.updated_at} />
          </>
        ) : null}
        <Field
          name="factory_name"
          title="生产单位"
          value={task?.factory_name ?? (defaultFactoryName || (factoryType === "in_house" ? "自有工厂" : ""))}
          required
        />
        <label className="block text-xs font-medium text-slate-700">
          工厂类型
          <select className={inputClassName} name="factory_type" defaultValue={factoryType}>
            <option value="in_house">自有工厂</option>
            <option value="outsourced">外协加工</option>
          </select>
        </label>
        <Field name="owner_email" title="跟单邮箱" type="email" value={task?.owner_email ?? owner} />
        <Field name="planned_finish_date" title="计划完工日" type="date" value={task?.planned_finish_date} />
        <label className="block text-xs font-medium text-slate-700">
          当前阶段
          <select
            name="stage"
            value={stage}
            onChange={(e) => setStage(e.target.value)}
            className={inputClassName}
          >
            {stages.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <Field name="blocker_note" title="阻塞原因" value={task?.blocker_note} required={stage === "暂停"} />

        <div className="col-span-full flex flex-wrap items-start gap-4 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
          <details className="flex-1">
            <summary className="cursor-pointer text-xs font-semibold text-slate-700">
              关键物料核对 · {Object.keys(missing).length ? "缺 " + Object.keys(missing).join("、") : "无缺料标记"}
            </summary>
            <p className="mt-1.5 text-xs text-slate-500">仅勾选缺料项，可填写预计到料日。</p>
            <div className="grid gap-2 py-2 md:grid-cols-3">
              {materials.map((m) => (
                <div key={m}>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      name={m}
                      checked={m in missing}
                      onChange={(e) => {
                        const next = { ...missing };
                        if (e.target.checked) next[m] = "";
                        else delete next[m];
                        setMissing(next);
                      }}
                    />
                    {m}
                  </label>
                  {m in missing ? (
                    <input
                      aria-label={m + "预计到料日"}
                      type="date"
                      name={"date" + m}
                      defaultValue={missing[m]}
                      className={inputClassName}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          </details>
          <button
            type="button"
            className="inline-flex h-7 cursor-pointer items-center rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
            onClick={() => {
              setStage("生产中");
              setMissing({});
            }}
          >
            齐套开工
          </button>
        </div>

        <Field
          name="oem_brand_logo"
          title="OEM 客户品牌标 / Logo 印制（生产单可见，允许印制客户自有 Logo）"
          value={task?.oem_brand_logo}
        />
        <Field name="craft" title="本厂工艺要求（生产单可见）" value={task ? task.craft : defaultCraft} />
        <Field name="confirmation" title="样品确认依据（仅样号与版次）" value={task ? task.confirmation : sampleReference} />
        <Field name="packaging" title="包装与箱规（生产单可见）" value={task?.packaging} />
        {hasSample ? (
          <p className="col-span-full text-xs text-amber-800">
            本单已关联确认样，请核对样号、版次与工艺；客户自有品牌 Logo 请填在「OEM 客户品牌标」栏，切勿填入成交价或客户电话。
          </p>
        ) : null}

        <div className="col-span-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
          <div className="text-xs font-semibold text-slate-700">本厂生产工艺图 · 勾选后随生产单 PDF 下发</div>
          <div className="mt-2 flex flex-wrap gap-3">
            {drawings.map((d) => (
              <label className="flex items-center gap-1.5 text-xs text-slate-700" key={d.id}>
                <input
                  type="checkbox"
                  name="drawing"
                  value={d.id}
                  defaultChecked={task?.drawing_ids.includes(d.id)}
                />
                {d.file_name}
              </label>
            ))}
            {!drawings.length ? <p className="text-xs text-slate-500">在下方上传生产工艺图后可选。</p> : null}
          </div>
        </div>

        <p className="col-span-full text-xs text-slate-600">
          未分配的款填 0。合格与返工填当前数量，复验通过后请同步减少返工数。
        </p>

        {styles.map((s) => {
          const line = task?.production_task_items.find((l) => l.order_item_id === s.id);
          const max = s.quantity - s.allocated + (line?.allocated_qty ?? 0);
          if (!max && !line) return null;
          return (
            <div
              key={s.id}
              className="col-span-full grid gap-2.5 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-3 lg:grid-cols-6"
            >
              <input type="hidden" name="style" value={s.id} />
              <div className="col-span-full flex flex-wrap items-center gap-2 text-xs">
                <strong className="text-sm text-slate-950">{s.code}</strong>
                <Badge tone="neutral">共 {s.quantity} 件</Badge>
                <Badge tone="info">本厂最多 {max} 件</Badge>
                <span className="text-slate-500">{line?.task_color_breakdown ? "已覆盖配色" : s.colors}</span>
              </div>
              {(["allocate", "passed", "repair"] as const).map((k, i) => (
                <label key={k} className="block text-xs font-medium text-slate-700">
                  {["分配", "合格", "返工"][i]}
                  <input
                    className={inputClassName}
                    type="number"
                    min={0}
                    max={max}
                    required
                    name={k + s.id}
                    defaultValue={[line?.allocated_qty, line?.passed_qty, line?.rework_qty][i] ?? 0}
                  />
                </label>
              ))}
              <label className="block text-xs font-medium text-slate-700">
                验货状态
                <select name={"qc" + s.id} defaultValue={line?.qc_status ?? "待验"} className={inputClassName}>
                  {["待验", "免验", "合格", "需返工"].map((q) => (
                    <option key={q}>{q}</option>
                  ))}
                </select>
              </label>
              <Field name={"colors" + s.id} title="分厂配色（空则继承）" value={line?.task_color_breakdown} />
              <Field name={"note" + s.id} title="质检备注" value={line?.qc_note} />
            </div>
          );
        })}
      </MutationForm>

      {canDeleteTask ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200/80 bg-rose-50/60 px-4 py-2.5 text-xs">
          <span className="text-rose-800">
            此任务尚未下发生产单且无验货记录，如建错工厂或分单错误可直接删除。
          </span>
          <div className="flex items-center gap-2">
            {deleteError ? <span className="text-rose-700">{deleteError}</span> : null}
            <Button type="button" variant="secondary" disabled={deleting} onClick={handleDeleteTask} className="h-8 px-3 text-xs text-rose-700">
              {deleting ? "删除中…" : "删除此生产任务"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function SheetActions({ task, hasSample }: { task: Task; hasSample: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [canAllowOem, setCanAllowOem] = useState(false);
  const [allowOem, setAllowOem] = useState(false);
  const router = useRouter();
  const baseUrl = "/api/production/sheet?task=" + task.id;
  const previewUrl = allowOem ? baseUrl + "&allowOem=1" : baseUrl;
  const versions = [...task.production_task_versions].sort((a, b) => b.version - a.version);

  async function issue() {
    if (
      hasSample &&
      !task.confirmation?.trim() &&
      !window.confirm("本单已关联确认样，但已保存的生产单缺少样号与版次。仍要下发吗？")
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(previewUrl, { method: "POST" });
      if (!res.ok) {
        const text = await res.text();
        let msg = text;
        try {
          const parsed = JSON.parse(text) as { error?: string; canAllowOem?: boolean };
          msg = parsed.error || text;
          setCanAllowOem(Boolean(parsed.canAllowOem));
        } catch {
          setCanAllowOem(false);
        }
        throw Error(msg);
      }
      setCanAllowOem(false);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await res.blob());
      link.download = res.headers.get("X-Sheet-Name") || "production.pdf";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="sheet" className="ui-panel my-4 space-y-3 p-4 text-sm">
      <div>
        <h3 className="font-semibold text-slate-950">工厂生产通知单 PDF</h3>
        <p className="mt-1 text-xs text-slate-500">
          按已保存资料生成。严禁泄露成交价与客户电话；客户自有品牌 Logo 可填在「OEM 客户品牌标」栏直接打印。
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <a
          className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          href={previewUrl}
          target="_blank"
          rel="noreferrer"
        >
          预览生产单 PDF
        </a>
        <Button type="button" disabled={busy} onClick={issue}>
          {busy ? "生成中…" : "正式下发并下载 PDF"}
        </Button>
      </div>

      {canAllowOem || allowOem ? (
        <label className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          <input
            type="checkbox"
            checked={allowOem}
            onChange={(e) => setAllowOem(e.target.checked)}
            className="h-4 w-4 rounded border-amber-400"
          />
          确认以上命中词条属于客户自有 OEM 品牌标 / Logo 印制要求，允许下发给工厂
        </label>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {error}
        </p>
      ) : null}

      {versions.length > 0 ? (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50">
          {versions.map((v, i) => (
            <a
              className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs transition hover:bg-blue-50/50 ${
                i === 0 ? "font-semibold text-blue-800" : "text-slate-600"
              }`}
              key={v.version}
              href={baseUrl + "&version=" + v.version}
              target="_blank"
              rel="noreferrer"
            >
              <span>
                {i === 0 ? "最新 · " : ""}V{v.version} · {v.change_summary}
              </span>
              <span className="text-slate-500">
                {new Date(v.issued_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })} · {v.issued_by} · 重打 PDF
              </span>
            </a>
          ))}
        </div>
      ) : null}
    </section>
  );
}
