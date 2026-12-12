import { getCatalogShareByToken, recordShareEvent } from '@/lib/catalog/catalogShareRepository';
import { checkShareAccess, resolveShareProducts } from '@/lib/catalog/catalogShareResolver';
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
      return Response.json({ error: 'Access denied.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
    }
    const body = await request.json().catch(() => ({}));
    const eventType = body?.eventType;
    if (!['product_click', 'whatsapp_inquiry'].includes(eventType)) {
      return Response.json({ error: 'Invalid event type.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }
    let productId = null;
    let productSku = null;
    if (eventType === 'product_click') {
      const { products } = await resolveShareProducts(share);
      const matched = products.find(p => p.id === body?.productId);
      if (!matched) {
        return Response.json({ error: 'Product not in share.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
      }
      productId = matched.id;
      productSku = String(body?.productSku || matched.sku || '').slice(0, 64);
    }
    const meta = {};
    if (eventType === 'whatsapp_inquiry' && Array.isArray(body?.items)) {
      meta.itemCount = Math.min(body.items.length, 200);
      meta.skus = body.items.slice(0, 20).map(item => String(item || '').slice(0, 40));
    }
    await recordShareEvent(share, { eventType, productId, productSku, meta });
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ error: 'Event ignored.' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
