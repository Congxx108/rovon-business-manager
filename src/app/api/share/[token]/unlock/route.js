import { getCatalogShareByToken } from '@/lib/catalog/catalogShareRepository';
import {
  shareBlockReason,
  SHARE_BLOCK_MESSAGES,
  verifySharePassword,
  shareCookieName,
  shareCookieValue,
} from '@/lib/catalog/shareSecurity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request, context) {
  try {
    const { token } = await context.params;
    const share = await getCatalogShareByToken(token);
    const blocked = shareBlockReason(share);
    if (blocked) {
      const msg = SHARE_BLOCK_MESSAGES[blocked] || SHARE_BLOCK_MESSAGES.not_found;
      return Response.json(
        { error: msg.en, errorZh: msg.zh, reason: blocked },
        { status: blocked === 'not_found' ? 404 : 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const body = await request.json().catch(() => ({}));
    if (!verifySharePassword(body?.password, share.passwordHash)) {
      return Response.json(
        { error: 'Incorrect password. Please try again.', errorZh: '访问密码不正确，请重试。' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    const cookie = `${shareCookieName(share.token)}=${encodeURIComponent(shareCookieValue(share))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secure}`;
    return Response.json(
      { ok: true },
      { headers: { 'Set-Cookie': cookie, 'Cache-Control': 'no-store' } }
    );
  } catch {
    return Response.json(
      { error: 'Unable to verify password right now.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
