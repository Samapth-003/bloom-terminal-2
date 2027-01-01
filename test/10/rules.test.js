import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBatch } from "../../shared/bloom-core.js";
import { history, record, summarize } from "../../functions/10/index.js";

const r = (period, promoters, fpi, dii, other, more = {}) => ({ uid: `${period}-${more.at ?? ""}`.replace(/[^\w-]/g, ""), instrument: "NSE:INFY", at: "2026-10-20T10:00:00+05:30", source: { name: "Test" }, quality: "user", period, promoters, fpi, dii, other, ...more });
const load = (...rows) => parseBatch(record, rows);

test("institutions are FPI plus DII, compared in percentage points", () => {
  const s = summarize(load(r("FY2027-Q1", 40, 19, 16, 25), r("FY2027-Q2", 40, 19.8, 16.2, 24)))["NSE:INFY"];
  assert.deepEqual([s.institutions, s.changes.fpi, s.changes.dii, s.changes.institutions], [36, 0.8, 0.2, 1]);
});
test("totals must be 100 within rounding", () => {
  load(r("FY2027-Q2", 33.33, 33.33, 16.67, 16.66));
  assert.throws(() => load(r("FY2027-Q2", 40, 20, 20, 21)), /101%/);
  assert.throws(() => load(r("FY2027-Q2", 40, 20, 20, 19.9)));
  assert.throws(() => load(r("FY2027-Q2", 40, 20, 20, 20, { mutualFunds: 15, insurance: 6 })), /DII total/);
});
test("a first filing and a skipped quarter have no change", () => {
  assert.equal(summarize(load(r("FY2027-Q2", 40, 20, 20, 20)))["NSE:INFY"].changes.fpi, null);
  assert.equal(history(load(r("FY2026-Q4", 40, 20, 20, 20), r("FY2027-Q2", 40, 25, 15, 20)), "NSE:INFY").at(-1).changes.fpi, null);
});
test("a corrected filing wins", () => {
  const rows = load(r("FY2027-Q2", 40, 20, 20, 20), r("FY2027-Q2", 41, 19, 20, 20, { at: "2026-10-25T10:00:00+05:30" }));
  assert.equal(summarize(rows)["NSE:INFY"].promoters, 41);
});
test("observations state facts", () => {
  const s = summarize(load(r("FY2026-Q4", 76, 5, 5, 14, { pledged: 3 }), r("FY2027-Q1", 76, 6, 5, 13, { pledged: 3 }), r("FY2027-Q2", 76, 7, 5, 12, { pledged: 3 })))["NSE:INFY"];
  assert.deepEqual(s.observations.map((o) => o.code), ["ABOVE_75", "PLEDGED", "RISING"]);
  assert.equal(summarize(load(r("FY2027-Q2", 75, 7, 5, 13)))["NSE:INFY"].observations.length, 0);
});
