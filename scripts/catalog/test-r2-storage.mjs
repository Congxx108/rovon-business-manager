import { register } from 'node:module';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';

register('./alias-loader.mjs', import.meta.url);

process.env.CATALOG_DATA_SOURCE = 'supabase';
process.env.CATALOG_SUPABASE_URL = 'https://sb-test.invalid';
process.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY = 'sb-service-test';
process.env.R2_ACCOUNT_ID = '0123456789abcdef0123456789abcdef';
process.env.R2_ACCESS_KEY_ID = 'r2-test-key';
process.env.R2_SECRET_ACCESS_KEY = 'r2-test-secret';
process.env.R2_BUCKET = 'rovon-media';
process.env.R2_PUBLIC_BASE_URL = 'https://media.rovonglobal.com';

const r2 = await import('../../src/lib/catalog/r2Storage.js');
const repo = await import('../../src/lib/catalog/factoryRepository.js');
const model = await import('../../src/lib/catalog/factoryCatalog.js');
const resolver = await import('../../src/lib/catalog/catalogShareResolver.js');
const assetUrl = await import('../../src/lib/catalog/catalogAssetUrl.js');
const showroomUtils = await import('../../src/app/c/[token]/showroomUtils.js');

const originalFetch = globalThis.fetch;

try {
  // 1. URL helpers & validation
  assert.equal(r2.isR2Configured(), true);
  assert.equal(
    r2.extractR2ObjectKey('https://media.rovonglobal.com/factory/550e8400-e29b-41d4-a716-446655440000.jpg'),
    'factory/550e8400-e29b-41d4-a716-446655440000.jpg'
  );
  assert.equal(
    r2.extractR2ObjectKey('https://media.rovonglobal.com/factory/../secret.jpg'),
    null,
    'path traversal must be rejected'
  );
  assert.equal(
    r2.isManagedR2ImageUrl('https://evil.example.com/factory/550e8400-e29b-41d4-a716-446655440000.jpg'),
    false
  );
  assert.equal(
    r2.deriveR2ImageStem('https://media.rovonglobal.com/factory/550e8400-e29b-41d4-a716-446655440000.jpg'),
    'factory/550e8400-e29b-41d4-a716-446655440000'
  );
  assert.equal(
    r2.deriveR2ImageStem('https://media.rovonglobal.com/products/ROVON-028/main.png'),
    'products/ROVON-028/main'
  );
  assert.equal(
    r2.deriveR2ImageStem('https://sb-test.invalid/storage/v1/object/public/product-images/factory/550e8400-e29b-41d4-a716-446655440000.jpg'),
    null
  );

  // 2. Admin direct CDN & thumbnail URL rewriting
  assert.equal(
    assetUrl.factoryImageSrc('https://media.rovonglobal.com/factory/550e8400-e29b-41d4-a716-446655440000.jpg', 0, 'thumb'),
    'https://media.rovonglobal.com/factory/550e8400-e29b-41d4-a716-446655440000_t.jpg'
  );
  assert.equal(
    assetUrl.factoryImageSrc('https://media.rovonglobal.com/products/ROVON-028/main.png', 0, 'thumb'),
    'https://media.rovonglobal.com/products/ROVON-028/main_t.jpg'
  );
  assert.equal(
    assetUrl.factoryImageSrc('https://media.rovonglobal.com/factory/550e8400-e29b-41d4-a716-446655440000.png'),
    'https://media.rovonglobal.com/factory/550e8400-e29b-41d4-a716-446655440000.png'
  );
  assert.equal(
    assetUrl.factoryImageSrc('https://sb-test.invalid/storage/v1/object/public/catalog-product-images/factory/550e8400-e29b-41d4-a716-446655440000.jpg', 0, 'thumb'),
    'https://sb-test.invalid/storage/v1/object/public/catalog-product-images/factory/550e8400-e29b-41d4-a716-446655440000_t.jpg'
  );

  // 3. Showroom imgSrc direct R2 CDN vs fallback proxy
  const r2Prod = { id: 'p1', imageKeys: ['factory/550e8400-e29b-41d4-a716-446655440000', null] };
  assert.equal(
    showroomUtils.imgSrc('tok1', r2Prod, 0, 'thumb', 'https://media.rovonglobal.com'),
    'https://media.rovonglobal.com/factory/550e8400-e29b-41d4-a716-446655440000_t.jpg'
  );
  assert.equal(
    showroomUtils.imgSrc('tok1', r2Prod, 0, 'full', 'https://media.rovonglobal.com'),
    'https://media.rovonglobal.com/factory/550e8400-e29b-41d4-a716-446655440000_f.jpg'
  );
  assert.equal(
    showroomUtils.imgSrc('tok1', r2Prod, 1, 'thumb', 'https://media.rovonglobal.com'),
    '/api/share/tok1/image?pid=p1&i=1&size=thumb'
  );
  assert.equal(
    showroomUtils.imgSrc('tok1', r2Prod, 0, 'thumb', ''),
    '/api/share/tok1/image?pid=p1&i=0&size=thumb'
  );

  // 4. Mocked R2 upload (canonical + _t + _f), SigV4 headers, cache-control, and delete
  const stored = new Map();
  const requests = [];
  const samplePng = await sharp({ create: { width: 100, height: 100, channels: 3, background: '#e8d6b0' } }).png().toBuffer();

  const productId = randomUUID();
  const r2ImgId = randomUUID();
  const r2Url = `https://media.rovonglobal.com/factory/${r2ImgId}.jpg`;
  const sbLegacyUrl = `https://sb-test.invalid/storage/v1/object/public/product-images/factory/${randomUUID()}.jpg`;
  let dbRows = [];

  globalThis.fetch = async (url, options = {}) => {
    const u = new URL(url);
    const method = options.method || 'GET';
    requests.push({ method, host: u.host, pathname: u.pathname, headers: options.headers || {} });

    if (u.host === '0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com') {
      assert.match(options.headers.Authorization || '', /^AWS4-HMAC-SHA256 Credential=r2-test-key\/\d{8}\/auto\/s3\/aws4_request/);
      assert.ok(options.headers['x-amz-date']);
      assert.ok(options.headers['x-amz-content-sha256']);
      const key = u.pathname.replace(/^\/rovon-media\//, '');
      if (method === 'PUT') {
        assert.equal(options.headers['Cache-Control'], 'public, max-age=31536000, immutable');
        stored.set(key, Buffer.from(options.body));
        return new Response('', { status: 200 });
      }
      if (method === 'HEAD') {
        if (!stored.has(key)) return new Response('', { status: 404 });
        return new Response('', { status: 200, headers: { 'content-length': String(stored.get(key).length) } });
      }
      if (method === 'DELETE') {
        stored.delete(key);
        return new Response(null, { status: 204 });
      }
    }

    if (u.host === 'sb-test.invalid') {
      if (u.pathname === '/rest/v1/factory_products') {
        if (method === 'GET') return Response.json(dbRows);
        const matches = (r) => `eq.${r.id}` === u.searchParams.get('id');
        if (method === 'PATCH') {
          const patch = JSON.parse(options.body);
          dbRows = dbRows.map((r) => (matches(r) ? patch : r));
          return Response.json([patch]);
        }
        if (method === 'DELETE') {
          const found = dbRows.filter(matches);
          dbRows = dbRows.filter((r) => !matches(r));
          return Response.json(found);
        }
      }
      if (u.pathname === '/rest/v1/catalog_settings') {
        const idFilter = u.searchParams.get('id') || '';
        if (idFilter.includes('factory%3Aglobal') || idFilter.includes('factory:global')) {
          return Response.json([{ settings: { exchangeRate: 7.0, whatsapp: '+8613800138000', moq: '100' }, updated_at: '2026-12-15T00:00:00Z' }]);
        }
        return Response.json([]);
      }
      if (u.pathname === '/rest/v1/products') return Response.json([]);
      if (u.pathname === '/storage/v1/object/product-images' && method === 'DELETE') {
        return Response.json([]);
      }
    }

    throw new Error(`Unexpected mock request: ${method} ${url}`);
  };

  const uploadedUrl = await repo.uploadFactoryImage(new File([samplePng], 'bag.png', { type: 'image/png' }));
  assert.match(uploadedUrl, /^https:\/\/media\.rovonglobal\.com\/factory\/[0-9a-f-]{36}\.jpg$/);
  const uploadedKey = r2.extractR2ObjectKey(uploadedUrl);
  const stem = uploadedKey.slice(0, -4);
  assert.equal(stored.has(uploadedKey), true, 'canonical image uploaded to R2');
  assert.equal(stored.has(`${stem}_t.jpg`), true, 'thumb variant uploaded to R2');
  assert.equal(stored.has(`${stem}_f.jpg`), true, 'full variant uploaded to R2');
  assert.equal((await r2.headR2Object(uploadedKey)).exists, true);

  // 5. Public share payload includes mediaBaseUrl + imageKeys for R2 product, and null key for legacy Supabase image
  const prod = {
    ...model.emptyProduct('travel', 'pu'),
    id: productId,
    sku: 'TR-9001',
    title: 'SECRET INTERNAL TITLE',
    mainImage: uploadedUrl,
    images: [uploadedUrl, sbLegacyUrl],
    imageHistory: [uploadedUrl, sbLegacyUrl],
    colors: ['black'],
    variants: [{ name: '', suffix: 0, l: 40, h: 28, w: 16, priceCny: 42, image: '' }],
    listed: true,
    createdAt: '2026-12-15T00:00:00Z',
    updatedAt: '2026-12-15T00:00:00Z',
  };
  dbRows = [{
    id: prod.id,
    business_line: 'factory',
    sku: prod.sku,
    category: prod.category,
    material: prod.material,
    listed: true,
    data: prod,
    created_at: prod.createdAt,
    updated_at: prod.updatedAt,
  }];

  const payload = await resolver.buildPublicSharePayload({
    token: 'tok-r2-test',
    shortCode: 'R2TEST',
    title: 'R2 Test Catalog',
    source: 'filters',
    filters: { category: 'travel' },
    currencies: { primary: 'USD', secondary: 'CNY' },
    showSecondaryCurrency: true,
    watermarkEnabled: true,
    allowPdfDownload: false,
  });
  assert.equal(payload.mediaBaseUrl, 'https://media.rovonglobal.com');
  assert.equal(payload.products.length, 1);
  assert.deepEqual(payload.products[0].imageKeys, [stem, null]);
  assert.equal(JSON.stringify(payload).includes('SECRET INTERNAL TITLE'), false);

  // 6. Deleting product purges R2 canonical + _t + _f AND legacy Supabase image
  const delRes = await repo.deleteFactoryProducts([{ id: prod.id, updatedAt: prod.updatedAt }]);
  assert.deepEqual(delRes.failed, []);
  assert.deepEqual(delRes.deleted, [prod.id]);
  assert.equal(stored.has(uploadedKey), false, 'canonical purged from R2');
  assert.equal(stored.has(`${stem}_t.jpg`), false, 'thumb purged from R2');
  assert.equal(stored.has(`${stem}_f.jpg`), false, 'full purged from R2');
  void r2Url;

  console.log('PASS R2 SigV4 upload/head/delete, dual-read validation, direct showroom CDN stems, admin _t.jpg rewrite, and R2 purge');
} finally {
  globalThis.fetch = originalFetch;
}
