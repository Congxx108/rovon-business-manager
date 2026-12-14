import { getCatalogShareByToken } from '@/lib/catalog/catalogShareRepository';
import { checkShareAccess, resolveShareProductsByIds } from '@/lib/catalog/catalogShareResolver';
import { createCatalogInquiry } from '@/lib/catalog/catalogInquiryRepository';
import { readCookieFromHeader, shareCookieName } from '@/lib/catalog/shareSecurity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_REQUESTS = 20;
const RATE_MAX_KEYS = 500;
const inquiryRateMap = new Map();

function isInquiryRateLimited(request, token) {
  const forwarded = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown';
  const ip = forwarded.split(',')[0].trim().slice(0, 64) || 'unknown';
  const key = `${ip}:${token.slice(0, 16)}`;
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;
  const recent = (inquiryRateMap.get(key) || []).filter(ts => ts > cutoff);
  if (recent.length >= RATE_MAX_REQUESTS) {
    inquiryRateMap.set(key, recent);
    return true;
  }
  recent.push(now);
  inquiryRateMap.delete(key);
  inquiryRateMap.set(key, recent);
  if (inquiryRateMap.size > RATE_MAX_KEYS) {
    const oldest = inquiryRateMap.keys().next().value;
    if (oldest) inquiryRateMap.delete(oldest);
  }
  return false;
}

export async function POST(request, context) {
  try {
    const { token } = await context.params;
    if (isInquiryRateLimited(request, token)) {
      return Response.json(
        { error: 'Too many requests. Please wait a moment and try again.' },
        { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } }
      );
    }

    const share = await getCatalogShareByToken(token);
    const cookie = readCookieFromHeader(request.headers.get('cookie'), shareCookieName(token));
    const access = checkShareAccess(share, cookie);
    if (access.status !== 'ok') {
      return Response.json(
        { error: 'Access denied.' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return Response.json(
        { error: 'Invalid inquiry payload.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    const requestedIds = rawItems.map(item => (typeof item?.productId === 'string' ? item.productId.trim() : '')).filter(Boolean);
    const { products, settings, registry, currencyPlan } = await resolveShareProductsByIds(share, requestedIds);
    const created = await createCatalogInquiry(share, body, products, settings, registry, currencyPlan);

    // Public response intentionally exposes ONLY the short code (never internal titles or customer IDs).
    return Response.json(
      { ok: true, shortCode: created.shortCode },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    const status = typeof err?.status === 'number' ? err.status : 500;
    return Response.json(
      { error: status < 500 ? err.message : 'Unable to record inquiry.' },
      { status, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
