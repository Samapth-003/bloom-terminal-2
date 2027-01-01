import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseBatch } from "../../shared/bloom-core.js";
import { record, series, shiftMonth, summarize } from "../../functions/09/index.js";
import { SOURCES, newFigures, readCpi, readGdp, readIip } from "../../functions/09/sources.js";

const v = (period, value, more = {}) => ({ uid: `${more.indicator ?? "x"}-${period}-${more.at ?? ""}`.replace(/[^\w-]/g, ""), country: "IN", at: "2026-12-14T16:00:00+05:30", source: { name: "Test" }, quality: "user", indicator: "CPI", unit: "index", period, value, ...more });
const load = (...rows) => parseBatch(record, rows);

test("figures are ordered by period, not by when they were published", () => {
  const [s] = summarize(load(v("2026-11", 110, { at: "2026-11-01T00:00:00Z" }), v("2026-10", 100)));
  assert.deepEqual([s.period, s.value, s.previousPeriod, s.change], ["2026-11", 110, "2026-10", 10]);
});
test("rates change in points and indices in percent", () => {
  const [a] = summarize(load(v("2025-11", 100), v("2026-11", 106.17)));
  assert.deepEqual([a.yearChange, a.yearChangeUnit], [6.17, "%"]);
  const [b] = summarize(load(v("2025-11", 4.3, { unit: "%" }), v("2026-11", 4, { unit: "%" })));
  assert.deepEqual([b.yearChange, b.yearChangeUnit], [-0.3, "pp"]);
});
test("different index bases stay apart", () => {
  const all = summarize(load(v("2025-11", 197, { base: "2012=100", uid: "a" }), v("2026-11", 110, { base: "2024=100", uid: "b" })));
  assert.equal(all.length, 2);
  assert.ok(all.every((s) => s.yearChange === null && s.change === null));
});
test("the latest revision is used and the old value is shown", () => {
  const [s] = series(load(v("2026-10", 6.1, { at: "2026-11-12T00:00:00Z" }), v("2026-10", 6.2, { at: "2026-12-12T00:00:00Z" })));
  assert.deepEqual([s.points.length, s.points[0].value, s.points[0].revisedFrom], [1, 6.2, 6.1]);
});
test("periods are checked", () => {
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.throws(() => load(v("2026-13", 1)));
  assert.throws(() => load(v("2026-10", 1, { frequency: "quarter" })), /last month/);
});
test("the bundled official index reproduces the published inflation rate", () => {
  const all = series(parseBatch(record, JSON.parse(readFileSync(new URL("../../functions/09/official.json", import.meta.url), "utf8"))));
  const of = (name) => all.find((s) => s.indicator === name).points;
  for (const [index, rate] of [["CPI", "Retail inflation"]]) {
    for (const p of of(rate)) assert.ok(Math.abs(of(index).find((x) => x.period === p.period).yearChange - p.value) <= 0.0151, p.period);
  }
  assert.equal(of("Policy rate").at(-1).value, 6);
  assert.ok(all.every((s) => s.points.every((p) => p.source.url && p.quality === "reported")));
});
test("answers of the ministry's data service become figures", () => {
  const row = { base_year: "2024", series: "Current", year: "2026", month: "November", state: "All India", sector: "Combined", division: "CPI (General)", group: null, class: null, item: null, index: "110.43", inflation: "6.17" };
  const food = { ...row, division: "Food and beverages", group: "Food", index: "113.89", inflation: "9.04" };
  const found = readCpi([row, { ...row, year: "2025", index: "104.01", inflation: null }, { ...row, sector: "Rural", index: "111.18" }], [food, { ...food, class: "Cereals and cereal products", inflation: "8.32" }]);
  assert.deepEqual(found.map((r) => [r.indicator, r.period, r.value]), [["CPI", "2026-11", 110.43], ["Retail inflation", "2026-11", 6.17], ["CPI", "2025-11", 104.01], ["Food inflation", "2026-11", 9.04]]);
  assert.equal(readIip([{ base_year: "2022-23", year: 2026, month: "November", type: "General", category: "General", index: "117.8" }])[0].value, 117.8);
  const q = (year, quarter, constant_price) => ({ base_year: "2022-23", indicator: "Gross Domestic Product", year, quarter, constant_price });
  assert.deepEqual(readGdp([q("2026-27", "Q2", "8138585"), q("2025-26", "Q2", "7541258"), q("2025-26", "Q4", "8880334"), q("2024-25", "Q4", "8180413")]).map((r) => [r.period, r.value]), [["2026-09", 7.9], ["2026-03", 8.6]]);
});
test("only new and revised figures are kept, and a revision replaces the old value", () => {
  const now = "2027-01-01T09:00:00Z", old = load(v("2026-10", 126.3, { indicator: "Industrial production", base: "2022-23=100", frequency: "month" }));
  const figure = (period, value) => ({ indicator: "Industrial production", unit: "index", base: "2022-23=100", frequency: "month", period, value });
  const fresh = parseBatch(record, newFigures([figure("2026-10", 127.4), figure("2026-11", 117.8)], old, now));
  assert.equal(fresh.length, 2);
  assert.equal(series([...old, ...fresh])[0].points[0].revisedFrom, 126.3);
  assert.equal(newFigures([figure("2026-10", 127.4), figure("2026-11", 117.8)], [...old, ...fresh], now).length, 0);
});
test("a changed or empty answer is an error, not silence", async () => {
  const iip = SOURCES.find((s) => s.id === "iip"), run = (text) => iip.fetch({ get: async () => text, now: "2027-01-01T09:00:00Z", records: [] });
  await assert.rejects(run('{"data":[],"statusCode":true}'), /base may have changed/);
  await assert.rejects(run("<html>"), /does not understand/);
});
