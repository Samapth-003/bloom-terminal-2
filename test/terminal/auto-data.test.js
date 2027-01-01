import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as R from "../../tools/collect/read.mjs";
import * as M from "../../app/auto-math.js";
const release = (f) => JSON.parse(readFileSync(new URL(`fixtures/${f}.json`, import.meta.url), "utf8"));
const auto = (f) => JSON.parse(readFileSync(new URL(`../../data/auto/${f}`, import.meta.url), "utf8"));
test("a bond auction is read from the Reserve Bank's release", () => {
  const [a, b] = R.readAuction(release("bond-auction").body);
  assert.deepEqual([a.name, a.coupon, a.price, a.yieldPct], ["7.06% GS 2041", 7.06, 96.12, 7.5016]); assert.deepEqual([b.name, b.yieldPct], ["7.43% GS 2076", 7.905]);
});
test("treasury bills and state bonds", () => {
  assert.equal(R.readAuction(release("bill-auction").body).find((x) => x.days === 91).yieldPct, 6.1077);
  const s = R.readStates(release("state-auction").body, "2026-12-29"); assert.equal(s.length, 14);
  assert.deepEqual(s[0], { name: "7.95% DELHI SGS 2035", coupon: 7.95, maturity: "2035-12-02", yieldPct: 7.9801, fresh: false }); assert.equal(s[2].coupon, s[2].yieldPct, "a new bond pays its auction yield");
});
test("releases from before 2020 are read too", () => {
  const [a] = R.readAuction(release("bill-auction-2019").body, release("bill-auction-2019").title); assert.deepEqual([a.days, a.yieldPct], [91, 6.6462]);
  const list = R.readAuction(release("bond-auction-2018").body, "", "2018-08-16"); assert.deepEqual(list.map((x) => [x.name, x.price, x.yieldPct]), [["6.65% GS 2020", 98.54, 7.6077], ["7.59% GS 2026", 97.2, 8.0985], ["6.57% GS 2033", 86.01, 8.1888], ["8.13% GS 2045", 99.33, 8.1904]], "the floating rate bond between them must not shift the figures");
});
test("a price and a yield from different bonds are noticed", () => { assert.ok(R.agrees(7.06, 96.12, 7.5016, 14.6)); assert.ok(!R.agrees(5.77, 96.1, 5.0921, 9.8)); });
test("weekly reserves and bank lending", () => assert.deepEqual(R.readWeekly(release("weekly").body), { reserves: { date: "2026-12-25", value: 702.429 }, deposits: { date: "2026-12-15", value: 16.2 }, credit: { date: "2026-12-15", value: 19.5 } }));
test("only bonds sold lately and still running are listed", () => {
  const list = M.bondList({ bills: [["2026-12-23", 6.1, null, null]], auctions: [["2026-12-18", "A", 7, 99, 7.1], ["2026-01-02", "B", 7, 99, 7.1], ["2026-12-18", "no end date", 7, 99, 7.1]], maturities: { A: "2036-01-01", B: "2036-01-01" }, states: { bonds: [] } }, "2027-01-01");
  assert.deepEqual(list.map((b) => [b.name, b.maturity]), [["A", "2036-01-01"], ["Treasury bill, 91 days", "2027-03-25"]]);
});
test("gold in rupees for 10 grams, with duty", () => {
  const cur = { rows: [["2026-11-02", 90], ["2026-11-03", 92]] }, com = { gold: [["2026-11-01", 3110.34768]] };
  assert.equal(M.inRupees(com, cur).gold[0][1], 91000); assert.equal(M.inRupees(com, cur, 10).gold[0][1], 100100);
});
test("each year is averaged, compared and ranked", () => {
  const points = [2022, 2023, 2024].flatMap((y, i) => Array.from({ length: 12 }, (_, m) => [`${y}-${String(m + 1).padStart(2, "0")}`, 100 * 1.1 ** i])), s = M.study({ points, rate: false }, "2025-02-01");
  assert.deepEqual(s.years.map((y) => y.change?.toFixed(1) ?? null), [null, "10.0", "10.0"]); assert.equal(s.top.year, "2024"); assert.equal(s.run, 2);
});
test("moving together and opposite", () => {
  const x = Array.from({ length: 80 }, (_, i) => [`${2018 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`, 5 + Math.sin(i * 1.7)]);
  assert.ok(M.together({ points: x, rate: true }, { points: x, rate: true }).r > 0.999); assert.ok(M.together({ points: x, rate: true }, { points: x.map(([d, v]) => [d, -v]), rate: true }).r < -0.999);
});
test("what was collected is whole and fits the screens", async () => {
  const today = new Date().toISOString().slice(0, 10), b = auto("bonds.json");
  for (const [d, name, coupon, price, y] of b.auctions) assert.ok(/^\d{4}-\d\d-\d\d$/.test(d) && name && coupon >= 0 && (price === null || (price > 40 && price < 200)) && y > 2 && y < 12 && (price === null || price === 100 || R.agrees(coupon, price, y, +/(20\d\d)$/.exec(name)[1] + 0.5 - (+d.slice(0, 4) + (+d.slice(5, 7) - 0.5) / 12))), `${d} ${name}`);
  for (const r of b.bills) for (const y of r.slice(1)) assert.ok(y === null || (y > 2 && y < 12), r.join());
  for (const s of b.states.bonds) assert.ok(s.yieldPct > 3 && s.yieldPct < 12 && s.maturity > s.on, s.name);
  for (const [id, rows] of [["02", auto("news.json")], ["17", auto("events.json")], ["09", M.economyRecords(auto("economy.json"), b, `${today}T00:00:00.000Z`)]]) { const { record } = await import(`../../functions/${id}/index.js`); assert.ok(rows.length); for (const r of rows) record.parse(r); }
});
