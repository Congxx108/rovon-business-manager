const INLINE_ATTACHMENT_BYTES = 4 * 1024 * 1024;
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
export const ATTACHMENT_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;

async function readUploadResponse(response: Response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "附件上传失败，请重试");
  return body;
}

export async function uploadOrderAttachment(orderId: string, file: File, category: string, note: string) {
  const endpoint = `/api/orders/${orderId}/attachments`;
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error("请选择不超过 8 MB 的文件");
  const json = (body: Record<string, unknown>) => fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then(readUploadResponse);

  if (file.size > INLINE_ATTACHMENT_BYTES) {
    const { url, uploadId } = await json({ action: "prepare", size: file.size, mime: file.type });
    const uploaded = await fetch(url, {
      method: "PUT",
      body: file,
      credentials: "omit",
      redirect: "error",
      headers: { "Content-Type": file.type, "x-upsert": "false" },
    });
    if (!uploaded.ok) throw new Error("附件直传失败，请重试");
    const finalize = { action: "finalize", uploadId, fileName: file.name, category, note };
    return (await json(finalize).catch(async error => {
      if (!(error instanceof TypeError)) throw error;
      return json(finalize);
    })).attachment;
  }
  const form = new FormData();
  form.set("file", file);
  form.set("category", category);
  form.set("note", note);
  return (await fetch(endpoint, { method: "POST", body: form }).then(readUploadResponse)).attachment;
}
