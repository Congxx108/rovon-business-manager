import { withCatalogAuth } from '@/lib/catalog/auth';
import { availableFactoryFonts } from '@/lib/catalog/factoryFonts';

export const runtime = 'nodejs';
export const GET = withCatalogAuth(() => availableFactoryFonts(), { defaultStatus: 500 });
