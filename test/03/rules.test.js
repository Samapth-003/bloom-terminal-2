import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBatch } from "../../shared/bloom-core.js";
import { quarters, record, summarize } from "../../functions/03/index.js";

const cr = 1e7;
const r = (period, revenue, profit, more = {}) => ({ uid: `${period}-${more.basis ?? "c"}-${more.v ?? 1}`, instrument: "NSE:INFY", at: more.at ?? "2026-11-01T10:00:00+05:30", source: { name: "Test" }, quality: "user", period, basis: "consolidated", revenue, profit, ...Object.fromEntries(Object.entries(more).filter(([k]) => !["v", "at"].includes(k))) });
const load = (...rows) => parseBatch(record, rows);

test("margins, growth and four-quarter totals", () => {
  const rows = load(r("FY2026-Q2", 100 * cr, 10 * cr), r("FY2026-Q3", 110 * cr, 11 * cr), r("FY2026-Q4", 120 * cr, 12 * cr), r("FY2027-Q1", 130 * cr, 13 * cr), r("FY2027-Q2", 125 * cr, 20 * cr, { debt: 50 * cr, equity: 200 * cr, operatingProfit: 30 * cr, interest: 2 * cr }));
  const s = summarize(rows)["NSE:INFY"];
  assert.deepEqual([s.period, s.netMargin, s.operatingMargin, s.interestCover, s.revenueQoQ, s.revenueYoY, s.profitYoY], ["FY2027-Q2", 16, 24, 15, -3.8462, 25, 100]);
  assert.deepEqual([s.ttmRevenue, s.ttmProfit, s.debtToEquity, s.returnOnEquity], [485 * cr, 56 * cr, 0.25, 28]);
});
test("a missing quarter gives no growth figure", () => {
  const s = summarize(load(r("FY2026-Q4", 100, 1), r("FY2027-Q2", 120, 2)))["NSE:INFY"];
  assert.deepEqual([s.revenueQoQ, s.revenueYoY, s.ttmRevenue, s.debtToEquity], [null, null, null, null]);
});
test("the March quarter follows the December quarter of the same financial year", () => {
  assert.equal(quarters(load(r("FY2026-Q4", 110, 1), r("FY2026-Q3", 100, 1)), "NSE:INFY", "consolidated").at(-1).revenueQoQ, 10);
  assert.equal(quarters(load(r("FY2027-Q1", 110, 1), r("FY2026-Q4", 100, 1)), "NSE:INFY", "consolidated").at(-1).revenueQoQ, 10);
});
test("zero revenue, losses and negative equity do not invent ratios", () => {
  const s = summarize(load(r("FY2026-Q2", 0, -5), r("FY2027-Q2", 0, 5, { debt: 10, equity: -3 })))["NSE:INFY"];
  assert.deepEqual([s.netMargin, s.revenueYoY, s.profitYoY, s.debtToEquity], [null, null, null, null]);
});
test("a republished quarter replaces the old one, in any order", () => {
  const old = r("FY2027-Q2", 100, 1), fresh = r("FY2027-Q2", 90, 1, { v: 2, at: "2026-12-01T10:00:00+05:30" });
  for (const rows of [load(old, fresh), load(fresh, old)]) { const s = summarize(rows)["NSE:INFY"]; assert.deepEqual([s.revenue, s.versions], [90, 2]); }
});
test("standalone and consolidated figures are never mixed", () => {
  const s = summarize(load(r("FY2027-Q1", 100, 1), r("FY2027-Q2", 40, 1, { basis: "standalone" })))["NSE:INFY"];
  assert.deepEqual([s.basis, s.period, s.revenueQoQ], ["consolidated", "FY2027-Q1", null]);
});
test("lenders have no debt to equity, and half a balance sheet is refused", () => {
  assert.equal(summarize(load(r("FY2027-Q2", 100, 9, { lender: true, debt: 900, equity: 100 })))["NSE:INFY"].debtToEquity, null);
  assert.throws(() => load(r("FY2027-Q2", 100, 9, { debt: 1 })), /together/);
  assert.throws(() => load(r("2026-Q4", 100, 9)));
});
