import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { register } from 'node:module';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { testBagImages } from './factory-fixtures.mjs';

register('./alias-loader.mjs', import.meta.url);
process.env.CATALOG_DATA_SOURCE = 'local';
const root = await mkdtemp(path.join(tmpdir(), 'rovon-share-preview-'));
process.env.CATALOG_LOCAL_ROOT = root;

const { emptyProduct } = await import('../../src/lib/catalog/factoryCatalog.js');
const { readFactorySettings } = await import('../../src/lib/catalog/factoryRepository.js');
const { createCatalogShare, getCatalogShareByToken, updateCatalogShare } = await import('../../src/lib/catalog/catalogShareRepository.js');
const product = {
  ...emptyProduct('travel', 'pu'), id: 'test-travel', sku: 'TR-1999',
  mainImage: '/uploads/bag.png', images: ['/uploads/bag.png'],
  variants: [{ l: 40, h: 25, w: 18, priceCny: 35 }], listed: true,
};
await mkdir(path.join(root, 'public/uploads'), { recursive: true });
await Promise.all([
  writeFile(path.join(root, 'public/uploads/bag.png'), (await testBagImages())[0]),
  writeFile(path.join(root, 'factory-products.json'), JSON.stringify([product])),
  writeFile(path.join(root, 'factory-settings.json'), JSON.stringify({ exchangeRate: 7 })),
]);
const settings = await readFactorySettings();
const limited = await createCatalogShare({
  customerLabel: 'Test Buyer Private Label', title: 'Test Buyer Private Catalog', maxViews: 2,
}, settings);
const locked = await createCatalogShare({
  customerLabel: 'Test Buyer Password Label', title: 'Test Buyer Password Catalog',
  password: 'preview-test-password', maxViews: 3,
}, settings);
const paused = await createCatalogShare({ customerLabel: 'Test Paused Catalog' }, settings);
await updateCatalogShare(paused.id, { action: 'revoke' });
const expired = await createCatalogShare({ customerLabel: 'Test Expired Catalog', expiresAt: '2025-01-01' }, settings);

const brandOrigin = 'https://catalog.rovonglobal.com';
const cardTitle = 'ROVON Bag Factory | Wholesale Catalog';
const imagePath = '/showroom/rovon-wholesale-catalog-v1.jpg';
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '0'], {
  env: {
    ...process.env, CATALOG_PUBLIC_ORIGIN: brandOrigin, VERCEL: '',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'isolated-test',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let output = '';
try {
  const origin = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Built server did not start. Run npm run build first.\n' + output)), 20000);
    server.once('error', error => { clearTimeout(timeout); reject(error); });
    server.once('exit', code => { clearTimeout(timeout); reject(new Error(`Built server stopped (${code}).\n${output}`)); });
    server.stderr.on('data', data => { output += data; });
    server.stdout.on('data', data => {
      output += data;
      const address = output.match(/Local:\s+(http:\/\/127\.0\.0\.1:\d+)/)?.[1];
      if (address && /Ready in/.test(output)) {
        clearTimeout(timeout);
        resolve(address);
      }
    });
  });

  const request = (route, options) => fetch(new URL(route, origin), { ...options, signal: AbortSignal.timeout(12000) });
  const sharePage = (share, options) => request(`/c/${share.token}`, options);
  const eventsFile = path.join(root, 'catalog-share-views.json');
  const viewCount = async share => (await getCatalogShareByToken(share.token)).viewCount;
  const assertPreview = async (response, token) => {
    assert.equal(response.status, 200);
    const html = await response.text();
    const head = html.match(/<head>([\s\S]*?)<\/head>/)?.[1] || '';
    assert.match(html, /<html lang="en"/);
    assert.ok(head.includes(`property="og:title" content="${cardTitle}"`));
    assert.match(head, /property="og:description" content="Browse wholesale bags direct from our Baigou factory/);
    assert.ok(head.includes(`property="og:image" content="${brandOrigin}${imagePath}"`));
    assert.ok(head.includes(`property="og:url" content="${brandOrigin}/c/${token}"`));
    assert.match(head, /name="robots" content="noindex, nofollow"/);
    assert.doesNotMatch(html, /Test Buyer|TR-1999|Enter Private Showroom/);
  };

  for (const agent of ['WhatsApp/2.25.1', 'facebookexternalhit/1.1', 'Facebot', 'meta-externalagent/1.1', 'meta-externalfetcher/1.1']) {
    await assertPreview(await sharePage(limited, { headers: { 'User-Agent': agent } }), limited.token);
    await assertPreview(await sharePage(locked, { headers: { 'User-Agent': agent } }), locked.token);
  }
  const head = await sharePage(limited, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-language'), 'en');
  assert.equal(await head.text(), '');
  assert.equal(await viewCount(limited), 0);
  assert.equal(await viewCount(locked), 0);
  await assert.rejects(readFile(eventsFile), { code: 'ENOENT' });

  const image = await request(imagePath);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/jpeg');
  const bytes = Buffer.from(await image.arrayBuffer());
  const { width, height } = await sharp(bytes).metadata();
  assert.deepEqual([width, height], [1200, 630]);

  const buyer = await sharePage(limited);
  const html = await buyer.text();
  assert.match(html, /<html lang="en"/);
  assert.match(html, /Test Buyer Private Catalog/);
  assert.match(html, /TR-1999/);
  assert.equal(await viewCount(limited), 1);
  assert.equal((await request(`/api/share/${limited.token}/image?pid=${product.id}`)).status, 200);
  assert.equal((await sharePage(limited)).status, 200);
  assert.equal(await viewCount(limited), 2);
  assert.match(await (await sharePage(limited)).text(), /This catalog link has reached its view limit/);
  assert.equal(await viewCount(limited), 2);

  assert.match(await (await sharePage(locked)).text(), /lang="zh-CN">访问密码/);
  assert.equal(await viewCount(locked), 0);
  const unlock = await request(`/api/share/${locked.token}/unlock`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'preview-test-password' }),
  });
  assert.equal(unlock.status, 200);
  const cookie = unlock.headers.get('set-cookie').split(';')[0];
  await assertPreview(await sharePage(locked, { headers: { 'User-Agent': 'WhatsApp/2.25.1', Cookie: cookie } }), locked.token);
  assert.equal(await viewCount(locked), 0);
  assert.match(await (await sharePage(locked, { headers: { Cookie: cookie } })).text(), /TR-1999/);
  assert.equal(await viewCount(locked), 1);

  assert.match(await (await sharePage(paused)).text(), /This catalog link has been revoked/);
  assert.match(await (await sharePage(expired)).text(), /This catalog link has expired/);
  for (const share of [paused, expired]) {
    await assertPreview(await sharePage(share, { headers: { 'User-Agent': 'WhatsApp/2.25.1' } }), share.token);
    assert.equal(await viewCount(share), 0);
  }
  const login = await request('/login', { headers: { 'x-rovon-page-language': 'en' } });
  assert.match(await login.text(), /<html lang="zh-CN"/);
  const app = await request('/catalog?module=catalog', { redirect: 'manual' });
  assert.equal(app.status, 307);
  assert.match(app.headers.get('location'), /\/login\?next=/);
  console.log('PASS OG image and HTML, English share / Chinese back office, preview and HEAD without visits, real visits, limits, password, pause and expiry');
} finally {
  server.kill();
}
