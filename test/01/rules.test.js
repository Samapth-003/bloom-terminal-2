import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBatch } from "../../shared/bloom-core.js";
import { bars, importers, record, summarize } from "../../functions/01/index.js";
import { readUpstox } from "../../functions/01/sources.js";

const q = (at, price, more = {}) => ({ uid: `u-${at}`.replace("+", "_"), instrument: "NSE:INFY", at, source: { name: "Test" }, quality: "user", price, ...more });
const load = (...rows) => parseBatch(record, rows);

test("one session gives open, high, low, last, volume and change", () => {
  const s = summarize(load(q("2026-12-31T09:15:00+05:30", 100, { previousClose: 98, volume: 10 }), q("2026-12-31T10:00:00+05:30", 104, { previousClose: 98, volume: 30 }), q("2026-12-31T11:00:00+05:30", 99, { previousClose: 98, volume: 10 })))["NSE:INFY"];
  assert.deepEqual([s.open, s.high, s.low, s.last, s.volume, s.change, s.changePercent, s.vwap], [100, 104, 99, 99, 50, 1, 1.0204, 102.2]);
});
test("sessions follow the Indian date, not the UTC date", () => {
  const s = summarize(load(q("2026-12-30T23:00:00Z", 50, { volume: 5 }), q("2026-12-30T17:00:00Z", 40, { volume: 7 })))["NSE:INFY"];
  assert.equal(s.session, "2026-12-31");
  assert.equal(s.volume, 5);
});
test("a daily bar is never added to single observations", () => {
  const s = summarize(load(q("2026-12-31T10:00:00+05:30", 100, { volume: 10 }), q("2026-12-31T15:30:00+05:30", 103, { span: "day", open: 99, high: 105, low: 98, volume: 500 })))["NSE:INFY"];
  assert.deepEqual([s.volume, s.high, s.open, s.vwap], [500, 105, 99, null]);
});
test("missing values stay missing", () => {
  const s = summarize(load(q("2026-12-31T10:00:00+05:30", 100, { volume: 10 }), q("2026-12-31T10:05:00+05:30", 101)))["NSE:INFY"];
  assert.deepEqual([s.volume, s.change, s.changePercent, s.vwap], [null, null, null, null]);
});
test("impossible bars are refused", () => {
  for (const bad of [{ span: "day" }, { open: 1 }, { open: 90, high: 95, low: 80 }, { open: 100, high: 110, low: 101 }, { volume: 1.5 }, { volume: -1 }]) assert.throws(() => load(q("2026-12-31T10:00:00+05:30", 100, bad)));
});
test("bars start at 09:15 and run in time order", () => {
  const rows = load(...[["09:15", 10], ["09:19", 12], ["09:20", 11], ["10:14", 15]].map(([t, p]) => q(`2026-12-31T${t}:00+05:30`, p, { volume: 1 })));
  const five = bars(rows, { instrument: "NSE:INFY", interval: 5 });
  assert.deepEqual(five.map((b) => [b.label, b.open, b.close, b.volume]), [["09:15", 10, 12, 2], ["09:20", 11, 11, 1], ["10:10", 15, 15, 1]]);
  assert.equal(bars(rows, { instrument: "NSE:INFY", interval: 60 }).length, 1);
  assert.equal(bars(rows, { instrument: "NSE:INFY" })[0].volume, 4);
  assert.throws(() => bars(rows, { instrument: "NSE:INFY", interval: 7 }));
});
test("a bhavcopy becomes daily bars, one for each share", () => {
  const row = { TradDt: "2026-12-31", Src: "NSE", FinInstrmTp: "STK", FinInstrmId: "1", TckrSymb: "M&M", SctySrs: "EQ", OpnPric: "100.00", HghPric: "110.00", LwPric: "95.00", ClsPric: "105.00", PrvsClsgPric: "99.00", TtlTradgVol: "1200" };
  const [reader] = importers;
  assert.ok(reader.matches(Object.keys(row)));
  const { rows, note } = reader.read([{ ...row, SctySrs: "BE", ClsPric: "104.00" }, row, { ...row, SctySrs: "GS", TckrSymb: "BOND" }, { ...row, TckrSymb: "IDLE", ClsPric: "0" }]);
  assert.equal(rows.length, 1);
  assert.match(note, /^3 rows/);
  const [r] = parseBatch(record, rows);
  assert.deepEqual([r.instrument, r.price, r.volume, r.quality], ["NSE:M&M", 105, 1200, "eod"]);
  assert.equal(reader.read([{ ...row, Src: "BSE", FinInstrmId: "500520", SctySrs: "A" }]).rows[0].instrument, "BSE:500520");
});
test("Upstox quotes count only new volume and repeat safely", () => {
  const quote = (ms, last, volume) => ({ status: "success", data: { "NSE_EQ:NHPC": { ohlc: { open: 76.1, high: 77.25, low: 75.95 }, last_price: last, volume, last_trade_time: String(ms), prev_close_price: 75.8, upper_circuit_limit: 90.96, lower_circuit_limit: 60.64, year_high: 118.35, year_low: 46.6 }, "NFO_FUT:X": { last_price: 1, last_trade_time: "1" } } });
  const t = Date.parse("2026-12-31T11:00:00+05:30");
  const first = parseBatch(record, readUpstox(quote(t, 76.58999633789062, 1000)));
  assert.equal(first.length, 2);
  assert.equal(first.find((r) => r.span === "tick").price, 76.59);
  assert.deepEqual(readUpstox(quote(t, 76.59, 1000), first), []);
  const second = parseBatch(record, readUpstox(quote(t + 60000, 76.7, 1250), first));
  assert.equal(second.find((r) => r.span === "tick").volume, 250);
  const merged = [...new Map([...first, ...second].map((r) => [r.uid, r])).values()].sort((a, b) => (a.at < b.at ? 1 : -1));
  assert.deepEqual([summarize(merged)["NSE:NHPC"].volume, summarize(merged)["NSE:NHPC"].high], [1250, 77.25]);
  assert.throws(() => readUpstox({ status: "error" }), { code: "UPSTREAM_INVALID" });
});
