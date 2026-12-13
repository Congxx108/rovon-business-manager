import { withCatalogAuth } from '@/lib/catalog/auth';
import { readFactorySettings } from '@/lib/catalog/factoryRepository';
import { updateCatalogPreset, deleteCatalogPreset } from '@/lib/catalog/catalogPresetRepository';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const PATCH = withCatalogAuth(
  async (request, context) => {
    const [{ id }, body, settings] = await Promise.all([context.params, request.json(), readFactorySettings()]);
    return { preset: await updateCatalogPreset(id, body, settings) };
  },
  { fallbackError: '预设更新失败。', noStore: true }
);

export const DELETE = withCatalogAuth(
  async (_request, context) => deleteCatalogPreset((await context.params).id),
  { fallbackError: '预设删除失败。', noStore: true }
);
