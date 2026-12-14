import { createHmac, timingSafeEqual } from "node:crypto";

export const VERIFIED_AUTH_HEADER = "x-rovon-auth";
const MAX_AGE_MS = 30_000;

export type VerifiedAuthUser = {
  id: string;
  email: string;
  email_confirmed_at: string | null;
};

function signingSecret(): string | null {
  return process.env.AUTH_HEADER_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || null;
}

export function signVerifiedAuthHeader(user: VerifiedAuthUser): string | null {
  const secret = signingSecret();
  if (!secret) return null;
  const payload = Buffer.from(
    JSON.stringify({ ...user, ts: Date.now() }),
    "utf8",
  ).toString("base64url");
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyAuthHeader(raw: string | null): VerifiedAuthUser | null {
  if (!raw) return null;
  const secret = signingSecret();
  if (!secret) return null;
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;
  const payload = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as VerifiedAuthUser & { ts?: number };
    if (!parsed?.id || typeof parsed.ts !== "number" || Math.abs(Date.now() - parsed.ts) > MAX_AGE_MS) {
      return null;
    }
    return {
      id: parsed.id,
      email: parsed.email || "",
      email_confirmed_at: parsed.email_confirmed_at ?? null,
    };
  } catch {
    return null;
  }
}
