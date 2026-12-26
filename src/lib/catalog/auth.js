import * as nextCache from 'next/cache';
import { getCurrentUser } from '@/lib/auth';
import { catalogEnabled } from './dataSource.js';

export function invalidateCatalogCache() {
  const revalidateTag = nextCache?.revalidateTag;
  if (typeof revalidateTag !== 'function') return;
  try {
    revalidateTag('catalog', { expire: 0 });
  } catch {
    // Outside Next.js request context (e.g. isolated unit tests).
  }
}

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

export function checkCatalogOrigin(request) {
  if (['GET', 'HEAD'].includes(request.method)) return;
  const url = new URL(request.url);
  // Next.js can substitute localhost in the route URL while retaining the actual
  // Host header used by the browser (for example, 127.0.0.1 in a local preview).
  const origin = url.protocol + '//' + (request.headers.get('host') || url.host);
  if (request.headers.get('origin') !== origin) {
    throw failure(403, '请求来源不正确。');
  }
}

// Single-team unified auth: any authenticated Supabase operator has full catalog access.
export async function authorizeCatalogUser(user) {
  if (!user) throw failure(401, '登录已失效，请重新登录。');
  if (!catalogEnabled()) throw failure(404, '产品手册尚未启用。');
  return {
    id: user.id,
    email: user.email?.trim().toLowerCase() ?? '',
    role: 'owner',
    active: true,
  };
}

export async function requireAuthorizedUser(request) {
  if (request) checkCatalogOrigin(request);
  const user = await getCurrentUser();
  const expectedUser = request?.headers.get('x-catalog-user');
  if (expectedUser && user?.id !== expectedUser) {
    throw failure(401, '请使用打开此工作台时的账号重新登录。');
  }
  return authorizeCatalogUser(user);
}

export function authErrorResponse(error) {
  return Response.json(
    { error: error.status ? error.message : '产品手册请求失败，请稍后重试。' },
    { status: error.status || 500, headers: { 'Cache-Control': 'no-store' } }
  );
}

export function withCatalogAuth(handler, { defaultStatus = 400, fallbackError = '', noStore = false } = {}) {
  return async function catalogRoute(request, context) {
    let user;
    try {
      user = await requireAuthorizedUser(request);
    } catch (e) {
      return authErrorResponse(e);
    }
    try {
      const result = await handler(request, context, user);
      if (!['GET', 'HEAD'].includes(request.method)) {
        invalidateCatalogCache();
      }
      if (result instanceof Response) return result;
      return Response.json(result, noStore ? { headers: { 'Cache-Control': 'no-store' } } : undefined);
    } catch (e) {
      return Response.json(
        { error: e.message || fallbackError || '操作失败，请重试。', ...(e.errors ? { errors: e.errors } : {}) },
        { status: e.status || defaultStatus, ...(noStore ? { headers: { 'Cache-Control': 'no-store' } } : {}) }
      );
    }
  };
}
