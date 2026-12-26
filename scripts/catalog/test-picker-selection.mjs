import assert from "node:assert/strict";
import { register } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

register("./alias-loader.mjs", import.meta.url);
const { defaultPickerFilters, runPickerFilter, usePickerFilter, withPickerSelection } =
  await import("../../src/app/(admin)/catalog/catalog-picker-utils.ts");
const { taxonomyOf } = await import("../../src/lib/catalog/factoryTaxonomy.js");
const registry = taxonomyOf({});
const products = Array.from({ length: 1000 }, (_, i) => ({
  id: String(i),
  sku: "TEST-" + i,
  listed: i % 7 !== 0,
  category: registry.categories[i % registry.categories.length].key,
  businessLine: i % 5 ? "factory" : "clearance",
  variants: [{ priceCny: 10 + i % 50 }],
}));
const selectedSet = new Set(["0", "1", "4", "7", "999", "unknown"]);
for (const hideSelected of [false, true]) {
  for (const businessLine of ["factory", "clearance", "all"]) {
    for (const ignoreStatus of [false, true]) {
      const state = defaultPickerFilters({ businessLine, hideSelected, sortBy: "price_desc" });
      const options = { registry, selectedSet, ignoreStatus };
      const expected = runPickerFilter(products, state, options);
      function Probe() {
        const actual = usePickerFilter(products, state, options);
        assert.deepEqual(actual, expected);
        assert.equal(actual.selectedByCategory.clearance, 1);
        assert.equal(Object.values(actual.selectedByCategory).reduce((a, b) => a + b), 5);
        if (hideSelected) assert.ok(actual.items.every(p => !selectedSet.has(p.id)));
        return null;
      }
      renderToStaticMarkup(React.createElement(Probe));
    }
  }
}

const state = defaultPickerFilters();
const base = runPickerFilter(products, state, { registry });
const full = [], incremental = [];
for (let i = 0; i < 35; i++) {
  const ids = new Set([...selectedSet, String(i)]);
  const start = performance.now();
  const expected = runPickerFilter(products, state, { registry, selectedSet: ids });
  const middle = performance.now();
  const actual = withPickerSelection(base, products, ids);
  const end = performance.now();
  assert.deepEqual(actual, expected);
  assert.equal(actual.items, base.items);
  if (i >= 5) {
    full.push(middle - start);
    incremental.push(end - middle);
  }
}
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
console.log("Picker parity passed. Median computation ms, 1000 fixtures", {
  full: median(full), incremental: median(incremental),
});
