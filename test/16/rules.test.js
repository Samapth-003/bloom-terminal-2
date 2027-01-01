import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBatch } from "../../shared/bloom-core.js";
import { impact, links, record, summarize } from "../../functions/16/index.js";

let n = 0;
const e = (from, to, product = "Parts", more = {}) => ({ uid: `e${(n += 1)}`, instrument: `NSE:${from}`, customer: `NSE:${to}`, at: "2026-12-01T10:00:00+05:30", source: { name: "Test" }, quality: "user", product, ...more });
const load = (...rows) => parseBatch(record, rows);
const k = (...x) => x.map((y) => `NSE:${y}`);

test("direction, direct links and unique second-tier suppliers", () => {
  const { companies } = summarize(load(e("A", "B"), e("A", "C"), e("B", "D"), e("C", "D")));
  assert.deepEqual(companies["NSE:D"].suppliers, k("B", "C"));
  assert.deepEqual(companies["NSE:D"].secondTierSuppliers, k("A"));
  assert.deepEqual(companies["NSE:A"].customers, k("B", "C"));
  assert.deepEqual(companies["NSE:A"].suppliers, []);
});
test("a company cannot supply itself, and samples stay apart", () => {
  assert.throws(() => load(e("A", "A")), /itself/);
  assert.throws(() => load({ ...e("A", "B"), customer: "SAMPLE:B" }), /cannot be linked/);
});
test("impact follows the shortest path and survives loops", () => {
  const rows = load(e("A", "B"), e("B", "C"), e("C", "A"), e("A", "C", "Steel"));
  const hit = impact(rows, { instrument: "NSE:A" });
  assert.deepEqual(hit.reached.map((x) => [x.instrument, x.steps]), [["NSE:B", 1], ["NSE:C", 1]]);
  assert.deepEqual(summarize(rows).loops, [k("A", "B", "C")]);
  assert.deepEqual(summarize(load(e("A", "B"), e("B", "C"))).loops, []);
});
test("a single source is claimed only when nothing contradicts it", () => {
  const rows = load(e("A", "C", "Steel"), e("B", "C", "steel "), e("A", "C", "Glass", { share: 60 }), e("A", "C", "Power"));
  assert.deepEqual(summarize(rows).companies["NSE:C"].singleSourced, [{ product: "Power", supplier: "NSE:A" }]);
  assert.deepEqual(impact(rows, { instrument: "NSE:A" }).soleFor, [{ customer: "NSE:C", product: "Power" }]);
});
test("the latest disclosure wins and ended links go", () => {
  const rows = load(e("A", "B"), e("A", "B", "Parts", { at: "2026-12-05T10:00:00+05:30", ended: "2026-12-04" }));
  assert.equal(links(rows).length, 0);
  assert.equal(summarize(rows).links, 0);
});
test("a chain of 5,000 companies is handled quickly", () => {
  const rows = load(...Array.from({ length: 5000 }, (_, i) => e(`C${i}`, `C${i + 1}`)));
  const began = performance.now();
  assert.equal(summarize(rows).loops.length, 0);
  assert.equal(impact(rows.slice(0, 5000), { instrument: "NSE:C4000" }).reached.length, 1000);
  assert.ok(performance.now() - began < 3000);
});
