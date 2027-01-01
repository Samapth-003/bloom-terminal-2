import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { run, prepare, features, score, outcome, tierOf, toTick, isIndex, PLAN, COST, FULL, TIERS } from "../../functions/20/index.js";
import { isPrivatePlace } from "../../functions/20/place.js";
const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const model = read("../../functions/20/model.json"), sample = read("../../functions/20/sample.json"), parity = read("./parity.json");
const quote = (instrument, b) => ({ instrument, at: b.date + "T15:30:00+05:30", open: b.open, high: b.high, low: b.low, price: b.close, span: "day" });
const real = parity.bars.map((b) => quote("NSE:SBIN", b)), fake = parity.bars.map((b) => quote("SAMPLE:TRIVA", b));
const near = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t, `${m}: ${a} and ${b}`);

test("features, score and results match the program that trained the model", () => {
  const p = prepare(parity.bars); let n = 0;
  for (const r of parity.rows) {
    const x = features(p, r.i); r.f.forEach((v, k) => near(x[k], v, 1e-6 * Math.max(1, Math.abs(v)), `day ${r.i}, feature ${k}`));
    near(score(x, model), r.score, 2e-6, "score");
    const o = outcome(p, r.i);
    if (r.fill === null) continue;
    n++; assert.equal(o.end === "unfilled", r.fill === 0);
    if (r.fill) { near(o.net, r.net, 1e-9, "result"); assert.equal(o.end, { 1: "exit", "-1": "stop", 0: "time" }[r.out]); }
  }
  assert.ok(n > 10);
});
test("nothing after the day of the plan changes the plan", () => {
  const cut = fake.slice(0, 380), a = run({ quotes: cut, model }).summary, wild = fake.slice(380).map((q) => ({ ...q, open: 900, high: 950, low: 800, price: 905 }));
  const p = prepare(parity.bars), x = features(p, 379);
  assert.equal(a.score, score(x, model));
  assert.notEqual(run({ quotes: [...cut, ...wild], model }).summary.entry, a.entry);
});
test("the plan is in order and on the price grid", () => {
  for (const r of run({ ...sample, model }).records.filter((r) => r.entry)) {
    assert.ok(r.stop < r.entry && r.entry < r.exit && r.entry <= r.close);
    for (const v of [r.stop, r.entry, r.exit]) near(v, toTick(v), 1e-9, "tick");
    near((r.entry - r.stop) / r.atr, PLAN.stop, 0.02, "stop"); near((r.exit - r.entry) / r.atr, PLAN.exit, 0.02, "exit");
    assert.ok(r.range.low < r.range.middle && r.range.middle < r.range.high && r.needPct > 40 && r.needPct < 60);
  }
  assert.deepEqual([toTick(123.456), toTick(612.33), toTick(3333.33), toTick(7777.2), toTick(15000.4), toTick(25002)], [123.46, 612.35, 3333.3, 7777, 15000, 25000]);
});
test("a real company gets no prices to trade at unless the place is private", () => {
  const open = run({ quotes: real, model }), mine = run({ quotes: real, model, private: true });
  const text = JSON.stringify([open.records, open.summary]);
  for (const k of ["entry", "exit", "stop", "score", "atr"]) assert.ok(!text.includes(`"${k}"`), k);
  assert.equal(open.summary.state, "withheld"); assert.ok(open.summary.range.low > 0); assert.equal(open.past.length, 0);
  assert.ok(mine.summary.entry > 0);
  for (const v of ["yes", 1, null]) assert.equal(run({ quotes: real, model, private: v }).summary.state, "withheld");
  for (const h of ["localhost", "127.0.0.1", "192.168.1.5", "10.0.0.2", "172.20.1.1", "[::1]", "asus.local"]) assert.ok(isPrivatePlace(h), h);
  for (const h of ["samapth-003.github.io", "", undefined, "172.32.0.1", "localhost.evil.com", "192.168.1.5.nip.io", "8.8.8.8"]) assert.ok(!isPrivatePlace(h), String(h));
});
test("days the model learned from never count as its record", () => {
  const moved = parity.bars.map((b, i) => ({ ...b, date: new Date(Date.parse("2025-07-01") + i * 86400000).toISOString().slice(0, 10) }));
  const r = run({ quotes: moved.map((b) => quote("NSE:SBIN", b)), model, private: true });
  assert.ok(r.past.length > 20 && r.past.every((x) => x.date > model.learnedTo));
});
test("short, flat, jumped, close-only and index histories are explained, not guessed", () => {
  const s = (q, more) => run({ quotes: q, model, ...more });
  assert.equal(s(fake.slice(0, 20)).summary.state, "short");
  const some = s(fake.slice(0, 100)); assert.ok(some.summary.entry > 0 && some.summary.tier === null && some.notes.some((n) => n.includes(String(FULL))));
  assert.equal(s(fake.slice(0, 300).map((q) => ({ ...q, open: 50, high: 50, low: 50, price: 50 }))).summary.state, "still");
  assert.equal(s(fake.map(({ open, high, low, ...q }) => q)).summary.state, "closes");
  const split = fake.map((q, i) => (i < 300 ? q : { ...q, open: q.open / 5, high: q.high / 5, low: q.low / 5, price: q.price / 5 }));
  const raw = s(split); assert.ok(raw.notes.some((n) => n.includes("split or bonus"))); assert.equal(raw.summary.sessions, 120);
  const fixed = s(split, { actions: [{ instrument: "SAMPLE:TRIVA", type: "split", from: 10, to: 2, exDate: parity.bars[300].date }] }); assert.equal(fixed.summary.sessions, 420);
  assert.equal(s(fake.map((q) => ({ ...q, instrument: "NSE:NIFTY BANK" })), { private: true }).summary.state, "index");
  assert.ok(isIndex("BSE:SENSEX") && !isIndex("NSE:NIFTYBEES") && !isIndex("NSE:SBIN"));
});
test("size never loses more than the chosen share at the stop, or costs more than the money", () => {
  for (const risk of [0.5, 1, 5, 50]) { const u = run({ quotes: fake, model, money: 100000, risk }).summary.size; assert.ok(u.lossAtStop <= 1000 * risk + 1e-6 && u.cost <= 100000 && Number.isInteger(u.shares)); }
  assert.ok(COST > 0.0022 && COST < 0.006);
});
test("results dates warn, bad input is refused, and the input is left alone", () => {
  const last = parity.bars.at(-1).date, due = new Date(Date.parse(last) + 6 * 86400000).toISOString().slice(0, 10), before = JSON.stringify(fake);
  const r = run({ quotes: fake, model, events: [{ instrument: "SAMPLE:TRIVA", kind: "Results", eventAt: due + "T16:00:00+05:30" }] });
  assert.equal(r.summary.resultsOn, due); assert.equal(JSON.stringify(fake), before);
  for (const bad of [{}, { quotes: [] }, { quotes: fake, instrument: "NSE:NONE" }, { quotes: fake, now: "today" }]) assert.throws(() => run({ model, ...bad }), { code: "INVALID_INPUT" });
  assert.equal(TIERS.length, 4); assert.equal(tierOf(1, model), 3); assert.equal(tierOf(-1, model), 0);
});
