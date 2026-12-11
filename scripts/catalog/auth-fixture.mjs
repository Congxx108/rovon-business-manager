let user = { id: "catalog-test-owner", email: "catalog@example.test", email_confirmed_at: "2026-01-01" };
export function setFixtureUser(next) { user = next; }
export async function getCurrentUser() { return user; }

export function catalogRequest(url, options) {
  const headers = new Headers(options?.headers);
  if (!headers.has("origin")) headers.set("origin", new URL(url).origin);
  return new Request(url, { ...options, headers });
}
