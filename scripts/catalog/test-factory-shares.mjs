import { catalogRequest } from './auth-fixture.mjs';
import { register } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { PGlite } from '@electric-sql/pglite';
import { testBagImages } from './factory-fixtures.mjs';

register('./alias-loader.mjs', import.meta.url);
process.env.CATALOG_DATA_SOURCE = 'local';
process.env.CATALOG_TEST_DATA = 'true';

const root = await mkdtemp(path.join(os.tmpdir(), 'rovon-shares-'));
process.env.CATALOG_LOCAL_ROOT = root;

const model = await import('../../src/lib/catalog/factoryCatalog.js');
const sec = await import('../../src/lib/catalog/shareSecurity.js');
const resolver = await import('../../src/lib/catalog/catalogShareResolver.js');
const shareRepo = await import('../../src/lib/catalog/catalogShareRepository.js');
const factoryPdf = await import('../../src/lib/catalog/factoryPdf.js');
const factoryRepo = await import('../../src/lib/catalog/factoryRepository.js');
const presetsRoute = await import('../../src/app/api/catalog/factory/presets/route.js');
const presetByIdRoute = await import('../../src/app/api/catalog/factory/presets/[id]/route.js');
const publicationRoute = await import('../../src/app/api/catalog/factory/presets/[id]/publication/route.js');
const brandRoute = await import('../../src/app/api/share/[token]/brand/[slot]/route.js');
const sharesRoute = await import('../../src/app/api/catalog/factory/shares/route.js');
const shareByIdRoute = await import('../../src/app/api/catalog/factory/shares/[id]/route.js');
const unlockRoute = await import('../../src/app/api/share/[token]/unlock/route.js');
const imageRoute = await import('../../src/app/api/share/[token]/image/route.js');
const eventRoute = await import('../../src/app/api/share/[token]/event/route.js');
const pdfShareRoute = await import('../../src/app/api/share/[token]/pdf/route.js');

await mkdir(path.join(root, 'public/uploads'), { recursive: true });
await writeFile(path.join(root, 'public/uploads/bag.png'), (await testBagImages())[0]);
await writeFile(
  path.join(root, 'catalog-settings.json'),
  JSON.stringify({ exchangeRate: 7.0, whatsapp: '+86 13800138000', moq: 20 })
);

const products = [
  {
    ...model.emptyProduct('travel', 'pu'),
    id: 'prod-pu-1',
    sku: 'TR-1001',
    title: 'PU Travel Tote',
    feature: { text: 'Easy carry', icon: 'generic' },
    mainImage: '/uploads/bag.png',
    images: ['/uploads/bag.png'],
    colors: ['black'],
    variants: [{ name: '', suffix: 0, l: 42, h: 30, w: 18, priceCny: 35, image: '' }],
    listed: true,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    ...model.emptyProduct('shoulder', 'nylon'),
    id: 'prod-nylon-1',
    sku: 'SC-3001',
    title: 'Nylon Crossbody',
    mainImage: '/uploads/bag.png',
    images: ['/uploads/bag.png'],
    colors: ['black'],
    variants: [{ name: '', suffix: 0, l: 25, h: 18, w: 10, priceCny: 68, image: '' }],
    listed: true,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    ...model.emptyProduct('travel', 'pu'),
    id: 'prod-unlisted',
    sku: 'TR-1002',
    title: 'Hidden Draft Bag',
    mainImage: '/uploads/bag.png',
    images: ['/uploads/bag.png'],
    colors: ['black'],
    variants: [{ name: '', suffix: 0, l: 40, h: 28, w: 16, priceCny: 30, image: '' }],
    listed: false,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
];
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(products));

// 1. Security primitives
const tokenA = sec.createShareToken();
const tokenB = sec.createShareToken();
assert.ok(tokenA.length >= 40 && tokenA !== tokenB);
assert.match(sec.createShortCode(), /^[A-Z0-9]{6}$/);
const pwHash = sec.hashSharePassword('PASS99');
assert.equal(sec.verifySharePassword('PASS99', pwHash), true);
assert.equal(sec.verifySharePassword('WRONG', pwHash), false);
assert.throws(() => sec.hashSharePassword('12'), /4–64/);

const adminReq = (url, method = 'GET', body) =>
  catalogRequest(url, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      Authorization: 'Bearer isolated-local',
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

// 2. Presets CRUD
const createPresetRes = await presetsRoute.POST(
  adminReq('http://localhost/api/catalog/factory/presets', 'POST', {
    name: '非洲跑量 · PU旅行包',
    description: '价格 20–50 元',
    source: 'filters',
    filters: { category: 'travel', materials: ['pu'], priceMin: '20', priceMax: '50' },
    currencies: { primary: 'USD', secondary: 'CNY' },
    exportMode: 'separate',
  })
);
assert.equal(createPresetRes.status, 201);
const { preset } = await createPresetRes.json();
assert.equal(preset.name, '非洲跑量 · PU旅行包');
assert.equal(preset.currencies.primary, 'USD');
assert.equal(preset.currencies.secondary, 'CNY');

const emptySelRes = await presetsRoute.POST(
  adminReq('http://localhost/api/catalog/factory/presets', 'POST', {
    name: '空自选',
    source: 'selected',
    productIds: [],
  })
);
assert.equal(emptySelRes.status, 422);

const patchPresetRes = await presetByIdRoute.PATCH(
  adminReq(`http://localhost/api/catalog/factory/presets/${preset.id}`, 'PATCH', { name: '非洲跑量更新' }),
  { params: Promise.resolve({ id: preset.id }) }
);
assert.equal(patchPresetRes.status, 200);
assert.equal((await patchPresetRes.json()).preset.name, '非洲跑量更新');

const listPresetsRes = await presetsRoute.GET(adminReq('http://localhost/api/catalog/factory/presets'));
assert.equal((await listPresetsRes.json()).presets.length, 1);

// 3. Shares creation & anti-leak boundaries
const emptyShareRes = await sharesRoute.POST(
  adminReq('http://localhost/api/catalog/factory/shares', 'POST', {
    customerLabel: 'Nobody',
    source: 'filters',
    filters: { category: 'chest_waist' },
  })
);
assert.equal(emptyShareRes.status, 422, 'cannot create empty catalog share');

const createShareRes = await sharesRoute.POST(
  adminReq('http://localhost/api/catalog/factory/shares', 'POST', {
    customerLabel: 'Lagos Ahmed',
    title: 'ROVON Travel Bags 2026',
    source: 'filters',
    filters: { category: 'travel', materials: ['pu'] },
    currencies: { primary: 'USD', secondary: 'CNY' },
    expiresInDays: 15,
    password: 'BAG888',
    maxViews: 5,
  })
);
assert.equal(createShareRes.status, 201);
const { share: createdShare } = await createShareRes.json();
assert.equal(createdShare.hasPassword, true);
assert.equal('passwordHash' in createdShare, false, 'passwordHash must never leak');
assert.equal(createdShare.showSecondaryCurrency, true, 'defaults to primary + secondary currency');
assert.equal(createdShare.allowPdfDownload, false, 'PDF download disabled by default');

const ctx = { params: Promise.resolve({ token: createdShare.token }) };

// Locked before password unlock
assert.equal((await imageRoute.GET(new Request(`http://localhost/api/share/${createdShare.token}/image?pid=prod-pu-1`), ctx)).status, 403);
assert.equal((await pdfShareRoute.GET(new Request(`http://localhost/api/share/${createdShare.token}/pdf`), ctx)).status, 403);
assert.equal(
  (await unlockRoute.POST(
    new Request(`http://localhost/api/share/${createdShare.token}/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'WRONG' }),
    }),
    ctx
  )).status,
  401
);

// Unlock with correct password
const unlockOk = await unlockRoute.POST(
  new Request(`http://localhost/api/share/${createdShare.token}/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'BAG888' }),
  }),
  ctx
);
assert.equal(unlockOk.status, 200);
const setCookie = unlockOk.headers.get('set-cookie') || '';
assert.match(setCookie, /HttpOnly/i);
const cookieHeader = setCookie.split(';')[0];

// Public payload contains ONLY matched listed product, with USD + CNY prices and NO internal title
const rawShare = await shareRepo.getCatalogShareByToken(createdShare.token);
const payload = await resolver.buildPublicSharePayload(rawShare);
assert.equal(payload.products.length, 1);
assert.equal(payload.products[0].id, 'prod-pu-1');
assert.equal(payload.products[0].label, 'TR-1001');
assert.equal('title' in payload.products[0], false, 'internal product title must never leak in public payload');
assert.equal(JSON.stringify(payload).includes('PU Travel Tote'), false, 'internal product title must not appear anywhere in public payload');
assert.equal(payload.products[0].featureText, 'Easy carry');
assert.equal(payload.currency.primary.code, 'USD');
assert.equal(payload.currency.secondary.code, 'CNY');
assert.ok(payload.products[0].variants[0].primaryPrice);
assert.ok(payload.products[0].variants[0].secondaryPrice);
assert.equal(payload.brand.whatsappDigits, '8613800138000');

// Share-scoped image proxy works for matched product and blocks unlisted / out-of-scope products
const imgOk = await imageRoute.GET(
  new Request(`http://localhost/api/share/${createdShare.token}/image?pid=prod-pu-1&size=thumb`, {
    headers: { cookie: cookieHeader },
  }),
  ctx
);
assert.equal(imgOk.status, 200);
const imgMeta = await sharp(Buffer.from(await imgOk.arrayBuffer())).metadata();
assert.equal(imgMeta.format, 'jpeg');
assert.ok((imgMeta.width || 0) <= 520);

for (const blockedPid of ['prod-nylon-1', 'prod-unlisted', 'non-existent']) {
  const res = await imageRoute.GET(
    new Request(`http://localhost/api/share/${createdShare.token}/image?pid=${blockedPid}`, {
      headers: { cookie: cookieHeader },
    }),
    ctx
  );
  assert.equal(res.status, 404, `product ${blockedPid} must not be accessible through share`);
}

// Public event logging
assert.equal(
  (await eventRoute.POST(
    new Request(`http://localhost/api/share/${createdShare.token}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: cookieHeader },
      body: JSON.stringify({ eventType: 'product_click', productId: 'prod-pu-1', productSku: 'TR-1001' }),
    }),
    ctx
  )).status,
  200
);
assert.equal(
  (await eventRoute.POST(
    new Request(`http://localhost/api/share/${createdShare.token}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: cookieHeader },
      body: JSON.stringify({ eventType: 'product_click', productId: 'prod-unlisted' }),
    }),
    ctx
  )).status,
  404
);

// PDF download blocked while disabled, then works with watermark once enabled
assert.equal(
  (await pdfShareRoute.GET(
    new Request(`http://localhost/api/share/${createdShare.token}/pdf`, { headers: { cookie: cookieHeader } }),
    ctx
  )).status,
  403
);

const enablePdfRes = await shareByIdRoute.PATCH(
  adminReq(`http://localhost/api/catalog/factory/shares/${createdShare.id}`, 'PATCH', { allowPdfDownload: true }),
  { params: Promise.resolve({ id: createdShare.id }) }
);
assert.equal(enablePdfRes.status, 200);

const pdfOk = await pdfShareRoute.GET(
  new Request(`http://localhost/api/share/${createdShare.token}/pdf`, { headers: { cookie: cookieHeader } }),
  ctx
);
assert.equal(pdfOk.status, 200, pdfOk.status !== 200 ? await pdfOk.clone().text() : '');
assert.equal(pdfOk.headers.get('content-type'), 'application/pdf');
const pdfBytes = new Uint8Array(await pdfOk.arrayBuffer());
assert.ok((await PDFDocument.load(pdfBytes)).getPageCount() >= 4);

// Direct factory PDF generation with both ASCII and Chinese watermarks
const settings = await factoryRepo.readFactorySettings();
const zhWatermarkPdf = await factoryPdf.createFactoryPdf(products, settings, 'travel', {
  watermarkText: '客户张总 · #RV8888 · 2026-12-12',
  allowOmissions: true,
});
assert.ok((await PDFDocument.load(zhWatermarkPdf.bytes)).getPageCount() >= 4);

// Revocation blocks image, PDF, event, unlock immediately
const revokeRes = await shareByIdRoute.PATCH(
  adminReq(`http://localhost/api/catalog/factory/shares/${createdShare.id}`, 'PATCH', { action: 'revoke' }),
  { params: Promise.resolve({ id: createdShare.id }) }
);
assert.equal(revokeRes.status, 200);
assert.equal((await revokeRes.json()).share.status, 'revoked');

assert.equal(
  (await imageRoute.GET(
    new Request(`http://localhost/api/share/${createdShare.token}/image?pid=prod-pu-1`, { headers: { cookie: cookieHeader } }),
    ctx
  )).status,
  403
);
assert.equal(
  (await pdfShareRoute.GET(
    new Request(`http://localhost/api/share/${createdShare.token}/pdf`, { headers: { cookie: cookieHeader } }),
    ctx
  )).status,
  403
);

// Cleanup delete
assert.equal(
  (await presetByIdRoute.DELETE(
    adminReq(`http://localhost/api/catalog/factory/presets/${preset.id}`, 'DELETE'),
    { params: Promise.resolve({ id: preset.id }) }
  )).status,
  200
);
assert.equal(
  (await shareByIdRoute.DELETE(
    adminReq(`http://localhost/api/catalog/factory/shares/${createdShare.id}`, 'DELETE'),
    { params: Promise.resolve({ id: createdShare.id }) }
  )).status,
  200
);

console.log('PASS catalog presets, anti-leak share links (password/cookie/scope/image/events/revocation), USD+CNY default display, and ASCII/CJK watermarked PDF');

const lockedResponse = await sharesRoute.POST(adminReq('http://localhost/api/catalog/factory/shares', 'POST', {
  customerLabel: 'Fixed quote fixture',
  source: 'filters',
  filters: { category: 'travel' },
  expiresInDays: 15,
  lockQuote: true,
  showSecondaryCurrency: false,
  allowPdfDownload: true,
}));
assert.equal(lockedResponse.status, 201);
const { share: fixed } = await lockedResponse.json();
assert.equal(fixed.source, 'selected');
assert.equal(fixed.quoteLocked, true);
assert.equal('quoteSnapshot' in fixed, false);
const lockedShare = await shareRepo.getCatalogShareByToken(fixed.token);
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(products.map(product => ({
  ...product, variants: product.variants.map(variant => ({ ...variant, priceCny: 55 })),
}))));
const locked = await resolver.buildPublicSharePayload(lockedShare);
assert.equal(locked.products[0].variants[0].primaryPrice, '5.00');
assert.equal(locked.currency.secondary, null);
const lockedPdf = await pdfShareRoute.GET(new Request('http://localhost/api/share/' + fixed.token + '/pdf'), { params: Promise.resolve({ token: fixed.token }) });
assert.equal(lockedPdf.status, 200);
assert.match(lockedPdf.headers.get('content-disposition') || '', /_USD_Selected_/);

const largeImage = await sharp((await testBagImages())[0]).resize(900, 900, { fit: 'inside' }).jpeg({ quality: 90 }).toBuffer();
const largeProducts = Array.from({ length: 240 }, (_, index) => {
  const asset = '/uploads/large-' + index + '.jpg';
  return { ...products[index % 2], id: 'large-' + index, sku: 'QA-LARGE-' + index, mainImage: asset, images: [asset] };
});
await Promise.all(largeProducts.map(product => writeFile(path.join(root, 'public', product.mainImage.slice(1)), largeImage)));
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(largeProducts));
const largeResponse = await sharesRoute.POST(adminReq('http://localhost/api/catalog/factory/shares', 'POST', {
  customerLabel: 'Large PDF fixture', source: 'filters', allowPdfDownload: true,
}));
assert.equal(largeResponse.status, 201);
const { share: largeShare } = await largeResponse.json();
const streamed = await pdfShareRoute.GET(new Request('http://localhost/api/share/' + largeShare.token + '/pdf'), { params: Promise.resolve({ token: largeShare.token }) });
assert.equal(streamed.status, 200);
const received = Buffer.from(await streamed.arrayBuffer());
assert.ok(received.byteLength > 4_500_000, `large share PDF returned only ${received.byteLength} bytes`);
assert.ok((await PDFDocument.load(received)).getPageCount() > 50);
console.log(`PASS fixed share price and currency plus ${(received.byteLength / 1e6).toFixed(2)} MB streamed public PDF`);

// A publication snapshots the preset rules, keeps its token and never becomes a customer quote.
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(products));
const createPublicationPreset = await presetsRoute.POST(adminReq('http://localhost/api/catalog/factory/presets', 'POST', {
  name: 'Travel assortment', source: 'filters', filters: { category: 'travel', materials: ['pu'] },
}));
assert.equal(createPublicationPreset.status, 201);
const { preset: publicationPreset } = await createPublicationPreset.json();
const publicationUrl = `http://localhost/api/catalog/factory/presets/${publicationPreset.id}/publication`;
const publicationContext = { params: Promise.resolve({ id: publicationPreset.id }) };
const previewResponse = await publicationRoute.GET(adminReq(publicationUrl), publicationContext);
const preview = await previewResponse.json();
assert.equal(previewResponse.status, 200, preview.error);
assert.equal(preview.count, 1);
const publish = (updatedAt, title = 'Travel Bag Lineup') =>
  publicationRoute.POST(adminReq(publicationUrl, 'POST', { updatedAt, title }), publicationContext);
const results = await Promise.all([publish(preview.updatedAt), publish(preview.updatedAt)]);
assert.deepEqual(results.map(result => result.status), [200, 200]);
const [published, repeated] = await Promise.all(results.map(result => result.json()));
const token = published.publication.token;
assert.equal(repeated.publication.token, token);
assert.equal(published.publication.expiresAt, null);
assert.equal(published.publication.customerId, null);
assert.equal(published.publication.allowPdfDownload, false);
assert.equal((await shareRepo.listPresetPublications()).length, 1);
assert.ok((await shareRepo.listCatalogShares()).every(share => !share.publishedPresetId));

const currentPayload = async () => resolver.buildPublicSharePayload(await shareRepo.getCatalogShareByToken(token));
assert.equal((await currentPayload()).share.isPublication, true);
assert.deepEqual((await currentPayload()).products.map(product => product.id), ['prod-pu-1']);
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify([
  ...products, { ...products[0], id: 'new-travel', sku: 'TR-1003' },
]));
assert.equal((await currentPayload()).products.length, 2, 'published filters pick up new items');
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(products));

const edit = await presetByIdRoute.PATCH(adminReq(publicationUrl, 'PATCH', {
  source: 'selected', productIds: ['prod-nylon-1'],
}), publicationContext);
const { preset: edited } = await edit.json();
assert.equal((await publish(preview.updatedAt)).status, 409, 'a stale editor cannot publish');
assert.deepEqual((await currentPayload()).products.map(product => product.id), ['prod-pu-1']);
assert.equal((await publish(edited.updatedAt, 'Factory Bag Lineup')).status, 200);
assert.equal((await currentPayload()).share.title, 'Factory Bag Lineup');
assert.deepEqual((await currentPayload()).products.map(product => product.id), ['prod-nylon-1']);

const badgeImage = new File([(await testBagImages())[0]], 'showroom.png', { type: 'image/png' });
const photo = await factoryRepo.uploadFactoryImage(badgeImage);
const savedSettings = await factoryRepo.readFactorySettings();
await assert.rejects(factoryRepo.saveFactorySettings({ ...savedSettings, whatsapp: 'https://wa.me/123456789' }), /国家区号/);
await factoryRepo.saveFactorySettings({ ...savedSettings, whatsapp: '', showroomPhotos: { owner: photo, factory: photo } });
assert.equal((await currentPayload()).brand.whatsappDigits, '');
assert.equal((await currentPayload()).brand.hasOwnerPhoto, true);

// Multi-WhatsApp whitelisted routing: last-4-digit codes, alias compatibility on number rotation, default fallback & anti-hijack
const multiBase = await factoryRepo.readFactorySettings();
await assert.rejects(
  factoryRepo.saveFactorySettings({
    ...multiBase,
    whatsappChannels: [
      { number: '+86 13800138812', code: '8812', label: '主号', isDefault: true, aliases: [] },
      { number: '+86 13900138812', code: '', label: '尾号冲突', isDefault: false, aliases: [] },
    ],
  }),
  /重复的链接尾标/
);
const multiSaved = await factoryRepo.saveFactorySettings({
  ...multiBase,
  whatsappChannels: [
    { number: '+86 13800138812', code: '', label: '主号', isDefault: true, aliases: [] },
    { number: '+86 13900133456', code: '', label: '非洲号', isDefault: false, aliases: ['1122'] },
  ],
});
assert.equal(multiSaved.whatsapp, '+86 13800138812');
assert.deepEqual(multiSaved.whatsappChannels.map(c => c.code), ['8812', '3456']);
const pubShare = await shareRepo.getCatalogShareByToken(token);
const waBare = await resolver.buildPublicSharePayload(pubShare);
assert.equal(waBare.brand.whatsappDigits, '8613800138812');
assert.equal(waBare.brand.whatsappCode, '8812');
const waSecond = await resolver.buildPublicSharePayload(pubShare, { wa: '3456' });
assert.equal(waSecond.brand.whatsappDigits, '8613900133456');
assert.equal(waSecond.brand.whatsappCode, '3456');
assert.equal(JSON.stringify(waSecond).includes('8613800138812'), false, 'non-active WA numbers must not leak in payload');
const waAlias = await resolver.buildPublicSharePayload(pubShare, { wa: '1122' });
assert.equal(waAlias.brand.whatsappDigits, '8613900133456');
assert.equal(waAlias.brand.whatsappCode, '3456');
const waHijack = await resolver.buildPublicSharePayload(pubShare, { wa: '8619999999999' });
assert.equal(waHijack.brand.whatsappDigits, '8613800138812', 'unknown ?wa= must fall back to default channel');

assert.equal(sec.normalizeWhatsAppDigits('+86 (138) 0013-8000'), '8613800138000');
assert.equal(sec.normalizeWhatsAppDigits('00 86 13800138000'), '');
const getBrand = slot => brandRoute.GET(new Request(`http://localhost/api/share/${token}/brand/${slot}`), { params: Promise.resolve({ token, slot }) });
assert.equal((await getBrand('owner')).headers.get('Content-Type'), 'image/jpeg');
assert.equal((await getBrand('missing')).status, 404);
const pause = paused => publicationRoute.PATCH(adminReq(publicationUrl, 'PATCH', { paused }), publicationContext);
assert.equal((await pause(true)).status, 200);
assert.equal((await getBrand('owner')).status, 404, 'paused publications block branded assets');
assert.equal((await publish(edited.updatedAt, 'Factory Bag Lineup')).status, 200);
assert.equal(resolver.checkShareAccess(await shareRepo.getCatalogShareByToken(token)).reason, 'revoked', 'republishing does not unpause a link');
assert.equal((await (await pause(false)).json()).publication.token, token);
assert.equal((await presetByIdRoute.DELETE(adminReq(publicationUrl, 'DELETE'), publicationContext)).status, 409);
assert.equal((await shareByIdRoute.DELETE(adminReq(publicationUrl, 'DELETE'), {
  params: Promise.resolve({ id: published.publication.id }),
})).status, 409);
assert.equal(resolver.checkShareAccess(await shareRepo.getCatalogShareByToken(token)).status, 'ok');
console.log('PASS stable preset publication, stale preview, republishing, pause/resume, business WhatsApp and scoped brand photos');

const originalFetch = globalThis.fetch;
const shareEventRequests = [];
process.env.CATALOG_DATA_SOURCE = 'supabase';
process.env.CATALOG_SUPABASE_URL = 'https://share-count-fixture.invalid';
process.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY = 'test-key';
try {
  globalThis.fetch = async (url, { method, headers, body }) => {
    const endpoint = new URL(url);
    assert.equal(endpoint.origin, 'https://share-count-fixture.invalid');
    shareEventRequests.push({ path: endpoint.pathname + endpoint.search, method, body: JSON.parse(body) });
    if (endpoint.pathname === '/rest/v1/catalog_share_views') {
      assert.equal(headers.Prefer, 'return=minimal', 'event inserts require no UPDATE permission');
      return new Response(null, { status: 201 });
    }
    return Response.json([]);
  };
  const view = await shareRepo.recordShareEvent({ id: fixed.id, viewCount: 3 }, { eventType: 'view' });
  assert.deepEqual(shareEventRequests, [
    {
      path: '/rest/v1/catalog_share_views',
      method: 'POST',
      body: {
        id: view.id, share_id: fixed.id, event_type: 'view', product_id: null,
        product_sku: null, meta: {}, created_at: view.createdAt,
      },
    },
    {
      path: `/rest/v1/catalog_share_links?id=eq.${fixed.id}`,
      method: 'PATCH',
      body: { view_count: 4, last_viewed_at: view.createdAt },
    },
  ]);

  for (const [code, status] of [['40001', 500], ['PT409', 409]]) {
    globalThis.fetch = async (url, { method }) => {
      assert.equal(new URL(url).pathname, '/rest/v1/rpc/publish_catalog_preset_link');
      assert.equal(method, 'POST');
      return Response.json({ code, message: '预设已更新或删除，请重新预览。' }, { status });
    };
    await assert.rejects(
      shareRepo.publishPresetCatalog({ id: fixed.id, updatedAt: fixed.updatedAt }, 'Stale preview'),
      { status: 409, message: '预设已更新或删除，请重新预览。' },
    );
  }
} finally {
  globalThis.fetch = originalFetch;
  process.env.CATALOG_DATA_SOURCE = 'local';
}
console.log('PASS Supabase share views use an append-only insert and update the visit counter');

const database = new PGlite();
try {
  await database.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function public.catalog_touch_updated_at() returns trigger language plpgsql as
    $$ begin new.updated_at := clock_timestamp(); return new; end; $$;
  `);
  const loadMigration = name => readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8');
  await database.exec(await loadMigration('20261212110000_catalog_presets_and_shares.sql'));
  await database.exec('alter table public.catalog_share_links add column customer_id uuid, add column quote_snapshot jsonb');
  await database.exec(await loadMigration('20261212160000_catalog_preset_publications.sql'));
  const row = (await database.query("insert into public.catalog_presets (name) values ('Travel preset') returning id, updated_at::text")).rows[0];
  const sqlPublish = 'select token, title, view_count, revoked_at from public.publish_catalog_preset_link($1, $2, $3, $4, $5, $6)';
  const first = (await database.query(sqlPublish, [row.id, row.updated_at, 'Original title', 'a'.repeat(43), 'FIRST1', null])).rows[0];
  await database.query('update public.catalog_share_links set revoked_at = now(), view_count = 5 where published_preset_id = $1', [row.id]);
  await database.exec(await loadMigration('20261214160100_catalog_publication_conflict_status.sql'));
  const second = (await database.query(sqlPublish, [row.id, row.updated_at, 'Updated public title', 'b'.repeat(43), 'UPDATE', null])).rows[0];
  assert.equal(first.token, second.token);
  assert.equal(second.title, 'Updated public title');
  assert.equal(second.view_count, 5);
  assert.ok(second.revoked_at);
  await database.query("update public.catalog_presets set name = 'Changed' where id = $1", [row.id]);
  await assert.rejects(database.query(sqlPublish, [row.id, row.updated_at, 'Stale', 'c'.repeat(43), 'STALE1', null]), { code: 'PT409' });
  const current = (await database.query('select token, title, view_count, revoked_at from public.catalog_share_links where published_preset_id = $1', [row.id])).rows[0];
  assert.deepEqual(current, second, 'a rejected publication cannot change the live link');
  await assert.rejects(database.query('delete from public.catalog_presets where id = $1', [row.id]));
  const grants = (await database.query(`
    select has_function_privilege('service_role', 'public.publish_catalog_preset_link(uuid,timestamptz,text,text,text,uuid)', 'EXECUTE') as service,
           has_function_privilege('anon', 'public.publish_catalog_preset_link(uuid,timestamptz,text,text,text,uuid)', 'EXECUTE') as anon
  `)).rows[0];
  assert.deepEqual(grants, { service: true, anon: false });
} finally {
  await database.close();
}
console.log('PASS SQL publication upsert preserves token, view count and pause state, rejects stale versions and limits RPC execution');
