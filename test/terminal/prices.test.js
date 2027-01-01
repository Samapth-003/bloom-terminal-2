import test from "node:test";
import assert from "node:assert/strict";
import { correct, likelySplits } from "../../app/splits.js";
import { dayPlan, newestExpected } from "../../app/days.js";
import { averageMoves, quoteOf, trail, withFlows } from "../../app/market-math.js";
const bar = (date, open, close, previousClose, more = {}) => ({ instrument: "NSE:X", at: `${date}T15:30:00+05:30`, span: "day", quality: "eod", source: { name: "t" }, open, price: close, high: Math.max(open, close), low: Math.min(open, close), volume: 100, ...(previousClose ? { previousClose } : {}), ...more });
const bonus = [bar("2026-12-01", 100, 102, 99), bar("2026-12-02", 102, 104, 102), bar("2026-12-03", 52, 53, 104), bar("2026-12-04", 53, 54, 53)];

test("a bonus is found, with its ratio", () => {
  const [s, ...rest] = likelySplits(bonus); assert.equal(rest.length, 0);
  assert.deepEqual([s.date, s.old, s.new, s.known], ["2026-12-03", 1, 2, false]);
});
test("a 1:2 bonus and a file that restates the previous close are found, and ordinary falls are not", () => {
  assert.deepEqual(likelySplits([bar("2026-12-01", 150, 150), bar("2026-12-02", 101, 100, 150)]).map((s) => [s.old, s.new]), [[2, 3]]);
  const [k] = likelySplits([bar("2026-12-01", 100, 100), bar("2026-12-02", 79, 82, 80)]); assert.deepEqual([k.known, k.old, k.new], [true, 4, 5]);
  assert.equal(likelySplits([bar("2026-12-01", 100, 100), bar("2026-12-02", 86, 82, 100), bar("2026-12-03", 70, 72, 82)]).length, 0);
  assert.equal(likelySplits([bar("2026-10-01", 100, 100), bar("2026-12-02", 50, 50, 51)]).length, 0, "months without files");
});
test("older prices are corrected and the ex-date's change is right", () => {
  const rows = correct(bonus.toReversed(), [{ instrument: "NSE:X", date: "2026-12-03", old: 1, new: 2 }]).toReversed();
  assert.deepEqual(rows.map((r) => r.price), [51, 52, 53, 54]); assert.deepEqual(rows.map((r) => r.volume), [200, 200, 100, 100]);
  assert.equal(rows[2].previousClose, 52); assert.equal(rows[1].previousClose, 51); assert.ok(rows.every((r) => r.adjusted));
  assert.equal(likelySplits(rows).length, 0); assert.equal(bonus[0].price, 102, "the original is untouched");
  assert.equal(quoteOf(rows.slice(0, 3)).percent.toFixed(2), "1.92");
});
test("two splits multiply, other companies and real moves pass through", () => {
  const list = [{ instrument: "NSE:X", date: "2026-12-02", old: 1, new: 2 }, { instrument: "NSE:X", date: "2026-12-04", old: 1, new: 5 }];
  assert.equal(correct(bonus, list)[0].price, 10.2); const other = [{ ...bonus[0], instrument: "NSE:Y" }];
  assert.equal(correct(other, list)[0], other[0]); assert.equal(correct(bonus, [{ instrument: "NSE:X", date: "2026-12-03", old: 1, new: 1 }]), bonus);
});
test("missing days skip weekends and holidays, and today only counts in the evening", () => {
  assert.equal(newestExpected(Date.parse("2027-01-04T14:00:00+05:30")), "2027-01-01"); assert.equal(newestExpected(Date.parse("2027-01-04T19:30:00+05:30")), "2027-01-04"); assert.equal(newestExpected(Date.parse("2027-01-02T20:00:00+05:30")), "2027-01-01");
  const p = dayPlan(["2026-12-23", "2026-12-29"], 6, Date.parse("2026-12-30T20:00:00+05:30"));
  assert.deepEqual(p, { missing: ["2026-12-30", "2026-12-28", "2026-12-24"], next: ["2026-12-22"], have: 2 });
  assert.ok(dayPlan(["2026-01-05"], 251, Date.parse("2026-01-06T20:00:00+05:30")).next.every((d) => d >= "2026-01-01"));
});
test("a year's range, new highs and the banks against foreign funds", () => {
  const rows = Array.from({ length: 30 }, (_, i) => bar(new Date(Date.UTC(2026, 10, 2 + i)).toISOString().slice(0, 10), 100 + i, 101 + i, 100 + i)), t = trail(rows);
  assert.equal(t.newHigh, true); assert.equal(t.newLow, false); assert.equal(t.place, 1); assert.equal(t.busy, 1); assert.equal(t.days, 30); assert.equal(trail([]), null);
  const m = averageMoves([{ moves: new Map([["2026-12-01", 1], ["2026-12-02", -2]]) }, { moves: new Map([["2026-12-01", 3]]) }]); assert.equal(m.get("2026-12-01"), 2);
  assert.deepEqual(withFlows(m, [{ date: "2026-12-01", who: "FII", net: 5 }, { date: "2026-12-02", who: "FII", net: -5 }, { date: "2026-12-02", who: "DII", net: 9 }]), { bought: { days: 1, move: 2 }, sold: { days: 1, move: -2 } });
});
