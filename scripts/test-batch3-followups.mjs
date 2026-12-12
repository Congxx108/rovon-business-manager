import { register } from "node:module";
import assert from "node:assert/strict";
register("data:text/javascript," + encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    try { return await next(specifier, context); }
    catch (e) {
      if (specifier.startsWith(".") && !specifier.endsWith(".ts") && !specifier.endsWith(".js")) {
        return next(specifier + ".ts", context);
      }
      throw e;
    }
  }
`));
const {
  buildCustomerMatchKey,
  classifyFollowDue,
  normalizeContactDigits,
  whatsAppHrefFromContact,
} = await import("../src/lib/followups.ts");
const { newTradeData, normalizeTradeData, DEFAULT_SETTINGS } = await import("../src/lib/trade-documents/model.ts");

// 1. Follow-up due/overdue classification
assert.equal(classifyFollowDue("2026-12-10", "2026-12-12").status, "overdue");
assert.equal(classifyFollowDue("2026-12-10", "2026-12-12").label, "逾期 2 天");
assert.equal(classifyFollowDue("2026-12-12", "2026-12-12").status, "today");
assert.equal(classifyFollowDue("2026-12-12", "2026-12-12").label, "今日到期");
assert.equal(classifyFollowDue("2026-12-17", "2026-12-12").status, "soon");
assert.equal(classifyFollowDue("2026-12-17", "2026-12-12").label, "5 天内到期");
assert.equal(classifyFollowDue("2026-12-25", "2026-12-12").status, "scheduled");
assert.equal(classifyFollowDue(null, "2026-12-12").status, "none");

// 2. Customer match key parity with PostgreSQL customer_match_key
assert.equal(buildCustomerMatchKey(" +234 80123456 ", "Ahmed", "尼日利亚"), "contact:23480123456");
assert.equal(buildCustomerMatchKey("00234 (801) 23456"), "contact:23480123456");
assert.equal(buildCustomerMatchKey("WA-1234567"), "contact:wa-1234567");
assert.equal(buildCustomerMatchKey("", "Ahmed", "尼日利亚"), "name-country:ahmed|尼日利亚");
assert.equal(buildCustomerMatchKey("", "Ahmed", ""), null);

// 3. WhatsApp direct link helper
assert.equal(whatsAppHrefFromContact("+234 801-234-5678"), "https://wa.me/2348012345678");
assert.equal(whatsAppHrefFromContact("微信订单12345678"), null);
assert.equal(whatsAppHrefFromContact("WeChat: abc"), null);
assert.equal(normalizeContactDigits("+00234 801-234"), "234801234");

// 4. PI optional factory custom/sample fields preserve backward compatibility
const base = newTradeData(DEFAULT_SETTINGS);
const normalizedBase = normalizeTradeData(base);
assert.equal("promised_delivery_date" in normalizedBase, false, "empty optional fields stay omitted for snapshot compatibility");
assert.equal("customization_notes" in normalizedBase, false);

const customPi = normalizeTradeData({
  ...base,
  promised_delivery_date: "2026-12-30",
  customization_notes: "烫金 Logo + 枪色五金",
  sample_confirmation: "v2 样品 12/10 客户 WA 确认",
});
assert.equal(customPi.promised_delivery_date, "2026-12-30");
assert.equal(customPi.customization_notes, "烫金 Logo + 枪色五金");
assert.equal(customPi.sample_confirmation, "v2 样品 12/10 客户 WA 确认");

console.log("PASS Batch 3 follow-up due rules, prospect match keys, WA links, and PI customization fields");
