import { catalogRequest } from "./auth-fixture.mjs";
import { register } from "node:module";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { testBagImages } from "./factory-fixtures.mjs";

register("./alias-loader.mjs", import.meta.url);
process.env.CATALOG_DATA_SOURCE = "local";
process.env.CATALOG_TEST_DATA = "true";

const root = await mkdtemp(path.join(os.tmpdir(), "rovon-filters-v2-"));
process.env.CATALOG_LOCAL_ROOT = root;

const model = await import("../../src/lib/catalog/factoryCatalog.js");
const tax = await import("../../src/lib/catalog/factoryTaxonomy.js");
const taxRepo = await import("../../src/lib/catalog/factoryTaxonomyRepository.js");
const analyticsRepo = await import("../../src/lib/catalog/factoryAnalyticsRepository.js");
const resolver = await import("../../src/lib/catalog/catalogShareResolver.js");
const shareRepo = await import("../../src/lib/catalog/catalogShareRepository.js");
const presetsRoute = await import("../../src/app/api/catalog/factory/presets/route.js");
const publicationRoute = await import("../../src/app/api/catalog/factory/presets/[id]/publication/route.js");
const productsRoute = await import("../../src/app/api/catalog/factory/products/route.js");
const pdfRoute = await import("../../src/app/api/catalog/factory/pdf/route.js");

await mkdir(path.join(root, "public/uploads"), { recursive: true });
await writeFile(path.join(root, "public/uploads/bag.png"), (await testBagImages())[0]);
await writeFile(path.join(root, "catalog-settings.json"), JSON.stringify({ exchangeRate: 6.6 }));

const now = Date.now();
const daysAgo = (d) => new Date(now - d * 86400000).toISOString();

const mkFactory = (id, sku, category, material, price, extra = {}) => ({
  ...model.emptyProduct(category, material),
  id,
  sku,
  mainImage: "/uploads/bag.png",
  images: ["/uploads/bag.png"],
  colors: ["black"],
  variants: [{ name: "", suffix: 0, l: 40, h: 25, w: 15, priceCny: price, image: "" }],
  listed: true,
  createdAt: daysAgo(120),
  updatedAt: daysAgo(120),
  ...extra,
});

const mkClearance = (id, sku, price, stockQty, extra = {}) => ({
  ...model.emptyClearanceProduct({ sku, title: sku, image: "/uploads/bag.png", priceCny: price, stockQty }),
  id,
  createdAt: daysAgo(10),
  updatedAt: daysAgo(10),
  ...extra,
});

const products = [
  mkFactory("p1", "TR-101", "travel", "pu", 25, { isBestSeller: true, createdAt: daysAgo(5) }),
  mkFactory("p2", "TR-102", "travel", "oxford", 40, { createdAt: daysAgo(90) }),
  mkFactory("p3", "SH-201", "shoulder", "pu", 15, { createdAt: daysAgo(20) }),
  mkFactory("p4", "SH-202", "shoulder", "nylon", 55, { isBestSeller: true, createdAt: daysAgo(200) }),
  mkFactory("p5", "CW-301", "chest_waist", "nylon", 12, { createdAt: daysAgo(10) }),
  mkFactory("p6", "TR-NOIMG", "travel", "pu", 22, { mainImage: "", images: [] }),
  mkClearance("c1", "CLR-01", 9, 100),
  mkClearance("c2", "CLR-02", 18, 0),
];
await writeFile(path.join(root, "factory-products.json"), JSON.stringify(products));

const adminReq = (url, method = "GET", body) =>
  catalogRequest(url, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      Authorization: "Bearer isolated-local",
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

// 1. Multi-category selection + null = unlimited + includeIds / excludeIds
const v2Multi = {
  version: 2,
  rules: [
    { businessLine: "factory", categories: ["travel", "shoulder"], materials: null, genders: null, priceMin: 10, priceMax: 30 },
  ],
  includeIds: ["p5"],
  excludeIds: ["p3"],
  sortBy: "catalog_order",
};
const selectedMulti = model.selectCatalogProducts(products, v2Multi).filter(model.isShowroomEligible);
assert.deepEqual(selectedMulti.map((p) => p.id).sort(), ["p1", "p5"]);

// 2. Multi-rule union: Factory high-tier + Clearance in-stock
const v2Union = {
  version: 2,
  rules: [
    { businessLine: "factory", categories: ["travel"], materials: ["oxford"], priceMin: 35, priceMax: 50 },
    { businessLine: "clearance", priceMin: null, priceMax: 20, inStockOnly: true },
  ],
  includeIds: [],
  excludeIds: [],
  sortBy: "price_asc",
};
const unionMatched = model.selectCatalogProducts(products, v2Union).filter(model.isShowroomEligible);
const unionSorted = model.sortCatalogProducts(unionMatched, v2Union.sortBy);
assert.deepEqual(unionSorted.map((p) => p.id), ["c1", "p2"]);

// 3. Best seller + recentDays filters
const v2Recent = {
  version: 2,
  rules: [{ businessLine: "factory", categories: null, materials: null, genders: null, onlyBestSellers: true, recentDays: 30 }],
  includeIds: [],
  excludeIds: [],
  sortBy: "newest",
};
assert.deepEqual(model.selectCatalogProducts(products, v2Recent).filter(model.isShowroomEligible).map((p) => p.id), ["p1"]);

// 4. Null = unlimited picks up newly added taxonomy materials/categories automatically!
//    AND deleting an unused category in taxonomy does NOT crash live V2 long-term links!
const initialTax = await taxRepo.readTaxonomySettings();
const expandedReg = structuredClone(initialTax.registry);
expandedReg.categories.push({ key: "tote", zh: "托特包", en: "Totes", active: true });
expandedReg.materials.push({ key: "tpu", zh: "TPU", en: "TPU", active: true, fontPreset: "default", texture: "" });
const savedTax1 = await taxRepo.saveTaxonomySettings({ registry: expandedReg, updatedAt: initialTax.updatedAt });

const createRes = await presetsRoute.POST(
  adminReq("http://localhost/api/catalog/factory/presets", "POST", {
    name: "全厂综合册",
    source: "filters",
    filters: {
      version: 2,
      rules: [{ businessLine: "factory", categories: null, materials: null, genders: null }],
      includeIds: [],
      excludeIds: [],
      sortBy: "best_seller_first",
    },
    currencies: { primary: "USD", secondary: "CNY" },
  }),
);
assert.equal(createRes.status, 201);
const { preset } = await createRes.json();

const pubRes = await publicationRoute.POST(
  adminReq(`http://localhost/api/catalog/factory/presets/${preset.id}/publication`, "POST", {
    title: "ROVON All Styles",
    updatedAt: preset.updatedAt,
  }),
  { params: Promise.resolve({ id: preset.id }) },
);
assert.equal(pubRes.status, 200);
const { publication } = await pubRes.json();

// Add a new material + new product using it -> V2 null-unlimited link automatically includes it!
const expandedReg2 = structuredClone(savedTax1.registry);
expandedReg2.materials.push({ key: "canvas_v2", zh: "新帆布", en: "Canvas V2", active: true, fontPreset: "default", texture: "" });
const savedTax2 = await taxRepo.saveTaxonomySettings({ registry: expandedReg2, updatedAt: savedTax1.updatedAt });
await writeFile(
  path.join(root, "factory-products.json"),
  JSON.stringify([...products, mkFactory("p7", "TR-NEWMAT", "travel", "canvas_v2", 28, { createdAt: daysAgo(1) })]),
);

const shareRow = await shareRepo.getCatalogShareByToken(publication.token);
const livePayload = await resolver.buildPublicSharePayload(shareRow);
assert.ok(livePayload.products.some((p) => p.id === "p7"), "V2 null materials must automatically include newly added material");
assert.ok(!livePayload.products.some((p) => p.id === "p6"), "missing mainImage product must be excluded by showroom eligibility");
// best_seller_first puts p1 & p4 ahead of non-bestsellers
assert.ok(livePayload.products[0].isBestSeller && livePayload.products[1].isBestSeller);

// Create a V2 preset referencing 'tote', then delete 'tote' from taxonomy -> live link still resolves gracefully without crashing!
const toteRes = await presetsRoute.POST(
  adminReq("http://localhost/api/catalog/factory/presets", "POST", {
    name: "旅行+托特",
    source: "filters",
    filters: {
      version: 2,
      rules: [{ businessLine: "factory", categories: ["travel", "tote"], materials: null, genders: null }],
      includeIds: [],
      excludeIds: [],
      sortBy: "catalog_order",
    },
  }),
);
const { preset: totePreset } = await toteRes.json();
const totePubRes = await publicationRoute.POST(
  adminReq(`http://localhost/api/catalog/factory/presets/${totePreset.id}/publication`, "POST", {
    title: "Travel & Tote",
    updatedAt: totePreset.updatedAt,
  }),
  { params: Promise.resolve({ id: totePreset.id }) },
);
const { publication: totePub } = await totePubRes.json();

const trimmedReg = structuredClone(savedTax2.registry);
trimmedReg.categories = trimmedReg.categories.filter((c) => c.key !== "tote");
await taxRepo.saveTaxonomySettings({ registry: trimmedReg, updatedAt: savedTax2.updatedAt });

const toteLive = await resolver.buildPublicSharePayload(await shareRepo.getCatalogShareByToken(totePub.token));
assert.ok(toteLive.products.length > 0, "deleting unused category must not crash live V2 link");

// 5. Legacy perCategory conversion into V2
const legacyConverted = model.legacyFiltersToV2({
  category: "",
  priceMode: "perCategory",
  categoryPrices: {
    travel: { enabled: true, priceMin: "20", priceMax: "40" },
    shoulder: { enabled: true, priceMin: "10", priceMax: "20" },
    chest_waist: { enabled: false, priceMin: "", priceMax: "" },
  },
  materials: model.MATERIALS.map((m) => m.key),
  genders: model.FACTORY_GENDERS.map((g) => g.key),
});
assert.equal(legacyConverted.version, 2);
assert.equal(legacyConverted.rules.length, 2);
assert.equal(legacyConverted.rules[0].materials, null);
assert.equal(legacyConverted.rules[0].genders, null);

// 6. V2 PDF export works (even when V2 union includes clearance items, factory items export cleanly)
const pdfRes = await pdfRoute.POST(
  adminReq("http://localhost/api/catalog/factory/pdf", "POST", {
    source: "filters",
    filters: v2Union,
    exportMode: "separate",
    allowOmissions: true,
  }),
);
assert.equal(pdfRes.status, 200);
const pdfEvents = (await pdfRes.text()).trim().split("\n").map(JSON.parse);
assert.ok(!pdfEvents.some((e) => e.type === "error"));
assert.deepEqual(pdfEvents.filter((e) => e.type === "done").map((e) => e.category), ["travel"]);
const bytes = Buffer.concat(pdfEvents.filter((e) => e.type === "chunk").map((e) => Buffer.from(e.data, "base64")));
assert.ok((await PDFDocument.load(bytes)).getPageCount() >= 4);

// 7. Phase 2: Batch commercial tagging + V2 tag filtering + anti-leak check in buyer payload
const batchAddRes = await productsRoute.PATCH(
  adminReq("http://localhost/api/catalog/factory/products", "PATCH", {
    action: "tags",
    ids: ["p1", "p3", "c1"],
    addTags: ["非洲跑量", "广交会新品", "非洲跑量"],
  }),
);
assert.equal(batchAddRes.status, 200);
const batchAdded = await batchAddRes.json();
assert.equal(batchAdded.updatedCount, 3);
assert.deepEqual(batchAdded.products.find((p) => p.id === "p1").tags, ["非洲跑量", "广交会新品"]);

const batchRemoveRes = await productsRoute.PATCH(
  adminReq("http://localhost/api/catalog/factory/products", "PATCH", {
    action: "tags",
    ids: ["p3"],
    removeTags: ["非洲跑量"],
  }),
);
assert.equal(batchRemoveRes.status, 200);

const latestProducts = await (await import("../../src/lib/catalog/factoryRepository.js")).readFactoryProducts("all");
const tagFilter = {
  version: 2,
  rules: [{ businessLine: "factory", categories: null, materials: null, genders: null, tags: ["非洲跑量"] }],
  includeIds: [],
  excludeIds: [],
  sortBy: "catalog_order",
};
assert.deepEqual(
  model.selectCatalogProducts(latestProducts, tagFilter).filter(model.isShowroomEligible).map((p) => p.id),
  ["p1"],
);

const tagPresetRes = await presetsRoute.POST(
  adminReq("http://localhost/api/catalog/factory/presets", "POST", {
    name: "非洲跑量专册",
    source: "filters",
    filters: tagFilter,
  }),
);
const { preset: tagPreset } = await tagPresetRes.json();
const tagPubRes = await publicationRoute.POST(
  adminReq(`http://localhost/api/catalog/factory/presets/${tagPreset.id}/publication`, "POST", {
    title: "Africa Volume Lineup",
    updatedAt: tagPreset.updatedAt,
  }),
  { params: Promise.resolve({ id: tagPreset.id }) },
);
const { publication: tagPub } = await tagPubRes.json();
const tagLivePayload = await resolver.buildPublicSharePayload(await shareRepo.getCatalogShareByToken(tagPub.token));
assert.deepEqual(tagLivePayload.products.map((p) => p.id), ["p1"]);
assert.equal(JSON.stringify(tagLivePayload).includes("非洲跑量"), false, "internal merchandising tags must never leak to buyers");

// 8. Dynamic priceBands (linked with factory:analytics) + multi-tier combo + per-category mixed custom & tier pricing
const initialAnalytics = await analyticsRepo.readAnalyticsSettings();
const customBands = {
  ...initialAnalytics.priceBands,
  travel: [
    { label: "低价", min: 0, max: 30 },
    { label: "中价", min: 30, max: 50 },
    { label: "高价", min: 50, max: null },
  ],
  shoulder: [
    { label: "低价", min: 0, max: 20 },
    { label: "中价", min: 20, max: 45 },
    { label: "高价", min: 45, max: null },
  ],
  chest_waist: [
    { label: "低价", min: 0, max: 10 },
    { label: "中价", min: 10, max: 20 },
    { label: "高价", min: 20, max: null },
  ],
};
const savedAnalytics = await analyticsRepo.saveAnalyticsSettings({
  priceBands: customBands,
  updatedAt: initialAnalytics.updatedAt,
});

// 8a. Global multi-tier combo ("中价" + "高价") across multiple categories:
// p1(travel 25=低), p2(travel 40=中), p3(shoulder 15=低), p4(shoulder 55=高), p5(chest_waist 12=中), p7(travel 28=低)
const tierComboFilter = {
  version: 2,
  rules: [{ businessLine: "factory", categories: null, materials: null, genders: null, priceBands: ["中价", "高价"] }],
  includeIds: [],
  excludeIds: [],
  sortBy: "catalog_order",
};
const tierPresetRes = await presetsRoute.POST(
  adminReq("http://localhost/api/catalog/factory/presets", "POST", {
    name: "中高端全品类",
    source: "filters",
    filters: tierComboFilter,
  }),
);
assert.equal(tierPresetRes.status, 201);
const { preset: tierPreset } = await tierPresetRes.json();
const tierPubRes = await publicationRoute.POST(
  adminReq(`http://localhost/api/catalog/factory/presets/${tierPreset.id}/publication`, "POST", {
    title: "Mid-High Collection",
    updatedAt: tierPreset.updatedAt,
  }),
  { params: Promise.resolve({ id: tierPreset.id }) },
);
const { publication: tierPub } = await tierPubRes.json();
const tierLive1 = await resolver.buildPublicSharePayload(await shareRepo.getCatalogShareByToken(tierPub.token));
assert.deepEqual(tierLive1.products.map((p) => p.id).sort(), ["p2", "p4", "p5"]);

// Update travel "中价" threshold from 30 down to 26 -> p7(travel 28) dynamically enters the live long-term link!
await analyticsRepo.saveAnalyticsSettings({
  priceBands: {
    ...savedAnalytics.priceBands,
    travel: [
      { label: "低价", min: 0, max: 26 },
      { label: "中价", min: 26, max: 50 },
      { label: "高价", min: 50, max: null },
    ],
  },
  updatedAt: savedAnalytics.updatedAt,
});
const tierLive2 = await resolver.buildPublicSharePayload(await shareRepo.getCatalogShareByToken(tierPub.token));
assert.deepEqual(tierLive2.products.map((p) => p.id).sort(), ["p2", "p4", "p5", "p7"]);

// 8b. Per-category mixed pricing in ONE rule: travel custom numeric (24–29 -> p1 & p7), shoulder tier ("高价" -> p4), chest_waist ("低价"+"中价" -> p5)
const mixedCatFilter = {
  version: 2,
  rules: [
    {
      businessLine: "factory",
      categories: ["travel", "shoulder", "chest_waist"],
      materials: null,
      genders: null,
      categoryPrices: {
        travel: { bands: null, priceMin: 24, priceMax: 29 },
        shoulder: { bands: ["高价"], priceMin: null, priceMax: null },
        chest_waist: { bands: ["低价", "中价"], priceMin: null, priceMax: null },
      },
    },
  ],
  includeIds: [],
  excludeIds: [],
  sortBy: "catalog_order",
};
const mixedMatched = model
  .selectCatalogProducts(latestProducts, mixedCatFilter, undefined, { priceBands: savedAnalytics.priceBands })
  .filter(model.isShowroomEligible);
assert.deepEqual(mixedMatched.map((p) => p.id).sort(), ["p1", "p4", "p5", "p7"]);
const mixedSummary = model.factoryFilterSummary(mixedCatFilter);
assert.ok(mixedSummary.includes("¥24–29") && mixedSummary.includes("高价") && mixedSummary.includes("低价/中价"));

// 8c. PDF export honors V2 priceBands & categoryPrices
const tierPdfRes = await pdfRoute.POST(
  adminReq("http://localhost/api/catalog/factory/pdf", "POST", {
    source: "filters",
    filters: mixedCatFilter,
    exportMode: "combined",
    allowOmissions: true,
  }),
);
assert.equal(tierPdfRes.status, 200);
const tierPdfEvents = (await tierPdfRes.text()).trim().split("\n").map(JSON.parse);
assert.ok(!tierPdfEvents.some((e) => e.type === "error"));
assert.equal(tierPdfEvents.filter((e) => e.type === "done").length, 1);

console.log("PASS V2 filter engine + Phase 2 tags + dynamic priceBands & per-category pricing");
