import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { uploadFactoryImage, saveFactoryTemplate, clearFactoryTemplate, readFactoryImage } from '@/lib/catalog/factoryRepository';
export const runtime = 'nodejs';
export async function GET(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const url = new URL(request.url).searchParams.get('url');
    const bytes = await readFactoryImage(url || '');
    return new Response(bytes, { headers: { 'Content-Type': url?.endsWith('.png') ? 'image/png' : 'image/jpeg', 'Cache-Control': 'private, max-age=300' } });
  } catch (e) { return Response.json({ error: e.message }, { status: 404 }); }
}
export async function POST(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const form = await request.formData();
    if (form.get('slot')) return Response.json(await saveFactoryTemplate(form.get('category'), form.get('slot'), form.get('image'), form.has('updatedAt') ? JSON.parse(form.get('updatedAt')) : undefined));
    return Response.json({ url: await uploadFactoryImage(form.get('image')) });
  } catch (e) { return Response.json({ error: e.message }, { status: e.status || 400 }); }
}
export async function DELETE(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const body = await request.json();
    return Response.json(await clearFactoryTemplate(body.category, body.slot, body.updatedAt));
  } catch (e) { return Response.json({ error: e.message }, { status: e.status || 400 }); }
}
