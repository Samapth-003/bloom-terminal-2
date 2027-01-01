import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as T from "../../functions/04/index.js";
const sample = JSON.parse(readFileSync(new URL("../../functions/04/sample.json", import.meta.url)));
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const q = (prices, extra = () => ({})) => prices.map((price, i) => ({ instrument: "SAMPLE:TRIVA", at: new Date(Date.parse("2026-01-05T10:00:00Z") + i * 864e5).toISOString(), price, ...extra(price, i) }));

test("RSI matches the published 14-day worked example", () => {
  // StockCharts ChartSchool RSI worksheet
  const c = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.00, 46.03, 46.41, 46.22, 45.64];
  const r = T.rsi(c, 14);
  assert.equal(r[13], null); near(r[14], 70.53, 0.1); near(r[15], 66.32, 0.1); near(r[19], 57.97, 0.15);
});
test("averages start at the first full window and follow date order", () => {
  const r = T.run({ quotes: q([2, 4, 9]).reverse(), window: 2, slowWindow: 3 }).records;
  assert.deepEqual(r.map((x) => x.sma), [null, 3, 6.5]); assert.deepEqual(r.map((x) => x.ema), [null, 3, 7]);
});
test("the last reading of an Indian day is the close", () => {
  const r = T.run({ quotes: [{ instrument: "SAMPLE:A", at: "2026-12-30T15:30:00+05:30", price: 12 }, { instrument: "SAMPLE:A", at: "2026-12-30T09:30:00+05:30", price: 10 }, { instrument: "SAMPLE:A", at: "2026-12-30T19:00:00Z", price: 20 }] }).records;
  assert.equal(r.length, 2); assert.equal(r[0].open, 10); assert.equal(r[0].close, 12); assert.equal(r[1].date, "2026-12-31");
});
test("flat, rising and falling prices give sensible limits", () => {
  const flat = T.run({ quotes: q(Array(60).fill(100), () => ({ high: 100, low: 100, volume: 0 })) }).records.at(-1);
  assert.equal(flat.rsi, 50); assert.equal(flat.atr, 0); assert.equal(flat.adx, 0); assert.equal(flat.stochK, 50); assert.equal(flat.upper, 100); assert.equal(flat.vwap, null);
  assert.equal(T.rsi([...Array(30).keys()].map((x) => x + 1)).at(-1), 100); assert.equal(T.rsi([...Array(30).keys()].map((x) => 50 - x)).at(-1), 0);
});
test("ATR and ADX follow Wilder's recursion", () => {
  const bars = [...Array(40)].map((_, i) => ({ high: 102 + i, low: 100 + i, close: 101 + i }));
  near(T.atr(bars, 14).at(-1), 2); const d = T.adx(bars, 14);
  assert.equal(d.adx[26], null); near(d.adx[27], 100); near(d.plus.at(-1), 50); near(d.minus.at(-1), 0);
});
test("pivot levels", () => {
  const p = T.pivots({ high: 110, low: 100, close: 105 });
  assert.equal(p.classic.P, 105); assert.equal(p.classic.R1, 110); assert.equal(p.classic.S3, 90); near(p.camarilla.R4, 110.5); assert.equal(p.cpr.widthPct, 0);
});
test("splits and bonus issues are adjusted, and missing ones are noticed", () => {
  const quotes = q([1000, 1000, 500, 510]), ex = "2026-01-07";
  const bonus = T.run({ quotes, actions: [{ type: "bonus", from: 1, to: 1, exDate: ex }] });
  assert.deepEqual(bonus.records.map((x) => x.close), [500, 500, 500, 510]); assert.equal(bonus.notes.some((n) => /split/.test(n)), false);
  near(T.adjust([{ date: "2026-01-01", open: 10, high: 10, low: 10, close: 10, volume: 5 }], [{ type: "split", from: 10, to: 2, exDate: ex }])[0].volume, 25);
  assert.ok(T.run({ quotes }).notes.some((n) => /split or bonus/.test(n)));
});
test("weeks run Monday to Friday", () => {
  const w = T.resample(T.run({ quotes: q([1, 2, 3, 4, 5, 6, 7, 8]) }).records.map((r) => ({ ...r, ranged: true })), "week");
  assert.equal(w.length, 2); assert.equal(w[0].close, 7); assert.equal(w[0].open, 1); // 5 January 2026 is a Monday
});
test("supertrend flips when price breaks the line", () => {
  const up = [...Array(30)].map((_, i) => 100 + i * 2), all = [...up, ...[...Array(15)].map((_, i) => 158 - i * 5)];
  const s = T.supertrend(all.map((c) => ({ high: c + 1, low: c - 1, close: c })), 10, 3);
  assert.equal(s.up[29], true); assert.equal(s.up.at(-1), false); assert.ok(s.line[29] < 158); assert.ok(s.line.at(-1) > 88);
});
test("close-only data leaves range measures blank instead of guessing", () => {
  const r = T.run({ quotes: q([...Array(60)].map((_, i) => 100 + Math.sin(i))) });
  assert.equal(r.records.at(-1).atr, null); assert.equal(r.pivots, null); assert.ok(r.records.at(-1).rsi > 0); assert.ok(r.notes.length >= 1);
});
test("bad input is refused with a readable message", () => {
  for (const bad of [null, {}, { quotes: {} }, { quotes: [null] }, { quotes: q([0]) }, { quotes: q([NaN]) }, { quotes: [{ instrument: "SAMPLE:A", at: "2026-12-30", price: "5" }] }, { quotes: [{ instrument: "SAMPLE:A", at: "2026-12-30T10:00:00", price: 5 }] }, { quotes: q([1]), window: 1 }, { quotes: q([1]), window: 2.5 }]) assert.throws(() => T.run(bad), (e) => e.code === "INVALID_INPUT");
  const empty = T.run({ quotes: [] }); assert.equal(empty.summary.sessions, 0); assert.equal(empty.summary.close, null);
});
test("sample data: repeatable, unchanged and finite", () => {
  const copy = structuredClone(sample), a = T.run(sample); assert.deepEqual(T.run(sample), a); assert.deepEqual(sample, copy);
  assert.ok(a.records.length > 250); JSON.stringify(a, (k, v) => { if (typeof v === "number") assert.ok(Number.isFinite(v), k); return v; });
});
