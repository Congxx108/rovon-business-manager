import assert from "node:assert/strict";
import { register } from "node:module";

// Support extensionless relative imports in TypeScript modules under Node ESM
const hookSource = `
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL) {
      const base = new URL(specifier, context.parentURL);
      for (const ext of [".ts", ".tsx", ".js"]) {
        const candidate = new URL(base.href + ext);
        if (fs.existsSync(fileURLToPath(candidate))) {
          return { url: candidate.href, shortCircuit: true };
        }
      }
    }
    throw err;
  }
}
`;
register(`data:text/javascript;base64,${Buffer.from(hookSource).toString("base64")}`);

const {
  decodePackingHandoff,
  encodePackingHandoff,
  estimatePackingLoad,
  formatPackingSummaryForWhatsApp,
} = await import("../src/lib/packing-estimator.ts");
const { DEFAULT_CARTON_TEMPLATES, DEFAULT_SETTINGS, normalizeSettings } = await import(
  "../src/lib/trade-documents/model.ts"
);
const { parseCustomerTextDeterministic } = await import("../src/lib/ai-helpers.ts");
const { findSuspectedDuplicateCustomers } = await import("../src/lib/customer-dedup.ts");
const { buildFactorySalesInsights } = await import("../src/lib/sku-analytics.ts");

// 1. Packing Estimator (LCL + FCL)
const lclLines = [
  {
    id: "1",
    label: "常规女包箱",
    cartons: 20,
    pcsPerCarton: 30,
    lengthCm: 60,
    widthCm: 40,
    heightCm: 50,
    grossKgPerCarton: 14,
    netKgPerCarton: 12.5,
  },
];
const lcl = estimatePackingLoad(lclLines);
assert.equal(lcl.totalCartons, 20);
assert.equal(lcl.totalPcs, 600);
assert.equal(lcl.totalCbm, 2.4);
assert.equal(lcl.totalGrossKg, 280);
assert.equal(lcl.totalNetKg, 250);
assert.equal(lcl.airVolumetricKg167, 400.8);
assert.match(lcl.recommendation, /拼箱/);
const waSummary = formatPackingSummaryForWhatsApp(lcl, lclLines);
assert.match(waSummary, /20 ctns \(600 pcs\)/);
assert.match(waSummary, /2\.400 CBM/);

const fcl40hq = estimatePackingLoad([
  {
    id: "2",
    label: "大号书包箱",
    cartons: 360,
    pcsPerCarton: 25,
    lengthCm: 65,
    widthCm: 45,
    heightCm: 55,
    grossKgPerCarton: 18,
    netKgPerCarton: 16,
  },
]);
assert.equal(fcl40hq.totalCbm, 57.915);
assert.equal(fcl40hq.containers.find((c) => c.code === "20GP")?.fitsSingle, false);
assert.equal(fcl40hq.containers.find((c) => c.code === "40HQ")?.fitsSingle, true);
assert.match(fcl40hq.recommendation, /40GP|40HQ/);

// 2. TradeSettings carton_templates backward compatibility & validation
const baseNormalized = normalizeSettings(DEFAULT_SETTINGS);
assert.equal("carton_templates" in baseNormalized, false);

const withCartons = normalizeSettings({
  ...DEFAULT_SETTINGS,
  carton_templates: DEFAULT_CARTON_TEMPLATES,
});
assert.equal(withCartons.carton_templates?.length, 3);
assert.deepEqual(normalizeSettings(withCartons), withCartons);

assert.throws(
  () =>
    normalizeSettings({
      ...DEFAULT_SETTINGS,
      carton_templates: [
        {
          id: "bad-1",
          name: "坏箱规",
          length: "60",
          width: "40",
          height: "50",
          gross_weight: "10",
          net_weight: "12",
          pcs_per_carton: "20",
        },
      ],
    }),
  /净重不能大于毛重/,
);

// 3. Deterministic WhatsApp text parser
const parsedWa = parseCustomerTextDeterministic(`
Name: Kwame Mensah
Company: Accra Fashion Mart Ltd
Tel: +233 24 555 8899
Address: Shop 12, Makola Market, Accra
TR-1001 x 50pcs, SC-204 30 pcs
`);
assert.equal(parsedWa.customerName, "Kwame Mensah");
assert.equal(parsedWa.companyName, "Accra Fashion Mart Ltd");
assert.equal(parsedWa.contact, "+233 24 555 8899");
assert.equal(parsedWa.country, "加纳");
assert.match(parsedWa.address, /Makola Market/);
assert.deepEqual(parsedWa.skuHints, [
  { code: "TR-1001", quantity: 50 },
  { code: "SC-204", quantity: 30 },
]);
assert.equal(parsedWa.mode, "rule");

const parsedUnlabeled = parseCustomerTextDeterministic(
  "Chidi Okafor\n+234 803 123 4567\nBalogun Market Road, Lagos",
);
assert.equal(parsedUnlabeled.customerName, "Chidi Okafor");
assert.equal(parsedUnlabeled.country, "尼日利亚");
assert.match(parsedUnlabeled.address, /Lagos/);

// 4. Duplicate customer detection
const dupGroups = findSuspectedDuplicateCustomers([
  {
    id: "c1",
    name: "Kwame",
    contact: "+233 24 555 8899",
    country: "加纳",
    total_orders: 3,
    total_sales_rmb: 18000,
    last_order_date: "2026-11-01",
  },
  {
    id: "c2",
    name: "Kwame Accra",
    contact: "024-555-8899",
    country: "加纳",
    total_orders: 1,
    total_sales_rmb: 4200,
    last_order_date: "2026-10-01",
  },
  {
    id: "c3",
    name: "MOJOO Trading",
    contact: "+234 803 000 1111",
    country: "尼日利亚",
    total_orders: 2,
    total_sales_rmb: 9000,
    last_order_date: "2026-09-01",
  },
  {
    id: "c4",
    name: "  mojoo  trading ",
    contact: null,
    country: "尼日利亚",
    total_orders: 0,
    total_sales_rmb: 0,
    last_order_date: null,
  },
  {
    id: "c5",
    name: "Unique Buyer",
    contact: "+254 712 345 678",
    country: "肯尼亚",
    total_orders: 1,
    total_sales_rmb: 3000,
    last_order_date: "2026-11-15",
  },
]);
assert.equal(dupGroups.length, 2);
assert.equal(dupGroups[0].members.length, 2);
assert.equal(dupGroups[0].members[0].id, "c1");
assert.equal(dupGroups[1].members[0].id, "c3");

// 5. Factory SKU sales & slow-moving analytics
const insights = buildFactorySalesInsights({
  todayYmd: "2026-12-12",
  slowDaysThreshold: 60,
  products: [
    {
      id: "p1",
      sku: "TR-1001",
      title: "Travel Duffle",
      category: "travel",
      material: "oxford",
      status: "listed",
      createdAt: "2026-08-01T00:00:00Z",
      variants: [{ priceCny: 40 }],
    },
    {
      id: "p2",
      sku: "SC-2099",
      title: "Slow School Bag",
      category: "school",
      material: "oxford",
      status: "listed",
      createdAt: "2026-09-01T00:00:00Z",
      variants: [{ priceCny: 35 }],
    },
    {
      id: "p3",
      sku: "SC-2100",
      title: "Brand New Bag",
      category: "school",
      material: "pu",
      status: "listed",
      createdAt: "2026-11-25T00:00:00Z",
      variants: [{ priceCny: 32 }],
    },
    {
      id: "p4",
      sku: "OLD-OFF",
      title: "Unlisted Bag",
      category: "school",
      material: "pu",
      status: "unlisted",
      createdAt: "2026-01-01T00:00:00Z",
      variants: [{ priceCny: 30 }],
    },
  ],
  items: [
    {
      order_id: "o1",
      order_date: "2026-11-01",
      customer_key: "buyer-a",
      quantity: 100,
      sales_amount_rmb: 3800,
      catalog_snapshot: {
        productId: "p1",
        suffix: "",
        catalogSku: "TR-1001",
        orderCode: "TR-1001",
        title: "Travel Duffle",
        category: "旅行包",
        categoryEnglish: "Travel Bag",
        specification: "Standard",
        referenceCny: 40,
      },
    },
    {
      order_id: "o2",
      order_date: "2026-12-01",
      customer_key: "buyer-a",
      quantity: 50,
      sales_amount_rmb: 1900,
      catalog_snapshot: {
        productId: "p1",
        suffix: "",
        catalogSku: "TR-1001",
        orderCode: "TR-1001",
        title: "Travel Duffle",
        category: "旅行包",
        categoryEnglish: "Travel Bag",
        specification: "Standard",
        referenceCny: 40,
      },
    },
  ],
});

assert.equal(insights.linkedOrderCount, 2);
assert.equal(insights.linkedSalesRmb, 5700);
assert.equal(insights.avgRealizationPct, 95);
assert.equal(insights.topSkus.length, 1);
assert.equal(insights.topSkus[0].totalQty, 150);
assert.equal(insights.topSkus[0].repeatBuyerCount, 1);
assert.equal(insights.topSkus[0].avgDealPriceRmb, 38);
assert.equal(insights.topSkus[0].discountPct, -5);
assert.equal(insights.slowMovingSkus.length, 1);
assert.equal(insights.slowMovingSkus[0].sku, "SC-2099");

// 6. Packing calculator -> formal packing list handoff encoding/decoding
const extraCarton = {
    id: "clamp",
    label: "大号书包箱 (65×45×55)",
    cartons: 12,
    pcsPerCarton: 25,
    lengthCm: 65,
    widthCm: 45,
    heightCm: 55,
    grossKgPerCarton: 15,
    netKgPerCarton: 15,
};
assert.equal(encodePackingHandoff([...lclLines, { ...extraCarton, netKgPerCarton: 18 }]), "");
const encodedHandoff = encodePackingHandoff([...lclLines, extraCarton]);
assert.ok(encodedHandoff.length > 10);
const decodedHandoff = decodePackingHandoff(encodedHandoff);
assert.equal(decodedHandoff.length, 2);
assert.equal(decodedHandoff[0].label, "常规女包箱");
assert.equal(decodedHandoff[0].cartons, "20");
assert.equal(decodedHandoff[0].length, "60");
assert.equal(decodedHandoff[1].gross_weight, "15");
assert.equal(decodedHandoff[1].net_weight, "15");
assert.deepEqual(decodePackingHandoff("invalid-base64!!!"), []);
const beyond20Gp = estimatePackingLoad([{ ...extraCarton, cartons: 2801, lengthCm: 10, widthCm: 100, heightCm: 10, grossKgPerCarton: 1, netKgPerCarton: 1 }]);
assert.equal(beyond20Gp.totalCbm, 28.01);
assert.equal(beyond20Gp.containers[0].fitsSingle, false);
assert.equal(beyond20Gp.containers[0].containersNeeded, 2);
assert.ok(estimatePackingLoad([{ ...extraCarton, heightCm: 0 }]).issues.length);

console.log("Batch 4 tests passed.");
