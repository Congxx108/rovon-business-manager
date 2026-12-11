import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { readFactorySettings, saveFactorySettings } from '@/lib/catalog/factoryRepository';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function GET(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try { return Response.json(await readFactorySettings()); } catch (e) { return Response.json({ error: e.message }, { status: 500 }); }
}
export async function PUT(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  try { return Response.json(await saveFactorySettings(await request.json())); } catch (e) { return Response.json({ error: e.message }, { status: e.status || 400 }); }
}
