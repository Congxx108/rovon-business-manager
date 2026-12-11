import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { readAnalyticsSettings, saveAnalyticsSettings } from '@/lib/catalog/factoryAnalyticsRepository';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function GET(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try { return Response.json(await readAnalyticsSettings(), { headers: { 'Cache-Control': 'no-store' } }); }
  catch (e) { return Response.json({ error: e.message }, { status: 500 }); }
}
export async function PUT(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try { return Response.json(await saveAnalyticsSettings(await request.json())); }
  catch (e) { return Response.json({ error: e.message }, { status: e.status || 400 }); }
}
