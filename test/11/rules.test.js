import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBatch } from "../../shared/bloom-core.js";
import { record, search, summarize } from "../../functions/11/index.js";

const n = (uid, title, more = {}) => ({ uid, instrument: "NSE:INFY", at: "2026-12-28T10:00:00+05:30", source: { name: "Desk" }, quality: "user", title, abstract: "Text about orders.", author: "Riya Das", tags: ["Energy"], ...more });
const load = (...rows) => parseBatch(record, rows);

test("counts ignore capital letters and repeated tags", () => {
  const s = summarize(load(n("1", "A", { tags: ["Energy", "energy"] }), n("2", "B", { tags: ["ENERGY"], author: "riya das" })));
  assert.equal(s.topics.length, 1);
  assert.equal(s.topics[0].count, 2);
  assert.equal(s.authors[0].count, 2);
});
test("sending the same note twice counts once", () => assert.equal(summarize(load(n("1", "A"), n("1", "A"))).total, 1));
test("better matches come first and every word must match", () => {
  const rows = load(n("1", "Costs", { abstract: "Mentions copper once." }), n("2", "Copper supply"), n("3", "Other"));
  assert.deepEqual(search(rows, { query: "COPPER" }).map((r) => r.uid), ["2", "1"]);
  assert.equal(search(rows, { query: "copper supply" }).length, 1);
  assert.equal(search(rows, { author: "RIYA DAS", tag: "energy" }).length, 3);
});
test("a registration number must look right, and ratings are refused", () => {
  load(n("1", "A", { registration: "INH000012345" }));
  assert.throws(() => load(n("1", "A", { registration: "INH12" })), /INH/);
  assert.throws(() => load(n("1", "A", { rating: "BUY" })), /Unknown field/);
  assert.throws(() => load(n("1", "A", { tags: [] })));
});
