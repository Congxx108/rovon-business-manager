import { withCatalogAuth } from '@/lib/catalog/auth';
import { readFactorySettings, saveFactorySettings } from '@/lib/catalog/factoryRepository';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withCatalogAuth(() => readFactorySettings(), { defaultStatus: 500 });
export const PUT = withCatalogAuth(async request => saveFactorySettings(await request.json()));
