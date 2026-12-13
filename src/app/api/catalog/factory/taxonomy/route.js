import { withCatalogAuth } from '@/lib/catalog/auth';
import { readTaxonomySettings, saveTaxonomySettings } from '@/lib/catalog/factoryTaxonomyRepository';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withCatalogAuth(() => readTaxonomySettings(), { defaultStatus: 500, noStore: true });
export const PUT = withCatalogAuth(async request => saveTaxonomySettings(await request.json()));
