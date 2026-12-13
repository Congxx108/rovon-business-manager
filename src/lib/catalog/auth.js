import { getCurrentUser } from '@/lib/auth';
import { getDataSource, catalogEnabled } from './dataSource.js';
import { readTable } from './supabaseRest.js';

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

const STAFF_CACHE_TTL_MS = 60_000;
const staffCache = new Map();

export async function authorizeCatalogUser(user) {
  if (!user) throw failure(401, '登录已失效，请重新登录。');
  if (!catalogEnabled()) throw failure(404, '产品手册尚未启用。');
  if (getDataSource() === 'local') {
    return { id: user.id, email: user.email ?? '', role: 'owner', active: true };
  }

  const email = user.email?.trim().toLowerCase();
  if (!email || !user.email_confirmed_at) throw failure(403, '请使用已验证邮箱的账号。');

  const unified = getDataSource() === 'unified';
  const cacheKey = `${unified ? 'u' : 's'}:${user.id}:${email}`;
  const now = Date.now();
  const cached = staffCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const identity = unified ? { user_id: 'eq.' + user.id } : { email: 'eq.' + email };
  let profiles;
  try {
    const query = new URLSearchParams({ select: 'role,active', ...identity, limit: '2' });
    profiles = await readTable(unified ? 'catalog_staff' : 'profiles', query);
  } catch {
    throw failure(503, '产品手册授权暂时不可用，请稍后重试。');
  }
  if (profiles.length !== 1 || profiles[0].active !== true) {
    throw failure(403, '当前账号未获产品手册授权。');
  }
  const authorized = { id: user.id, email, role: profiles[0].role || 'assistant', active: true };
  staffCache.set(cacheKey, { value: authorized, expiresAt: now + STAFF_CACHE_TTL_MS });
  return authorized;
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
