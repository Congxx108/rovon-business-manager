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

export async function authorizeCatalogUser(user) {
  if (!user) throw failure(401, '登录已失效，请重新登录。');
  if (!catalogEnabled()) throw failure(404, '产品手册尚未启用。');
  if (getDataSource() === 'local') {
    return { id: user.id, email: user.email ?? '', role: 'owner', active: true };
  }

  const email = user.email?.trim().toLowerCase();
  if (!email || !user.email_confirmed_at) throw failure(403, '请使用已验证邮箱的账号。');

  const unified = getDataSource() === 'unified';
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
  return { id: user.id, email, role: profiles[0].role || 'assistant', active: true };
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
