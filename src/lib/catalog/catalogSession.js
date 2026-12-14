export const SESSION_REQUIRED = 'rovon:session-required';
export const SESSION_RESTORED = 'rovon:session-restored';

let workspaceUser;
export function setCatalogWorkspaceUser(userId) {
  workspaceUser = userId;
}

export async function catalogFetch(input, options) {
  const headers = new Headers(options?.headers);
  if (workspaceUser) headers.set('x-catalog-user', workspaceUser);
  const response = await fetch(input, { ...options, headers });
  if (response.status === 401 && typeof window !== 'undefined') {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.assign(`/login?next=${next}`);
  }
  return response;
}

export async function logoutCatalogSession() {
  const response = await fetch('/api/catalog/session', { method: 'DELETE' });
  if (!response.ok) throw new Error('退出失败，请稍后重试。');
}
