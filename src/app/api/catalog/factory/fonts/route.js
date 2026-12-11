import { requireAuthorizedUser, authErrorResponse } from '@/lib/catalog/auth';
import { availableFactoryFonts } from '@/lib/catalog/factoryFonts';
export const runtime = 'nodejs';
export async function GET(request) {
  try { await requireAuthorizedUser(request); } catch (e) { return authErrorResponse(e); }
  return Response.json(await availableFactoryFonts());
}
