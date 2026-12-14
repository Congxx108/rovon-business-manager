import { NextResponse } from "next/server";
import { requireApiUser, unauthorizedApiResponse } from "@/lib/auth";
import { parseCustomerTextWithOptionalAi } from "@/lib/ai-helpers";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!(await requireApiUser())) return unauthorizedApiResponse();
  const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) {
    return NextResponse.json({ error: "请先粘贴客户发来的文字内容" }, { status: 400 });
  }
  if (text.length > 4000) {
    return NextResponse.json({ error: "粘贴内容过长（最多 4000 字）" }, { status: 400 });
  }
  const parsed = await parseCustomerTextWithOptionalAi(text);
  return NextResponse.json({ ok: true, parsed });
}
