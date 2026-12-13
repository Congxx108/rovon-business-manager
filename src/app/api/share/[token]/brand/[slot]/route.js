import { isSupabaseMode } from '@/lib/catalog/dataSource';
import { readShowroomPhoto } from '@/lib/catalog/factoryRepository';
import { getCatalogShareByToken } from '@/lib/catalog/catalogShareRepository';
import { checkShareAccess } from '@/lib/catalog/catalogShareResolver';
import { readCookieFromHeader, shareCookieName } from '@/lib/catalog/shareSecurity';

export const runtime = 'nodejs';

export async function GET(request, context) {
  const noStoreHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
  try {
    const { token, slot } = await context.params;
    const share = await getCatalogShareByToken(token);
    const cookie = readCookieFromHeader(request.headers.get('cookie'), shareCookieName(token));
    if (checkShareAccess(share, cookie).status === 'ok') {
      const image = await readShowroomPhoto(slot);
      const edgeCacheable = isSupabaseMode()
        && Boolean(share.publishedPresetId)
        && !share.passwordHash
        && !share.maxViews
        && !share.expiresAt;
      return new Response(image, {
        headers: {
          'Content-Type': 'image/jpeg',
          'Cache-Control': edgeCacheable
            ? 'public, max-age=300, s-maxage=300, stale-while-revalidate=3600'
            : 'private, max-age=300',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      });
    }
  } catch {
    // A missing asset and an inaccessible link have the same public response.
  }
  return Response.json({ error: 'Showroom photo unavailable.' }, { status: 404, headers: noStoreHeaders });
}
