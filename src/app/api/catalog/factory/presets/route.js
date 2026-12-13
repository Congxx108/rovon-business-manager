import { withCatalogAuth } from '@/lib/catalog/auth';
import { readFactorySettings } from '@/lib/catalog/factoryRepository';
import { listCatalogPresets, createCatalogPreset } from '@/lib/catalog/catalogPresetRepository';
import { listPresetPublications } from '@/lib/catalog/catalogShareRepository';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withCatalogAuth(
  async () => {
    const [presets, publications] = await Promise.all([listCatalogPresets(), listPresetPublications()]);
    const byPreset = new Map(publications.map(share => [share.publishedPresetId, share]));
    return { presets: presets.map(preset => ({ ...preset, publication: byPreset.get(preset.id) || null })) };
  },
  { defaultStatus: 500, fallbackError: '预设读取失败。', noStore: true }
);

export const POST = withCatalogAuth(
  async (request, _context, user) => {
    const [body, settings] = await Promise.all([request.json(), readFactorySettings()]);
    const preset = await createCatalogPreset(body, settings, user.id);
    return Response.json({ preset }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  },
  { fallbackError: '预设保存失败。', noStore: true }
);
