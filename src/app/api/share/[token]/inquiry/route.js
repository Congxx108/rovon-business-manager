import { getCatalogShareByToken } from '@/lib/catalog/catalogShareRepository';
import { checkShareAccess, resolveShareProducts } from '@/lib/catalog/catalogShareResolver';
import { createCatalogInquiry } from '@/lib/catalog/catalogInquiryRepository';
import { readCookieFromHeader, shareCookieName } from '@/lib/catalog/shareSecurity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request, context) {
  try {
    const { token } = await context.params;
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

    const { products, settings, registry, currencyPlan } = await resolveShareProducts(share);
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
