import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { uploadFactoryTexture, readCustomTexture } from '@/lib/catalog/factoryTextureRepository';
import { readBuiltinTexture } from '@/lib/catalog/factoryTextures';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const query = new URL(request.url).searchParams, id = query.get('id'), source = query.get('source') === '1';
    const bytes = query.get('builtin') ? await readBuiltinTexture(query.get('builtin')) : await readCustomTexture({ type: 'custom', id, sourceId: id }, source);
    return new Response(bytes, { headers: { 'Content-Type': source ? 'image/jpeg' : 'image/png', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
  } catch { return Response.json({ error: '纹理图片不存在。' }, { status: 404 }); }
}
export async function POST(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const form = await request.formData();
    const previous = form.get('texture') ? JSON.parse(form.get('texture')) : null;
    return Response.json(await uploadFactoryTexture(form.get('image'), previous, { x: form.get('x') ?? 0.5, y: form.get('y') ?? 0.5 }));
  } catch (e) { return Response.json({ error: e.message || '纹理处理失败，请换一张图片。' }, { status: 400 }); }
}
