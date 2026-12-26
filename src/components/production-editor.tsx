"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { materials, stages, type Task, type Style, type Drawing } from "@/lib/production/model";
import { Field, MutationForm } from "./fulfillment-form";
import { inputClassName } from "./ui";

export function ProductionEditor({
  order,
  owner,
  styles,
  task,
  drawings, defaultCraft, sampleReference, hasSample,
}: {
  order: string;
  owner?: string | null;
  styles: Style[];
  task?: Task;
  drawings: Drawing[];
  defaultCraft?: string | null;
  sampleReference?: string | null;
  hasSample: boolean;
}) {
  const router = useRouter();
  const [missing, setMissing] = useState(task?.material_checks ?? {});
  const [stage, setStage] = useState(task?.stage ?? stages[0]);
  const factoryType = task?.factory_type ?? styles.find((i) => i.allocated < i.quantity)?.mode;
  return (
    <MutationForm
      action="production"
      label={task ? "保存进度" : "创建生产任务"}
      done={(id) => router.replace("/production?order=" + order + "&task=" + id)}
    >
      <input type="hidden" name="order" value={order} />
      {task && (
        <>
          <input type="hidden" name="task" value={task.id} />
          <input type="hidden" name="expected" value={task.updated_at} />
        </>
      )}
      <Field
        name="factory_name"
        title="生产单位"
        value={task?.factory_name ?? (factoryType === "in_house" ? "自有工厂" : "")}
        required
      />
      <label>
        工厂类型
        <select className={inputClassName} name="factory_type" defaultValue={factoryType}>
          <option value="in_house">自有工厂</option>
          <option value="outsourced">外协加工</option>
        </select>
      </label>
      <Field name="owner_email" title="跟单邮箱" type="email" value={task?.owner_email ?? owner} />
      <Field name="planned_finish_date" title="计划完工日" type="date" value={task?.planned_finish_date} />
      <label>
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
      <div className="col-span-full flex flex-wrap items-start gap-4">
        <details className="flex-1">
          <summary className="cursor-pointer font-medium">
            关键物料 · {Object.keys(missing).length ? "缺 " + Object.keys(missing).join("、") : "无缺料标记"}
          </summary>
          <p className="mt-2 text-slate-500">仅勾选缺料项，可填写预计到料日。</p>
          <div className="grid gap-2 py-2 md:grid-cols-3">
            {materials.map((m) => (
              <div key={m}>
                <label>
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
                  />{" "}
                  {m}
                </label>
                {m in missing && (
                  <input
                    aria-label={m + "预计到料日"}
                    type="date"
                    name={"date" + m}
                    defaultValue={missing[m]}
                    className={inputClassName}
                  />
                )}
              </div>
            ))}
          </div>
        </details>
        <button
          type="button"
          className="text-blue-700"
          onClick={() => {
            setStage("生产中");
            setMissing({});
          }}
        >
          齐套开工
        </button>
      </div>
      <Field name="craft" title="本厂工艺要求（生产单可见）" value={task ? task.craft : defaultCraft} />
      <Field name="confirmation" title="样品确认依据（仅样号与版次）" value={task ? task.confirmation : sampleReference} />
      {hasSample && <p className="text-amber-800">本单已关联确认样，请核对样号、版次与工艺，避免填入客户或价格信息。</p>}
      <Field name="packaging" title="包装与箱规（生产单可见）" value={task?.packaging} />
      <div className="sm:col-span-2">
        本厂生产工艺图 · 仅勾选可下发图片
        {drawings.map((d) => (
          <label className="block" key={d.id}>
            <input
              type="checkbox"
              name="drawing"
              value={d.id}
              defaultChecked={task?.drawing_ids.includes(d.id)}
            />{" "}
            {d.file_name}
          </label>
        ))}
        {!drawings.length && <p className="text-xs text-slate-500">在下方上传生产工艺图后可选。</p>}
      </div>
      <p className="col-span-full text-slate-600">
        未分配的款填 0。合格与返工填当前数量，复验通过后请同步减少返工数。
      </p>
      {styles.map((s) => {
        const line = task?.production_task_items.find((l) => l.order_item_id === s.id);
        const max = s.quantity - s.allocated + (line?.allocated_qty ?? 0);
        if (!max && !line) return null;
        return (
          <div
            key={s.id}
            className="col-span-full grid gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-3 lg:grid-cols-6"
          >
            <input type="hidden" name="style" value={s.id} />
            <strong className="col-span-full">
              {s.code} · 共 {s.quantity} 件 · 本厂最多 {max} 件　
              {line?.task_color_breakdown ? "已覆盖配色" : s.colors}
            </strong>
            {(["allocate", "passed", "repair"] as const).map((k, i) => (
              <label key={k}>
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
            <label>
              验货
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
  );
}

export function SheetActions({ task, hasSample }: { task: Task; hasSample: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  const url = "/api/production/sheet?task=" + task.id;
  const versions = [...task.production_task_versions].sort((a, b) => b.version - a.version);
  async function issue() {
    if (hasSample && !task.confirmation?.trim() && !window.confirm("本单已关联确认样，但已保存的生产单缺少样号与版次。仍要下发吗？")) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(url, { method: "POST" });
      if (!res.ok) throw Error(await res.text());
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
    <section id="sheet" className="my-4 space-y-2 text-sm">
      <p>按已保存资料生成。下发前请预览，检查工艺、样品依据和图片中是否包含客户或价格信息。</p>
      <a className="text-blue-700" href={url} target="_blank" rel="noreferrer">
        预览生产单
      </a>
      <button
        type="button"
        disabled={busy}
        onClick={issue}
        className="ml-4 rounded-lg bg-blue-800 px-3 py-2 text-white"
      >
        {busy ? "生成中…" : "正式下发并下载 PDF"}
      </button>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {versions.map((v, i) => (
        <a
          className={"block " + (i === 0 ? "font-semibold text-blue-800" : "text-slate-600")}
          key={v.version}
          href={url + "&version=" + v.version}
          target="_blank"
          rel="noreferrer"
        >
          {i === 0 ? "最新 · " : ""}V{v.version}　{v.change_summary}　
          {new Date(v.issued_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}　{v.issued_by}　重打
        </a>
      ))}
    </section>
  );
}
