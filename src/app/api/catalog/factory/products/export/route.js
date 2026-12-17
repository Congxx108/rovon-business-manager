import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { readFactoryProducts, readFactorySettings } from '@/lib/catalog/factoryRepository';
import { buildFactoryProductsCsv } from '@/lib/catalog/factoryCsvExport';
import { hongKongToday } from '@/lib/followups';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(request) {
  try {
    await requireAuthorizedUser(request);
  } catch (e) {
    return authErrorResponse(e);
  }
  try {
    const [products, settings] = await Promise.all([
      readFactoryProducts('factory'),
      readFactorySettings(),
    ]);
    const csv = buildFactoryProductsCsv(products, settings);
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="rovon-factory-products-${hongKongToday()}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    return Response.json(
      { error: e?.message || '导出产品表格失败，请稍后重试。' },
      { status: 500 },
    );
  }
}
