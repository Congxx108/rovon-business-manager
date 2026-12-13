import { isSupabaseMode } from '@/lib/catalog/dataSource';
import { readFactoryImageVariant } from '@/lib/catalog/factoryRepository';
import { getCatalogShareByToken } from '@/lib/catalog/catalogShareRepository';
import { checkShareAccess, resolveShareImageUrl } from '@/lib/catalog/catalogShareResolver';
import { readCookieFromHeader, shareCookieName } from '@/lib/catalog/shareSecurity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request, context) {
  try {
    const { token } = await context.params;
    const share = await getCatalogShareByToken(token);
    const cookie = readCookieFromHeader(request.headers.get('cookie'), shareCookieName(token));
    const access = checkShareAccess(share, cookie);
    if (access.status !== 'ok') {
      return Response.json(
        { error: 'Catalog image access denied.' },
        { status: access.reason === 'not_found' ? 404 : 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const { searchParams } = new URL(request.url);
    const pid = searchParams.get('pid') || '';
    const rawIndex = Number(searchParams.get('i') || '0');
    const size = searchParams.get('size') === 'full' ? 'full' : 'thumb';

    const imageUrl = await resolveShareImageUrl(share, pid, Number.isInteger(rawIndex) ? rawIndex : 0);
    if (!imageUrl) {
      return Response.json({ error: 'Image not found.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }

    const output = await readFactoryImageVariant(imageUrl, size);
    const edgeCacheable = isSupabaseMode()
      && Boolean(share.publishedPresetId)
      && !share.passwordHash
      && !share.maxViews
      && !share.expiresAt;

    return new Response(output, {
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': edgeCacheable
          ? 'public, max-age=300, s-maxage=300, stale-while-revalidate=3600'
          : 'private, max-age=300',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  } catch {
    return Response.json({ error: 'Unable to load image.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
}
