import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTranslator } from "../../app/i18n-core.js";
const json = (f) => JSON.parse(readFileSync(new URL(`../../app/${f}`, import.meta.url), "utf8"));
const books = json("words/index.json").map(json), all = Object.assign({}, ...books.toReversed()), hi = createTranslator(all);
test("exact text, values and dates", () => {
  assert.equal(hi("Home"), "होम");
  assert.equal(hi("₹1,234.50"), "₹1,234.50");
  assert.equal(hi("₹1.06 lakh crore"), "₹1.06 लाख करोड़");
  assert.equal(hi("31 Dec 2026"), "31 दिस 2026");
  assert.equal(hi("  Home "), "  होम ");
});
test("inserted values, sentences and lists", () => {
  assert.equal(hi("14 companies. List as of 31 Dec 2026"), "14 कंपनियाँ। 31 दिस 2026 की सूची");
  assert.equal(hi("Price at or above ₹1,450.00."), "भाव ₹1,450.00 या इससे ऊपर।");
});
test("names and unknown sentences stay whole", () => {
  for (const s of ["Aarey Drugs and Pharmaceuticals Limited", "Aditya Birla Fashion and Retail Limited", "Navra completes the first stage of its solar expansion", "State Bank of India"]) assert.equal(hi(s), s);
});
test("every placeholder in the Hindi exists in the English", () => {
  for (const [en, h] of Object.entries(all)) for (const [p] of h.matchAll(/\{\w+\}/g)) assert.ok(en.includes(p), `${en} -> ${h}`);
});
