import { catalogRequest } from "./auth-fixture.mjs";
import { register } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
register('./alias-loader.mjs', import.meta.url);
process.env.CATALOG_DATA_SOURCE = 'local';
process.env.CATALOG_TEST_DATA = 'true';
const root = await mkdtemp(path.join(os.tmpdir(), 'rovon-currencies-'));
process.env.CATALOG_LOCAL_ROOT = root;
await writeFile(path.join(root, 'catalog-settings.json'), JSON.stringify({ exchangeRate: 7.2 }));
const hash = file => readFile(file).then(bytes => createHash('sha256').update(bytes).digest('hex'));
await writeFile(path.join(root, 'products.json'), JSON.stringify([{ id: '001', priceRmb: 20, image: '/uploads/fixture.png' }]));
const legacyBefore = await Promise.all(['products.json', 'catalog-settings.json'].map(name => hash(path.join(root, name))));
const currencies = await import('../../src/lib/catalog/factoryCurrencies.js');
const repo = await import('../../src/lib/catalog/factoryRepository.js');
const model = await import('../../src/lib/catalog/factoryCatalog.js');
const { POST } = await import('../../src/app/api/catalog/factory/pdf/route.js');
const { PUT, GET } = await import('../../src/app/api/catalog/factory/settings/route.js');
const { createFactoryPdf, createCombinedFactoryPdf } = await import('../../src/lib/catalog/factoryPdf.js');
const { PDFDocument, PDFName } = await import('pdf-lib');
const { embedFactoryFonts } = await import('../../src/lib/catalog/factoryFonts.js');
const { planBodyPages } = await import('../../src/lib/catalog/factoryBody.js');
const { testBagImages } = await import('./factory-fixtures.mjs');
const request = (url, body, method = 'POST') => catalogRequest(`http://localhost${url}`, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer isolated-local-test' }, body: JSON.stringify(body) });
let settings = await repo.readFactorySettings();
assert.equal(settings.currencies.find(c => c.code === 'USD').rate, '7.2');
assert.deepEqual(settings.currencies.map(c => c.code), ['CNY', 'USD', 'SAR', 'AED', 'GHS', 'TZS', 'NGN']);
assert.ok(settings.currencies.filter(c => !['USD', 'CNY'].includes(c.code)).every(c => c.rate === ''));
const rates = { SAR: '1.92', AED: '1.96', GHS: '0.48', TZS: '0.0025', NGN: '0.005' };
settings.currencies = settings.currencies.map(c => ({ ...c, rate: rates[c.code] || c.rate }));
settings.currencies.push({ code: 'VND', name: '越南盾', rate: '0.000285714285714286', rounding: 'auto', enabled: true });
settings.currencies.push({ code: 'BRL', name: '巴西雷亚尔', rate: '', rounding: 'decimals', enabled: true });
const savedResponse = await PUT(request('/api/catalog/factory/settings', settings, 'PUT'));
assert.equal(savedResponse.status, 200); settings = await savedResponse.json();
assert.equal((await GET(catalogRequest('http://localhost/api/catalog/factory/settings', { headers: { Authorization: 'Bearer isolated-local-test' } }))).status, 200);
assert.deepEqual((await repo.readFactorySettings()).currencies, settings.currencies);
assert.equal(settings.currencies.find(c => c.code === 'VND').rate, '0.000285714285714286');
assert.equal(settings.typography.roles.usd.size, 14);
const { currencies: omitted, ...oldCaller } = settings;
assert.deepEqual(currencies.validateCurrencies({ ...oldCaller, exchangeRate: 7.3 }, settings).filter(c => c.code !== 'USD'), omitted.filter(c => c.code !== 'USD'), 'old caller retains all custom currencies');
assert.equal(currencies.validateCurrencies({ ...oldCaller, exchangeRate: 7.3 }, settings).find(c => c.code === 'USD').rate, '7.3');
await assert.rejects(repo.saveFactorySettings({ ...settings, currencies: [...settings.currencies, settings.currencies[0]] }), /重复/);
await assert.rejects(repo.saveFactorySettings({ ...settings, currencies: settings.currencies.map(c => c.code === 'NGN' ? { ...c, rate: '0' } : c) }), /汇率/);
await assert.rejects(repo.saveFactorySettings({ ...settings, currencies: settings.currencies.map(c => c.code === 'CNY' ? { ...c, rate: '2' } : c) }), /固定/);
assert.throws(() => currencies.resolveCurrencyPlan(settings, { primary: 'NGN', secondary: 'NGN' }), /相同/);
assert.throws(() => currencies.resolveCurrencyPlan(settings, { primary: 'XYZ', secondary: 'CNY' }), /未启用/);
assert.throws(() => currencies.resolveCurrencyPlan(settings, { primary: 'BRL', secondary: 'CNY' }), /汇率/);
const quote = [{ variants: [{ priceCny: 72.36 }] }];
const ngn = currencies.resolveCurrencyPlan(settings, { primary: 'NGN', secondary: 'CNY' }, quote);
assert.equal(ngn.primary.exponent, 2);
assert.equal(currencies.formatCurrencyPrice(72.36, ngn.primary), '14,500');
assert.equal(currencies.formatCurrencyPrice(72.36, ngn.secondary), '72.36');
const vnd = currencies.resolveCurrencyPlan(settings, { primary: 'VND', secondary: 'USD' }, quote);
assert.equal(vnd.primary.exponent, 3);
assert.equal(currencies.formatCurrencyPrice(72.36, vnd.primary), '253,000');
assert.equal(currencies.formatCurrencyPrice(72.36, vnd.secondary), '10.05');
const exactBoundary = { currencies: [{ code: 'CNY', name: '人民币', rate: '1', rounding: 'decimals', enabled: true }, { code: 'TST', name: 'TEST', rate: '0.001', rounding: 'auto', enabled: true }] };
const boundary = currencies.resolveCurrencyPlan(exactBoundary, { primary: 'TST', secondary: 'CNY' }, [{ variants: [{ priceCny: '1.5' }] }]);
assert.equal(boundary.primary.exponent, 3);
assert.equal(currencies.formatCurrencyPrice('1.5', boundary.primary), '2,000', 'exact CNY 0.50 error is allowed; half-up tie');
assert.throws(() => currencies.formatCurrencyPrice('1.5', { ...boundary.primary, exponent: 4 }), /零|误差/);
const tiny = currencies.resolveCurrencyPlan(exactBoundary, { primary: 'TST', secondary: 'CNY' }, [{ variants: [{ priceCny: 0.01 }] }]);
assert.equal(tiny.primary.exponent, 1, 'tiny prices force consistent nonzero finer precision');
const specified = { ...settings, currencies: settings.currencies.map(c => c.code === 'NGN' ? { ...c, rounding: 'step:4' } : c) };
const refined = currencies.resolveCurrencyPlan(specified, { primary: 'NGN', secondary: 'CNY' }, quote);
assert.equal(refined.primary.exponent, 2); assert.equal(refined.primary.adjusted, true);
for (const code of ['USD', 'SAR', 'AED', 'GHS', 'NGN', 'TZS', 'VND']) {
  const prices = Array.from({ length: 150 }, (_, i) => ({ variants: [{ priceCny: ((i * 7919) % 99999 + 1) / 100 }] }));
  const plan = currencies.resolveCurrencyPlan(settings, { primary: code, secondary: 'CNY' }, prices);
  for (const item of prices) {
    const cny = item.variants[0].priceCny;
    const display = Number(currencies.formatCurrencyPrice(cny, plan.primary).replaceAll(',', ''));
    assert.ok(display > 0);
    assert.ok(Math.abs(display * Number(plan.primary.rate) - cny) <= 0.500000001, `${code} exceeds tolerance`);
  }
}
console.log('PASS exact rounding boundaries, half-up ties, all initial currencies, VND extension, precision persistence, zero prevention, 1050 quote error checks');
const image = await repo.uploadFactoryImage(new File([(await testBagImages())[0]], 'test.jpg', { type: 'image/png' }));
const base = { ...model.emptyProduct(), images: [image], mainImage: image, colors: ['black'], listed: true, feature: { text: 'Large Capacity', icon: 'capacity' } };
const products = model.FACTORY_CATEGORIES.map((category, i) => ({ ...base, id: `currency-test-${i}`, sku: `QA-CURRENCY-${i}`, category: category.key, variants: [{ name: 'Small', l: 48, h: 28, w: 24, priceCny: i === 2 ? 0.01 : 72.36 }, { name: 'Large', l: 55, h: 32, w: 27, priceCny: 99.99 }] }));
await writeFile(path.join(root, 'factory-products.json'), JSON.stringify(products));
await writeFile(path.join(root, 'factory-settings.json'), JSON.stringify(settings));
for (const body of [{ currencies: { primary: 'NGN', secondary: 'NGN' } }, { currencies: { primary: 'BRL', secondary: 'CNY' } }, { currencies: null }, { currencies: { primary: 'XYZ', secondary: 'CNY' } }]) {
  const response = await POST(request('/api/catalog/factory/pdf', body)); assert.equal(response.status, 400);
}
const exportBody = { currencies: { primary: 'NGN', secondary: 'CNY' }, currencyPlan: { primary: { code: 'FORGED', rate: 1 } }, products: [{ variants: [{ priceCny: 9999 }] }] };
const response = await POST(request('/api/catalog/factory/pdf', exportBody)); assert.equal(response.status, 200);
// A settings change during streaming cannot alter later PDFs in the batch.
await writeFile(path.join(root, 'factory-settings.json'), JSON.stringify({ ...settings, currencies: settings.currencies.map(c => c.code === 'NGN' ? { ...c, rate: '0.5' } : c) }));
const events = (await response.text()).trim().split('\n').map(JSON.parse);
assert.ok(!events.some(e => e.type === 'error'));
assert.equal(events[0].type, 'currencies');
assert.equal(events[0].plan.primary.rate, '0.005');
assert.equal(events[0].plan.primary.exponent, 0, 'tiny price in last category refines every category in the same batch');
assert.equal(events.at(-1).count, 3);
for (const done of events.filter(e => e.type === 'done')) {
  assert.match(done.fileName, /_NGN-CNY_TEST.pdf$/);
  const bytes = Buffer.concat(events.filter(e => e.type === 'chunk' && e.category === done.category).map(e => Buffer.from(e.data, 'base64')));
  assert.ok((await PDFDocument.load(bytes)).getPageCount() >= 5);
}
await writeFile(path.join(root, 'factory-settings.json'), JSON.stringify(settings));
const output = process.argv.includes('--review') ? path.resolve('output/pdf/currencies') : path.join(root, 'pdf'); await mkdir(output, { recursive: true });
const reviewProducts = products.map(p => ({ ...p, variants: p.variants.map(v => ({ ...v, priceCny: v.priceCny === 0.01 ? 72.36 : v.priceCny })) }));
for (const [primary, secondary] of [['USD', 'CNY'], ['USD', 'NGN'], ['NGN', 'CNY'], ['SAR', 'CNY'], ['VND', 'TZS'], ['CNY', 'VND']]) {
  const result = await createCombinedFactoryPdf(reviewProducts, settings, { currencies: { primary, secondary }, testData: true, versionDate: '2026-10-05' });
  await writeFile(path.join(output, result.fileName), result.bytes);
  const doc = await PDFDocument.load(result.bytes);
  assert.equal(doc.getPageCount(), result.pageCount);
  for (const chapter of result.plan) {
    const toc = doc.getPage(2 + (chapter.tocPageIndex || 0));
    const link = toc.node.Annots().asArray().map(ref => doc.context.lookup(ref)).find(a => a.get(PDFName.of('Dest')).get(0).toString() === doc.getPage(chapter.startPage - 1).ref.toString());
    assert.ok(link, 'currency description changes must preserve TOC destinations');
  }
}
const measuredDoc = await PDFDocument.create(), fonts = await embedFactoryFonts(measuredDoc, 'lato');
const longSettings = structuredClone(settings);
longSettings.currencies.push({ code: 'LNG', name: '长金额测试', rate: '0.000000000001', rounding: 'auto', enabled: true });
longSettings.typography.roles.usd.size = 24;
longSettings.currencyPlan = currencies.resolveCurrencyPlan(longSettings, { primary: 'LNG', secondary: 'VND' }, reviewProducts);
const cells = planBodyPages([reviewProducts[0]], longSettings, fonts, model.FACTORY_CATEGORIES[0], model.MATERIALS[0], 1)[0].rows[0].cells;
assert.equal(cells[0].sku.r.size, 15.5); assert.equal(cells[0].quote.u.r.size, 24);
assert.ok(cells[0].stacked); assert.ok(cells[0].quote.u.lines.length > 1);
assert.ok(cells[0].quote.cnyY > cells[0].quote.priceY + cells[0].quote.u.height);
const long = await createFactoryPdf([reviewProducts[0]], longSettings, 'travel', { currencies: { primary: 'LNG', secondary: 'VND' }, testData: true, versionDate: '2026-10-05' });
await writeFile(path.join(output, long.fileName), long.bytes);
const noToc = await createFactoryPdf([reviewProducts[0]], { ...settings, categoryOptions: { ...settings.categoryOptions, travel: { autoContents: false } } }, 'travel', { currencies: { primary: 'VND', secondary: 'CNY' }, testData: true });
assert.equal(noToc.contentsPageCount, 0); assert.equal(noToc.currencyPlan.primary.exponent, 3);
assert.deepEqual(await Promise.all(['products.json', 'catalog-settings.json'].map(name => hash(path.join(root, name)))), legacyBefore, 'legacy data and settings remain byte-identical');
console.log('PASS settings/PDF API validation, forged inputs ignored, one batch snapshot/precision, six main-secondary combinations, links, no TOC, long prices without shrinking, legacy hashes');
console.log('CURRENCY_TEST_ROOT=' + root); console.log('CURRENCY_PDF_OUTPUT=' + output);
