import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { readTaxonomySettings, saveTaxonomySettings } from '@/lib/catalog/factoryTaxonomyRepository';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function GET(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try { return Response.json(await readTaxonomySettings(), { headers: { 'Cache-Control': 'no-store' } }); }
  catch (e) { return Response.json({ error: e.message }, { status: 500 }); }
}
export async function PUT(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try { return Response.json(await saveTaxonomySettings(await request.json())); }
  catch (e) { return Response.json({ error: e.message }, { status: e.status || 400 }); }
}
