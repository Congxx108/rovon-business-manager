import { withCatalogAuth } from '@/lib/catalog/auth';
import { updateCatalogShare, deleteCatalogShare } from '@/lib/catalog/catalogShareRepository';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const PATCH = withCatalogAuth(
  async (request, context) => {
    const { id } = await context.params;
    return { share: await updateCatalogShare(id, (await request.json()) || {}) };
  },
  { fallbackError: '分享链接更新失败。', noStore: true }
);

export const DELETE = withCatalogAuth(
  async (_request, context) => {
    const { id } = await context.params;
    return deleteCatalogShare(id);
  },
  { fallbackError: '分享链接删除失败。', noStore: true }
);
