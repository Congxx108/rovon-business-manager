import { withCatalogAuth } from '@/lib/catalog/auth';
import { readFactoryOrder, saveFactoryOrder } from '@/lib/catalog/factoryOrderRepository';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withCatalogAuth(() => readFactoryOrder(), { defaultStatus: 500, noStore: true });
export const PUT = withCatalogAuth(async request => saveFactoryOrder(await request.json()));
