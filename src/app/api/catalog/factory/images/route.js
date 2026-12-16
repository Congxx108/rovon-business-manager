import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { uploadFactoryImage, saveFactoryTemplate, clearFactoryTemplate, readFactoryImage, checkFactoryTemplateTarget } from '@/lib/catalog/factoryRepository';
import { prepareFactoryTemplateUpload, withFactoryTemplateUpload } from '@/lib/catalog/factoryTemplateUpload';
export const runtime = 'nodejs';
export async function GET(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    const url = new URL(request.url).searchParams.get('url');
    const bytes = await readFactoryImage(url || '');
    let offset = 0;
    const stream = new ReadableStream({
      pull(controller) {
        if (offset >= bytes.length) { controller.close(); return; }
        const chunk = bytes.subarray(offset, offset + 64 * 1024);
        controller.enqueue(chunk);
        offset += chunk.length;
      },
    });
    return new Response(stream, { headers: { 'Content-Type': url?.endsWith('.png') ? 'image/png' : 'image/jpeg', 'Cache-Control': 'private, max-age=300' } });
  } catch (e) { return Response.json({ error: e.message }, { status: 404 }); }
}
export async function POST(request) {
  let user;
  try { user = await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try {
    if (request.headers.get('content-type')?.startsWith('application/json')) {
      const { action, category, slot, updatedAt, size, type, uploadId } = await request.json();
      if (action === 'prepare-template') {
        await checkFactoryTemplateTarget(category, slot, updatedAt);
        return Response.json(await prepareFactoryTemplateUpload(user.id, { size, type }));
      }
      if (action === 'save-template') {
        const settings = await withFactoryTemplateUpload(user.id, uploadId,
          image => saveFactoryTemplate(category, slot, image, updatedAt));
        return Response.json(settings);
      }
      return Response.json({ error: '模板上传操作无效。' }, { status: 400 });
    }
    const form = await request.formData();
    const images = form.getAll('batchImage');
    if (images.length) {
      if (images.length > 5) return Response.json({ error: '每次最多上传 5 张图片。' }, { status: 400 });
      const results = [];
      for (let i = 0; i < images.length; i += 2) {
        const part = await Promise.all(images.slice(i, i + 2).map(async image => {
          try { return { url: await uploadFactoryImage(image) }; }
          catch (error) { return { error: error.message }; }
        }));
        results.push(...part);
      }
      return Response.json(results);
    }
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
