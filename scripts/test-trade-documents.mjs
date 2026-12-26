import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import { decodePDFRawStream, PDFDocument, PDFRawStream } from "pdf-lib";
const require = createRequire(import.meta.url),
  root = path.resolve(import.meta.dirname, ".."),
  temp = await fs.mkdtemp(path.join(os.tmpdir(), "rovon-trade-tests-"));
for (const name of ["model", "assets", "pdf", "order-linkage", "sales-selection"]) {
  const source = await fs.readFile(
    path.join(root, name === "sales-selection" ? "src/lib/catalog" : "src/lib/trade-documents", name + ".ts"),
    "utf8",
  );
  let js = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }).outputText;
  js = js
    .replaceAll('require("./assets")', 'require("./assets.cjs")')
    .replaceAll('require("./model")', 'require("./model.cjs")')
    .replaceAll('require("../catalog/sales-selection")', 'require("./sales-selection.cjs")')
    .replace(
      /require\("(\.\.\/\.\.\/\.\.\/assets\/[^"]+)"\)/g,
      (_, p) =>
        `require(${JSON.stringify(path.resolve(root, "src/lib/trade-documents", p))})`,
    );
  for (const dep of ["pdf-lib", "@pdf-lib/fontkit"])
    js = js.replaceAll(
      `require("${dep}")`,
      `require(${JSON.stringify(require.resolve(dep))})`,
    );
  await fs.writeFile(path.join(temp, name + ".cjs"), js);
}
const m = require(path.join(temp, "model.cjs")),
  linkage = require(path.join(temp, "order-linkage.cjs")),
  { renderTradePdf } = require(path.join(temp, "pdf.cjs"));

// Regression: order <-> trade-document smart derivation chain
{
  const orderId = "00000000-0000-4000-8000-000000000099";
  const emptyChain = linkage.buildOrderDocChain(orderId, []);
  assert.equal(emptyChain[0].createHref, `/trade-documents/new?type=pi&order=${orderId}`);
  assert.equal(emptyChain[1].createHref, `/trade-documents/new?type=ci&order=${orderId}`);
  assert.equal(emptyChain[2].createHref, `/trade-documents/new?type=packing&order=${orderId}`);

  const piDoc = {
    id: "pi-1",
    document_type: "pi",
    document_no: "PI261201",
    document_date: "2026-12-17",
    status: "issued",
    current_version: 2,
    order_id: orderId,
  };
  const withPi = linkage.buildOrderDocChain(orderId, [piDoc]);
  assert.equal(withPi[1].createHref, `/trade-documents/new?copy=pi-1&type=ci&order=${orderId}`);
  assert.equal(withPi[1].inheritedFromNo, "PI261201");
  assert.equal(withPi[2].createHref, `/trade-documents/new?copy=pi-1&type=packing&order=${orderId}`);

  const ciDoc = {
    id: "ci-1",
    document_type: "ci",
    document_no: "CI261201",
    document_date: "2026-12-17",
    status: "draft",
    current_version: 0,
    order_id: orderId,
  };
  const withPiCi = linkage.buildOrderDocChain(orderId, [piDoc, ciDoc]);
  assert.equal(withPiCi[2].createHref, `/trade-documents/new?copy=ci-1&type=packing&order=${orderId}`);
  assert.equal(withPiCi[2].inheritedFromType, "ci");

  const withVoidPi = linkage.buildOrderDocChain(orderId, [{ ...piDoc, status: "void" }]);
  assert.equal(withVoidPi[1].createHref, `/trade-documents/new?type=ci&order=${orderId}`);
  assert.equal(withVoidPi[1].inheritedFromNo, null);
  assert.equal(linkage.tradeDocPdfHref(piDoc), "/api/trade-documents/pi-1/pdf?version=2");
  assert.equal(linkage.tradeDocPdfHref(ciDoc, true), "/api/trade-documents/ci-1/pdf?download=1");
}
const legacyBank = (type, currency, address) => ({
  ...m.EMPTY_BANK,
  id: `${type}-${currency}`,
  name: `${type} legacy ${currency}`,
  currency,
  document_type: type,
  account_no: `TEST-${currency}`,
  address,
});
const legacySettings = {
  ...m.DEFAULT_SETTINGS,
  banks: [
    legacyBank("ci", "USD", "TEST CI Address"),
    legacyBank("pi", "USD", "TEST PI Address"),
    legacyBank("pi", "CNY", "TEST Shared Address"),
    legacyBank("ci", "CNY", "TEST Shared Address"),
    {
      ...m.EMPTY_BANK,
      id: "other-usd",
      name: "TEST Additional USD",
      currency: "USD",
      account_no: "TEST-OTHER",
    },
  ],
};
const sharedSettings = m.normalizeSettings(legacySettings);
assert.equal(sharedSettings.banks.length, 3);
assert.equal(sharedSettings.banks[0].id, "bank-USD");
assert.equal(sharedSettings.banks[0].address, "TEST PI Address");
assert.deepEqual(
  new Set(sharedSettings.banks[0].legacy_ids),
  new Set(["pi-USD", "ci-USD"]),
);
assert.ok(sharedSettings.banks.every((b) => !("document_type" in b)));
assert.ok(sharedSettings.banks.some((b) => b.id === "other-usd"));
assert.deepEqual(m.normalizeSettings(sharedSettings), sharedSettings);
assert.throws(
  () =>
    m.normalizeSettings({
      ...legacySettings,
      banks: [...legacySettings.banks, legacySettings.banks[0]],
    }),
  /标识重复/,
);
assert.throws(
  () =>
    m.normalizeSettings({
      ...legacySettings,
      banks: legacySettings.banks.map((b) =>
        b.id === "ci-USD" ? { ...b, account_no: "TEST-DIFFERENT" } : b,
      ),
    }),
  /账号不同/,
);
const sharedPi = m.newTradeData(sharedSettings),
  sharedCi = m.newTradeData(sharedSettings);
assert.deepEqual(sharedPi.bank, sharedCi.bank);
sharedPi.bank.address = "TEST Manual PI Address";
assert.equal(sharedCi.bank.address, "TEST PI Address");
assert.equal(sharedSettings.banks[0].address, "TEST PI Address");
const legacySnapshot = m.normalizeTradeData({
  ...sharedCi,
  bank_profile_id: "ci-USD",
  bank: { ...sharedCi.bank, address: "TEST Saved CI Address" },
  bank_override: "TEST Manual Override",
});
assert.equal(legacySnapshot.bank_profile_id, "ci-USD");
assert.equal(legacySnapshot.bank.address, "TEST Saved CI Address");
assert.equal(legacySnapshot.bank_override, "TEST Manual Override");
const data = m.newTradeData(m.DEFAULT_SETTINGS);
data.buyer.name = "TEST Buyer";
data.buyer.address = "TEST Address, Nigeria";
data.items[0] = {
  ...data.items[0],
  description: "Mixed designs of handbags",
  model: "TEST-001",
  chinese_name: "女包",
  quantity: "200",
  unit_price: "4.1250",
  material: "PU leather",
  hs_code: "4202220000",
};
data.bank = {
  bank_name: "TEST Bank",
  account_name: "TEST Company",
  account_no: "TEST-ACCOUNT",
  swift: "TESTCODE",
  address: "TEST Bank Address",
  remark: "",
};
data.fee = "25.50";
assert.equal(m.totals(data).amount, "850.50");
assert.equal(
  m.lineAmount({ ...data.items[0], quantity: "1", unit_price: "0.0050" }),
  "0.01",
);
assert.throws(
  () =>
    m.normalizeTradeData({
      ...data,
      items: [{ ...data.items[0], quantity: "2.5" }],
    }),
  /数量/,
);
assert.throws(() => m.normalizeTradeData({ ...data, fee: "NaN" }), /费用/);
assert.throws(
  () =>
    m.normalizeTradeData({
      ...data,
      items: [{ ...data.items[0], image_path: "../orders/file.png" }],
    }),
  /图片/,
);
assert.throws(() => m.validDate("2026-02-30", "日期"), /日期/);
assert.equal(m.validDate("2028-02-29", "日期"), "2028-02-29");
assert.equal(m.normalizeTradeData({ ...data, fee: "0" }).fee, "0");
const group = {
  ...m.emptyGroup("g1"),
  label: "TEST Cartons",
  cartons: "50",
  gross_weight: "25",
  net_weight: "24",
  length: "60",
  width: "70",
  height: "90",
};
const packingData = {
  ...structuredClone(data),
  packing_groups: [group],
  items: [
    { ...data.items[0], packing_group: "g1", quantity: "1250" },
    { ...data.items[0], id: "i2", packing_group: "g1", quantity: "100" },
  ],
};
assert.deepEqual(m.packingTotals(group), {
  gross: "1250.000",
  net: "1200.000",
  cbm: "18.900",
});
assert.equal(m.totals(packingData).cartons, 50);
assert.equal(m.totals(packingData).quantity, 1350);
assert.equal(m.totals(packingData).cbm, "18.900");
assert.throws(() => m.assertIssueReady(data, "packing"), /装箱组/);
m.assertIssueReady(packingData, "packing");
assert.throws(
  () =>
    m.assertIssueReady(
      { ...packingData, packing_groups: [{ ...group, net_weight: "26" }] },
      "packing",
    ),
  /净重/,
);
const db = new PGlite();
await db.exec(
  "create role anon;create role authenticated;create role service_role bypassrls;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table public.orders(id uuid primary key,quantity integer,amount numeric);insert into public.orders values('00000000-0000-0000-0000-000000000001',100,500);",
);
const migration = await fs.readFile(
  path.join(
    root,
    "supabase/migrations/20261008033128_optional_trade_documents.sql",
  ),
  "utf8",
);
await db.exec(migration);
const save = async (id, rev, type, no, json = data, order = null, source = null) =>
  (
    await db.query(
      "select public.save_trade_document($1,$2,$3,$4,$5,$6,$7,$8::jsonb) as doc",
      [id, rev, type, no, "2026-10-08", order, source, JSON.stringify(json)],
    )
  ).rows[0].doc;
let doc = await save(null, 0, "pi", "TEST-PI");
assert.equal(doc.order_id, null);
assert.equal(doc.status, "draft");
await assert.rejects(() => save(doc.id, 0, "pi", "TEST-PI"), /版本冲突/);
await assert.rejects(() => save(null, 0, "pi", "TEST-PI"), /unique/);
const savedPath = `versions/${doc.id}/${randomUUID()}.pdf`;
doc = (
  await db.query("select public.issue_trade_document($1,$2,$3,$4) as doc", [
    doc.id,
    doc.revision,
    savedPath,
    "a".repeat(64),
  ])
).rows[0].doc;
assert.equal(doc.status, "issued");
assert.equal(doc.current_version, 1);
const oldData = structuredClone(doc.data);
doc = await save(doc.id, doc.revision, "pi", "TEST-PI", {
  ...doc.data,
  buyer: { ...doc.data.buyer, name: "TEST Revised Buyer" },
});
assert.equal(doc.status, "draft");
assert.equal(doc.current_version, 1);
assert.deepEqual(
  (
    await db.query(
      "select data from public.trade_document_versions where document_id=$1",
      [doc.id],
    )
  ).rows[0].data,
  oldData,
);
const linked = await save(
  null,
  0,
  "ci",
  "",
  data,
  "00000000-0000-0000-0000-000000000001",
);
assert.ok(linked.document_no.startsWith("CI-"));
const generated = await Promise.all(
  Array.from({ length: 6 }, () => save(null, 0, "pi", "")),
);
assert.equal(new Set(generated.map((x) => x.document_no)).size, 6);
await db.exec(
  `update public.trade_documents set status='void' where id='${doc.id}'`,
);
await assert.rejects(() => save(doc.id, doc.revision, "pi", "TEST-PI"), /作废/);
assert.deepEqual(
  (await db.query("select quantity,amount from public.orders")).rows,
  [{ quantity: 100, amount: "500" }],
);
const privileges = (
  await db.query(
    "select has_function_privilege('anon','public.save_trade_document(uuid,integer,text,text,date,uuid,uuid,jsonb)','execute') as fn,has_table_privilege('authenticated','public.trade_documents','select') as tbl",
  )
).rows[0];
assert.deepEqual(privileges, { fn: false, tbl: false });
const linkedProduct = {
  id: randomUUID(), numbered: true, specsLocked: true, sku: "4001", legacySku: "OLD-CW",
  businessLine: "factory", listed: true, category: "chest", title: "Test chest bag", variantType: "size",
  variants: [
    { suffix: 1, name: "Small", l: 20, h: 10, w: 8, priceCny: 42 },
    { suffix: 2, name: "Large", l: 30, h: 15, w: 9, priceCny: 53 },
  ],
};
let authorizedForNewCatalog = true;
const shared = require(path.join(temp, "sales-selection.cjs"));
const requests = new Map();
function readFixtureModule(file, imports = {}) {
  const exports = {};
  const source = requests.get(file);
  const code = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } }).outputText;
  const injectedRequire = name => {
    if (!(name in imports)) throw new Error("Unwired test import " + name);
    return imports[name];
  };
  new Function("require", "exports", code)(injectedRequire, exports);
  return exports;
}
for (const name of [
  "src/lib/catalog/sales-selection-server.ts", "src/lib/catalog/factorySku.js",
  "src/app/api/trade-documents/route.ts", "src/lib/trade-documents/http.ts",
  "src/app/api/trade-documents/[id]/pdf/route.ts",
  "src/app/api/trade-documents/assets/route.ts",
]) requests.set(name, await fs.readFile(path.join(root, name), "utf8"));
const skuFunctions = readFixtureModule("src/lib/catalog/factorySku.js");
const selection = readFixtureModule("src/lib/catalog/sales-selection-server.ts", {
  "server-only": {},
  "@/lib/catalog/sales-selection": shared,
  "@/lib/catalog/factorySku": skuFunctions,
  "@/lib/catalog/auth": { requireAuthorizedUser: async () => {
    if (!authorizedForNewCatalog) throw new Error("No catalog permission");
  } },
  "@/lib/catalog/factoryRepository": { readFactoryProducts: async () => [linkedProduct], readFactoryProductsByIds: async ids => ids.includes(linkedProduct.id) ? [linkedProduct] : [] },
  "@/lib/catalog/factoryTaxonomyRepository": { readTaxonomySettings: async () => ({
    registry: {
      categories: [{ key: "chest", skuPrefix: "CW", zh: "胸腰包", en: "Chest Bags", active: true }, {key:"off",zh:"历史品类",active:false}],
      clearanceCategories: [{key:"handbag",zh:"女包",en:"Handbags",active:true}],
    },
  }) },
});
assert.deepEqual(await selection.orderProductLineOptions(), {factory:["胸腰包"],clearance:["女包"]});
const candidate = await selection.catalogSalesOptions();
const original = structuredClone(linkedProduct);
Object.assign(linkedProduct, { businessLine: "clearance", sku: "ROVON-001" });
const [clearance] = await selection.catalogSalesOptions();
assert.equal(clearance.category, "女包");
assert.equal(clearance.businessLine, "clearance");
assert.equal(clearance.orderCode, "ROVON-001");
Object.assign(linkedProduct, original, { category: "off" });
assert.equal((await selection.catalogSalesOptions()).length, 0);
Object.assign(linkedProduct, original);
assert.equal(candidate[0].businessLine, "factory");
assert.deepEqual(candidate.map(option => option.orderCode), ["4001-1","4001-2"]);
const orderItemId = randomUUID();
await db.exec("create table public.order_items(id uuid primary key,order_id uuid,catalog_snapshot jsonb)");
const fixtureClient = {
  from() {
    return {
      select() { return this; },
      async eq(_key, id) {
        return { data: (await db.query("select * from public.order_items where order_id=$1",[id])).rows, error: null };
      },
    };
  },
  async rpc(_name, args) {
    return { data: await save(args.p_id, args.p_revision, args.p_type, args.p_no, args.p_data, args.p_order_id, args.p_source_id), error: null };
  },
};
const adminModule = { getSupabaseAdminClient: () => fixtureClient };
const http = readFixtureModule("src/lib/trade-documents/http.ts",{
  "server-only": {}, "next/server": require("next/server"),
  "@/lib/auth": { getCurrentUser: async () => ({ id: "fixture" }) },
});
const assetOrigin = "http://localhost";
const assetEndpoint = `${assetOrigin}/api/trade-documents/assets`;
const storedAssets = new Map();
const assetSignings = [];
const sharp = require("sharp");
const assetSample = await sharp({ create: { width: 12, height: 12, channels: 3, background: "blue" } }).png().toBuffer();
const assetRoute = readFixtureModule("src/app/api/trade-documents/assets/route.ts", {
  "node:crypto": require("node:crypto"), "next/server": require("next/server"), sharp: { default: sharp },
  "@/lib/catalog/auth": { requireAuthorizedUser: async () => ({ id: "fixture" }) },
  "@/lib/catalog/factoryRepository": { readFactoryImage: async () => assetSample },
  "@/lib/supabase/admin": { getSupabaseAdminClient: () => ({ storage: { from: (bucket) => {
    assert.equal(bucket, "trade-document-files");
    return {
      upload: async (objectPath, bytes, options) => {
        assert.equal(options.upsert, false);
        if (storedAssets.has(objectPath)) return { error: { status: 400, statusCode: "409" } };
        storedAssets.set(objectPath, Buffer.from(bytes));
        return { error: null };
      },
      createSignedUrl: async (objectPath) => {
        assetSignings.push(objectPath);
        return { data: { signedUrl: "https://storage.example/private-image" } };
      },
    };
  } } }) },
  "@/lib/trade-documents/http": http,
  "@/lib/trade-documents/model": m,
  "@/lib/trade-documents/server": { TRADE_BUCKET: "trade-document-files" },
});
async function uploadAsset(body, contentType) {
  const headers = { origin: assetOrigin };
  if (contentType) headers["content-type"] = contentType;
  const response = await assetRoute.POST(new Request(assetEndpoint, { method: "POST", headers, body }));
  assert.equal(response.status, 200);
  return (await response.json()).path;
}
const assetForm = (bytes) => {
  const form = new FormData();
  form.set("file", new File([bytes], "test.png", { type: "image/png" }));
  return form;
};
const firstAsset = await uploadAsset(assetForm(assetSample));
assert.equal(await uploadAsset(assetForm(assetSample)), firstAsset);
assert.match(firstAsset, /^images\/[a-f0-9]{64}\.png$/);
const productAsset = await uploadAsset('{"factoryImageUrl":"fixture"}', "application/json");
assert.equal(await uploadAsset('{"factoryImageUrl":"fixture"}', "application/json"), productAsset);
assert.match(productAsset, /^images\/[a-f0-9]{64}\.jpg$/);
const differentAsset = await sharp({ create: { width: 12, height: 12, channels: 3, background: "green" } }).png().toBuffer();
assert.notEqual(await uploadAsset(assetForm(differentAsset)), firstAsset);
assert.equal(storedAssets.size, 3);
const legacyAsset = `images/${randomUUID()}.jpg`;
for (const objectPath of [legacyAsset, firstAsset, productAsset]) {
  const request = new Request(`${assetEndpoint}?path=${encodeURIComponent(objectPath)}`);
  assert.equal((await assetRoute.GET(request)).status, 307);
  assert.equal(m.managedImagePath(objectPath), objectPath);
}
assert.deepEqual(assetSignings, [legacyAsset, firstAsset, productAsset]);
const actualPost = readFixtureModule("src/app/api/trade-documents/route.ts",{
  "next/server": require("next/server"),
  "@/lib/supabase/admin": adminModule,
  "@/lib/trade-documents/http": http,
  "@/lib/trade-documents/model": m,
  "@/lib/catalog/sales-selection-server": selection,
  "@/lib/catalog/sales-selection": shared,
  "@/lib/trade-documents/server": {
    requireUuid: id => id,
    revision: value => Number(value),
    readDocument: async id => (await db.query("select * from public.trade_documents where id=$1",[id])).rows[0],
  },
}).POST;
const selectedLine = { ...candidate[1], referenceCny: 2 };
const linkedData = { ...data, items: [{ ...data.items[0], catalog_snapshot: selectedLine }] };
async function postDocument(extra) {
  const response = await actualPost(new Request("http://localhost/api/trade-documents", {
    method: "POST", headers: { origin: "http://localhost", "content-type": "application/json" },
    body: JSON.stringify({ document_type: "pi", document_date: "2026-10-08", data: linkedData, ...extra }),
  }));
  const body = await response.json();
  assert.equal(response.status, 200, body.error);
  return body.document;
}
const pickedPi = await postDocument({});
assert.equal(pickedPi.data.items[0].catalog_snapshot.referenceCny, 53, "do not trust price from the submitted browser form");
assert.equal(pickedPi.data.items[0].catalog_snapshot.suffix, 2);
assert.equal(pickedPi.data.items[0].unit_price, linkedData.items[0].unit_price, "preserve negotiated document price");
linkedProduct.listed = false;
authorizedForNewCatalog = false;
const editedPi = await postDocument({ id:pickedPi.id, revision:pickedPi.revision });
assert.deepEqual(editedPi.data.items[0].catalog_snapshot, pickedPi.data.items[0].catalog_snapshot);
const copiedCi = await postDocument({ document_type:"ci",source_document_id:editedPi.id });
assert.deepEqual(copiedCi.data.items[0].catalog_snapshot, pickedPi.data.items[0].catalog_snapshot);
assert.equal(copiedCi.source_document_id,editedPi.id);
const packing = await postDocument({ document_type:"packing",source_document_id:editedPi.id });
assert.equal(packing.source_document_id,editedPi.id);
assert.deepEqual(packing.data.items[0].catalog_snapshot, pickedPi.data.items[0].catalog_snapshot);
await db.query("insert into public.order_items values($1,$2,$3)",
  [orderItemId,"00000000-0000-0000-0000-000000000001",{...pickedPi.data.items[0].catalog_snapshot,referenceCny:48}]);
const fromOrder = await postDocument({ document_type:"ci",order_id:"00000000-0000-0000-0000-000000000001",
  data:{...linkedData,items:[{...linkedData.items[0],id:orderItemId}]} });
assert.equal(fromOrder.data.items[0].catalog_snapshot.referenceCny,48);
assert.deepEqual((await db.query("select quantity,amount from public.orders")).rows,[{quantity:100,amount:"500"}]);
console.log("PASS actual catalog and document routes: dual SKU, authoritative prices, negotiated amounts, retired SKU snapshots, PI/CI/packing copies, and order handoff without changing business totals.");
await db.close();
for (const type of ["pi", "ci", "packing"]) {
  const snapshot = {
    id: randomUUID(),
    document_type: type,
    document_no: `TEST-${type.toUpperCase()}`,
    document_date: "2026-10-08",
    order_id: null,
    source_document_id: null,
    status: "issued",
    revision: 1,
    current_version: 1,
    data: type === "packing" ? packingData : data,
    created_at: "",
    updated_at: "",
  };
  const bytes = await renderTradePdf(snapshot, async () => {
    throw new Error("unexpected image request");
  });
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 1);
  assert.equal(
    Math.round(pdf.getPages()[0].getWidth()),
    type === "packing" ? 842 : 595,
  );
  await fs.writeFile(path.join(temp, `${type}.pdf`), bytes);
}
function pageText(pdf, page) {
  const contents = page.node.Contents();
  return contents.asArray().flatMap((ref) => {
    const stream = pdf.context.lookup(ref, PDFRawStream);
    return [...Buffer.from(decodePDFRawStream(stream).decode()).toString().matchAll(/<([\dA-F]+)> Tj/gi)]
      .map(([, hex]) => Buffer.from(hex, "hex").toString("latin1"));
  }).join("\n");
}

let previewBytes;
for (const [type, count] of [["pi", 10], ["ci", 29], ["packing", 13]]) {
  const base = type === "packing" ? packingData : data;
  const longDoc = {
    ...linked, document_type: type, document_no: `LONG-${type.toUpperCase()}`, status: "draft",
    data: {
      ...base,
      invoice_reference: type === "packing" ? "LINKED-INVOICE" : base.invoice_reference,
      buyer: { ...base.buyer, address: "Long customer address ".repeat(25) },
      items: Array.from({ length: count }, (_, i) => ({
        ...base.items[0], id: String(i), description: `ITEM-${String(i + 1).padStart(2, "0")}`,
      })),
    },
  };
  const bytes = await renderTradePdf(longDoc, async () => { throw new Error("unexpected image request"); });
  const pdf = await PDFDocument.load(bytes);
  const pages = pdf.getPages().map((page) => pageText(pdf, page));
  const detailPages = pages.filter((page) => page.includes("ITEM-"));
  assert.ok(detailPages.length > 1, `${type} spans multiple detail pages`);
  assert.match(pages.at(-1), /ADDITIONAL DETAILS/, "long text follows the detail pages");
  assert.match(detailPages[0], /TEST Buyer/);
  if (type === "packing") assert.match(detailPages[0], /Packing List No\. LONG-PACKING/);
  for (const [i, page] of detailPages.slice(1).entries()) {
    assert.match(page, / - CONTINUED/);
    assert.ok(page.includes(longDoc.document_no));
    const signsOnPage = type !== "packing" && i === detailPages.length - 2;
    assert.equal(page.match(/TEST Buyer/g)?.length ?? 0, Number(signsOnPage),
      "buyer appears again only as the final signature name on an invoice");
  }
  assert.deepEqual(detailPages.flatMap((page) => page.match(/ITEM-\d{2}/g)),
    longDoc.data.items.map((item) => item.description));
  const total = type === "packing" ? m.totals(longDoc.data).gross : `${base.currency} ${m.totals(longDoc.data).amount}`;
  assert.ok(detailPages.at(-1).includes(total), `${type} prints the full total on the final detail page`);
  if (type !== "packing") {
    assert.ok(detailPages.at(-1).includes("TEST Bank"));
    assert.ok(detailPages.slice(0, -1).every((page) => !page.includes("TEST Bank")));
  }
  await fs.writeFile(path.join(temp, `${type}-multiple-pages.pdf`), bytes);
  if (type === "packing") previewBytes = bytes;
}

let draft = true;
const signedPaths = [];
const fixturePath = "versions/test-document/test-version.pdf";
const pdfGet = readFixtureModule("src/app/api/trade-documents/[id]/pdf/route.ts", {
  "next/server": require("next/server"),
  "@/lib/supabase/admin": { getSupabaseAdminClient: () => ({ storage: { from: () => ({
    createSignedUrl: async (objectPath, expiresIn, options) => {
      signedPaths.push({ objectPath, expiresIn, options });
      return { data: { signedUrl: "https://storage.example/issued.pdf" } };
    },
  }) } }) },
  "@/lib/trade-documents/http": http,
  "@/lib/trade-documents/model": m,
  "@/lib/trade-documents/pdf-storage": { generatePdf: async () => previewBytes },
  "@/lib/trade-documents/server": {
    TRADE_BUCKET: "trade-document-files",
    readDocument: async () => ({ ...linked, status: draft ? "draft" : "issued", current_version: 1 }),
    readVersions: async () => [{ version: 1, document_no: linked.document_no, document_type: linked.document_type, pdf_path: fixturePath }],
  },
}).GET;
const requestPdf = (query = "") => pdfGet(new Request(`http://localhost/api/trade-documents/test/pdf${query}`),
  { params: Promise.resolve({ id: "test" }) });
assert.ok(previewBytes.length > 4_500_000, "exercise a large PDF response");
const preview = await requestPdf();
assert.equal(preview.status, 200);
assert.equal(preview.headers.get("content-type"), "application/pdf");
assert.match(preview.headers.get("content-disposition"), /^inline;/);
assert.deepEqual(new Uint8Array(await preview.arrayBuffer()), previewBytes);
assert.match((await requestPdf("?download=1")).headers.get("content-disposition"), /^attachment;/);
assert.deepEqual(signedPaths, [], "draft preview never accesses a cached object");
assert.equal((await requestPdf("?version=1&download=1")).headers.get("location"), "https://storage.example/issued.pdf");
assert.deepEqual(signedPaths[0], { objectPath: fixturePath, expiresIn: 300,
  options: { download: m.safeFileName(linked.document_no, linked.document_type) } });
draft = false;
assert.equal((await requestPdf()).status, 307);
assert.equal(signedPaths[1].objectPath, fixturePath);
console.log(
  "PASS: shared currency banks, legacy consolidation and snapshot preservation, decimal rounding, input boundaries, mixed cartons, optional orders, numbering, optimistic concurrency, immutable versions, restricted access, business-data isolation, PDF orientation and continuation.",
);
console.log("QA PDFs:", temp);
