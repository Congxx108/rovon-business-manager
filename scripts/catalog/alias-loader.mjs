import { pathToFileURL } from 'node:url';
import path from 'node:path';
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'next/server') return nextResolve('next/server.js', context);
  if (specifier === 'next/cache') return nextResolve('next/cache.js', context);
  if (specifier === '@/lib/auth') return nextResolve('./auth-fixture.mjs', { ...context, parentURL: import.meta.url });
  if (specifier.startsWith('@/')) return { url: pathToFileURL(path.join(process.cwd(), 'src', specifier.slice(2) + '.js')).href, shortCircuit: true };
  return nextResolve(specifier, context);
}
