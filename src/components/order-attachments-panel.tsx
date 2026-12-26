"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge, Button, inputClassName, labelClassName } from "@/components/ui";
import { uploadOrderAttachment } from "@/lib/order-attachment-upload";

type OrderAttachment = {
  id: string;
  order_id: string;
  category: string;
  file_name: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  note: string | null;
  uploaded_by: string | null;
  created_at: string;
};

const CATEGORIES = ["水单凭证", "物流底单", "交仓回执", "装船回执", "装箱实拍", "定制确认图", "产前样确认图", "大货验货图", "返工问题图", "生产工艺图", "其他凭证"] as const;

function formatSize(bytes: number) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function OrderAttachmentsPanel({ orderId, taskNo }: { orderId: string; taskNo?: string }) {
  const router = useRouter();
  const [attachments, setAttachments] = useState<OrderAttachment[]>([]);
  const [tableMissing, setTableMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>(taskNo ? "大货验货图" : "水单凭证");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/orders/${orderId}/attachments`, { cache: "no-store" })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })).catch(() => ({ ok: false, json: {} })))
      .then(({ ok, json }) => {
        if (!active) return;
        if (!ok) {
          setError(json.error || "附件加载失败");
          return;
        }
        setAttachments(Array.isArray(json.attachments) ? json.attachments : []);
        setTableMissing(Boolean(json.tableMissing));
      })
      .catch(() => {
        if (active) setError("附件加载失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [orderId]);

  async function handleUpload(file: File) {
    setUploading(true);
    setError("");
    setNotice("");
    try {
      const attachment = await uploadOrderAttachment(orderId, file, category, [taskNo, note.trim()].filter(Boolean).join(" · "));
      setAttachments((prev) => [attachment, ...prev.filter(item => item.id !== attachment.id)]);
      setNote("");
      setNotice("凭证附件已上传留档。");
      if ((taskNo && category === "生产工艺图") || category === "物流底单") router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "上传失败");
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(attachmentId: string) {
    setError("");
    setNotice("");
    const res = await fetch(
      `/api/orders/${orderId}/attachments?attachmentId=${encodeURIComponent(attachmentId)}`,
      { method: "DELETE" },
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || "删除失败");
      return;
    }
    setAttachments((prev) => prev.filter((item) => item.id !== attachmentId));
    setNotice("附件已删除。");
  }

  return (
    <section className="mt-5 rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm shadow-slate-200/70">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-950">
            订单凭证附件（水单 / 物流底单 / 装箱实拍）
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            集中留存客户付款水单、货代收货底单、出货装箱实拍或定制确认图（支持 JPG / PNG / WebP / PDF，单张最大 8 MB）。
          </p>
        </div>
        <Badge tone="neutral">{attachments.length} 份附件</Badge>
      </div>

      {tableMissing ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          提示：数据库尚未应用附件表迁移（`20261212140000_order_attachments.sql`），应用后即可上传并留存水单/底单附件。
        </p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 md:grid-cols-[180px_minmax(0,1fr)_auto]">
            <label className={labelClassName}>
              凭证类型
              <select
                className={inputClassName}
                value={category}
                disabled={uploading}
                onChange={(e) => setCategory(e.target.value as (typeof CATEGORIES)[number])}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClassName}>
              备注说明（可选）
              <input
                className={inputClassName}
                value={note}
                disabled={uploading}
                placeholder="例如：尾款微信转账截图 / 义乌货代仓库签收单"
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <div className="flex items-end">
              <label className="inline-flex h-10 cursor-pointer items-center justify-center rounded-lg border border-blue-700 bg-blue-700 px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-800">
                <span>{uploading ? "上传中…" : "选择文件上传"}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  disabled={uploading}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUpload(file);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>

          {error ? (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {notice}
            </div>
          ) : null}

          {loading ? (
            <p className="mt-4 text-sm text-slate-500">正在加载订单附件…</p>
          ) : attachments.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">暂无凭证附件。</p>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {attachments.map((item) => {
                const isImage = item.mime_type.startsWith("image/");
                const viewUrl = `/api/orders/${orderId}/attachments?view=${encodeURIComponent(item.id)}`;
                return (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3 shadow-xs"
                  >
                    <div className="flex items-start gap-3">
                      {isImage ? (
                        <a
                          href={viewUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={viewUrl}
                            alt={item.file_name}
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        </a>
                      ) : (
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-xs font-semibold text-slate-600">
                          PDF
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <Badge tone="neutral">{item.category}</Badge>
                          <span className="text-[11px] text-slate-400">
                            {formatSize(item.file_size)}
                          </span>
                        </div>
                        <div
                          className="mt-1 truncate text-sm font-medium text-slate-900"
                          title={item.file_name}
                        >
                          {item.file_name}
                        </div>
                        {item.note ? (
                          <div className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                            {item.note}
                          </div>
                        ) : null}
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-xs">
                      <span className="text-slate-400">
                        {item.created_at.slice(0, 10)}
                      </span>
                      <div className="flex items-center gap-3">
                        <a
                          href={viewUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-blue-700 hover:underline"
                        >
                          查看
                        </a>
                        <a
                          href={`${viewUrl}&download=1`}
                          className="font-semibold text-slate-600 hover:underline"
                        >
                          下载
                        </a>
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-6! px-1.5! text-xs! text-rose-700!"
                          onClick={() => void handleDelete(item.id)}
                        >
                          删除
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
