import type { ParsedCustomerText } from "@/lib/ai-helpers";

/**
 * Shared client helper for /api/ai/parse-text used by order forms, trade documents,
 * new prospect creation, and panoramic follow-up logging.
 */
export async function requestParsedCustomerText(text: string): Promise<ParsedCustomerText> {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("请先粘贴需要识别的聊天记录或客户信息。");
  }
  const res = await fetch("/api/ai/parse-text", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: trimmed }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    error?: string;
    parsed?: ParsedCustomerText;
  };
  if (!res.ok || !json.parsed) {
    throw new Error(json.error || "文本识别失败，请手动填写。");
  }
  return json.parsed;
}
