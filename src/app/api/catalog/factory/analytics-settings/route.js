import { withCatalogAuth } from '@/lib/catalog/auth';
import { readAnalyticsSettings, saveAnalyticsSettings } from '@/lib/catalog/factoryAnalyticsRepository';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withCatalogAuth(() => readAnalyticsSettings(), { defaultStatus: 500, noStore: true });
export const PUT = withCatalogAuth(async request => saveAnalyticsSettings(await request.json()));
