import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  breakerHalt,
  inQuietHours,
  run,
  tradingDaysUntil,
} from "../../functions/21/index.js";
const example = JSON.parse(
  fs.readFileSync(new URL("../../functions/21/sample.json", import.meta.url), "utf8"),
);

const T = (time, day = "2027-01-04") => day + "T" + time + ":00+05:30";
let serial = 0;
const q = (price, time, extra = {}) => ({
  uid: "q" + ++serial,
  instrument: "NSE:X",
  at: T(time, extra.day),
  source: { name: "Test" },
  price,
  previousClose: 100,
  ...extra,
});
const rule = (conditions, extra = {}) => ({
  id: "r",
  type: "price",
  conditions,
  ...extra,
});
const above = (value, extra) => rule([{ is: "price_above", value }], extra);
// Feeds batches one after another, carrying state the way a caller would.
function play(r, batches, extra = {}) {
  let state,
    seen = [];
  return batches.map((quotes) => {
    const out = run({ rules: [r], quotes, state, seen, ...extra });
    ({ state, seen } = out);
    return out.summary.prices;
  });
}

test("example is labelled as sample data and gives each kind of alert", () => {
  assert.equal(example.sample, true);
  const r = run(example);
  assert.equal(r.summary.prices, 3);
  assert.equal(r.summary.news, 1);
  assert.ok(r.summary.reminders > 0);
  assert.equal(r.summary.unread, r.records.length);
});
test("same input, same output, and the input is untouched", () => {
  const copy = structuredClone(example);
  assert.deepEqual(run(example), run(example));
  assert.deepEqual(example, copy);
});
test("nothing repeats once state and seen are passed back", () => {
  const first = run(example);
  const again = run({ ...example, state: first.state, seen: first.seen });
  assert.equal(again.summary.unread, 0);
  assert.deepEqual(again.state, first.state);
});

test("first Bloom contract still works without rules", () => {
  const { news, events } = example;
  const r = run({ news, events, keyword: "", watch: "", seen: [] });
  assert.equal(r.summary.unread, news.length + events.length);
  assert.equal(run({ news, events, seen: r.seen }).summary.unread, 0);
  assert.equal(run({ news, events, keyword: "CHIP  DESIGN" }).summary.news, 1);
  assert.equal(run({ news, events, watch: "absent" }).records.length, 0);
  assert.throws(() => run(null));
  assert.throws(() => run({}));
  assert.throws(() => run({ news, events: [{}] }));
});
test("one ID used by two companies or two feeds stays separate", () => {
  const a = example.news[0];
  const b = { ...a, instrument: "SAMPLE:NAVRA" };
  const e = { ...example.events[0], instrument: a.instrument, uid: a.uid };
  const r = run({ news: [a, b, b], events: [e] });
  assert.equal(r.summary.unread, 3);
  const read = run({ news: [a], events: [] }).seen;
  const next = run({ news: [a, b], events: [], seen: read });
  assert.deepEqual(
    next.records.map((x) => x.instrument),
    ["SAMPLE:NAVRA"],
  );
});

test("a price alert fires on crossing, not on every tick", () => {
  assert.deepEqual(
    play(above(110), [
      [q(105, "10:00")],
      [q(111, "10:05")],
      [q(112, "10:10")],
      [q(108, "10:15")],
      [q(113, "10:20")],
    ]),
    [0, 1, 0, 0, 0],
  );
});
test("a spike between two checks is caught, and resent ticks are not", () => {
  const old = q(105, "10:00"),
    spike = q(111, "10:01"),
    back = q(104, "10:02");
  assert.deepEqual(
    play(above(110), [[old], [old, spike, back], [old, spike, back]]),
    [0, 1, 0],
  );
});
test("loading a day of history judges only the latest price", () => {
  assert.deepEqual(play(above(110), [[q(111, "10:00"), q(105, "11:00")]]), [0]);
});
test("ticks sharing one second are each read once", () => {
  const a = q(105, "10:00"),
    b = q(111, "10:00");
  assert.deepEqual(play(above(110), [[a], [a, b], [a, b]]), [0, 1, 0]);
});
test("an old page does not rewind the rule", () => {
  const a = q(111, "10:00"),
    b = q(112, "10:05");
  assert.deepEqual(play(above(110), [[a, b], [a], [a, b]]), [1, 0, 0]);
});
test("repeat: once, daily and always with a cooldown", () => {
  const batches = () => [
    [q(111, "10:00")],
    [q(105, "10:05")],
    [q(111, "10:10")],
    [q(105, "10:35")],
    [q(111, "10:40")],
    [q(105, "10:00", { day: "2027-01-05" })],
    [q(111, "10:05", { day: "2027-01-05" })],
  ];
  assert.deepEqual(
    play(above(110, { repeat: "once" }), batches()),
    [1, 0, 0, 0, 0, 0, 0],
  );
  assert.deepEqual(
    play(above(110, { repeat: "daily" }), batches()),
    [1, 0, 0, 0, 0, 0, 1],
  );
  assert.deepEqual(
    play(above(110, { repeat: "always", cooldownMinutes: 30 }), batches()),
    [1, 0, 0, 0, 1, 0, 1],
  );
});
test("day moves restart each session, price levels do not", () => {
  const batches = () => [
    [q(106, "15:00")],
    [q(106, "09:20", { day: "2027-01-05" })],
  ];
  assert.deepEqual(
    play(rule([{ is: "rise_pct", value: 5 }]), batches()),
    [1, 1],
  );
  assert.deepEqual(play(above(105), batches()), [1, 0]);
});
test("editing a rule's conditions starts it afresh", () => {
  const first = run({ rules: [above(110)], quotes: [q(105, "10:00")] });
  const next = run({
    rules: [above(104)],
    quotes: [q(105, "10:01")],
    state: first.state,
  });
  assert.equal(next.summary.prices, 1);
});
test("pausing a rule keeps its memory", () => {
  const tick = q(111, "10:00");
  const a = run({ rules: [above(110)], quotes: [tick] });
  const b = run({
    rules: [above(110, { enabled: false })],
    quotes: [tick],
    state: a.state,
  });
  const c = run({
    rules: [above(110)],
    quotes: [q(112, "10:10")],
    state: b.state,
  });
  assert.equal(b.summary.prices + c.summary.prices, 0);
});

test("exact percentage levels are not lost to rounding", () => {
  for (const [is, price] of [
    ["rise_pct", 110],
    ["fall_pct", 90],
    ["move_pct", 90],
  ])
    assert.equal(
      run({ rules: [rule([{ is, value: 10 }])], quotes: [q(price, "10:00")] })
        .summary.prices,
      1,
      is,
    );
});
test("all needs every condition, any needs one", () => {
  const c = [
    { is: "price_above", value: 105 },
    { is: "volume_above", value: 1000 },
  ];
  const quotes = [
    q(106, "10:00", { volume: 400 }),
    q(106, "10:01", { volume: 500 }),
  ];
  assert.equal(run({ rules: [rule(c)], quotes }).summary.prices, 0);
  assert.equal(
    run({ rules: [rule(c, { match: "any" })], quotes }).summary.prices,
    1,
  );
  quotes.push(q(106, "10:02", { volume: 100 }));
  assert.equal(run({ rules: [rule(c)], quotes }).summary.prices, 1);
});
test("volume counts one session and prefers the feed's running total", () => {
  const r = rule([{ is: "volume_above", value: 1000 }]);
  const old = q(100, "15:00", { day: "2027-01-01", volume: 900 });
  assert.equal(
    run({ rules: [r], quotes: [old, q(100, "10:00", { volume: 200 })] }).summary
      .prices,
    0,
  );
  assert.equal(
    run({
      rules: [r],
      quotes: [q(100, "10:00", { volume: 1, dayVolume: 5000 })],
    }).summary.prices,
    1,
  );
});
test("price bands use the exchange limit first and say when it is estimated", () => {
  const r = rule([{ is: "near_upper_band", value: 0.5 }]);
  const exact = run({
    rules: [r],
    quotes: [q(119.8, "10:00", { upperCircuit: 120 })],
  });
  assert.match(exact.records[0].message, /band of ₹120\.00/);
  const guess = run({ rules: [r], quotes: [q(120, "10:00", { bandPct: 20 })] });
  assert.match(guess.records[0].message, /at the upper price band of about/);
  const low = run({
    rules: [rule([{ is: "near_lower_band", value: 0 }])],
    quotes: [q(95, "10:00", { bandPct: 5 })],
  });
  assert.equal(low.summary.prices, 1);
});
test("missing fields are reported, never guessed", () => {
  const r = rule([{ is: "week52_high" }], { instruments: ["NSE:X", "NSE:Y"] });
  const out = run({ rules: [r], quotes: [q(100, "10:00")] });
  assert.equal(out.summary.prices, 0);
  assert.deepEqual(out.unavailable, [
    { rule: "r", instrument: "NSE:X", reason: "The price feed has no high52w" },
    { rule: "r", instrument: "NSE:Y", reason: "No price has arrived" },
  ]);
});
test("old prices are flagged only while the quotes is open", () => {
  const base = { rules: [above(500)], quotes: [q(100, "10:00")] };
  assert.deepEqual(run({ ...base, now: T("10:16") }).stale, [
    { instrument: "NSE:X", minutes: 16 },
  ]);
  assert.equal(run({ ...base, now: T("10:15") }).stale.length, 0);
  assert.equal(run({ ...base, now: T("18:00") }).stale.length, 0);
});

const story = (title, extra = {}) => ({
  uid: title,
  instrument: "NSE:X",
  at: T("10:00"),
  source: { name: "Test" },
  title,
  ...extra,
});
const hits = (fields, ...titles) =>
  run({
    rules: [{ id: "t", type: "text", ...fields }],
    news: titles.map((t) => story(t)),
  })
    .records.map((r) => r.title)
    .sort();
test("words match whole words, plurals, prefixes and Indian scripts", () => {
  assert.deepEqual(
    hits({ any: ["ITC"] }, "ITC rises", "Switch sold", "itc, again"),
    ["ITC rises", "itc, again"],
  );
  assert.deepEqual(hits({ any: ["dividend"] }, "Dividends paid"), [
    "Dividends paid",
  ]);
  assert.deepEqual(hits({ any: ["merg*"] }, "Merger plan", "Submerged"), [
    "Merger plan",
  ]);
  assert.deepEqual(hits({ any: ["लाभ"] }, "कंपनी का लाभ बढ़ा", "लाभांश घोषित"), [
    "कंपनी का लाभ बढ़ा",
  ]);
  assert.deepEqual(hits({ any: ["M&M (Auto)"] }, "M&M (Auto) sales"), [
    "M&M (Auto) sales",
  ]);
  assert.deepEqual(
    hits(
      { all: ["order", "railway"], none: ["cancel*"] },
      "Railway order won",
      "Railway order cancelled",
      "Order won",
    ),
    ["Railway order won"],
  );
});
test("a story that matches two rules alerts once", () => {
  const rules = ["a", "b"].map((id) => ({ id, type: "text", any: ["order"] }));
  assert.equal(run({ rules, news: [story("Order won")] }).summary.news, 1);
});

const meeting = (day, extra = {}) =>
  story("Results", { eventAt: T("12:00", day), kind: "Results", ...extra });
const remind = (now, day, daysBefore, extra = {}) =>
  run({
    rules: [{ id: "e", type: "event", daysBefore }],
    events: [meeting(day)],
    now: T("09:00", now),
    ...extra,
  });
test("reminders count trading days across weekends and holidays", () => {
  // Monday 25 January to Wednesday 27 January 2027 crosses Republic Day.
  assert.match(
    remind("2027-01-25", "2027-01-27", [1]).records[0].message,
    /next trading day, 27 Jan 2027/,
  );
  assert.equal(remind("2027-01-22", "2027-01-28", [2]).records.length, 0);
  assert.equal(remind("2027-01-22", "2027-01-28", [3]).records.length, 1);
});
test("a Saturday board meeting is announced before it, not after", () => {
  const r = remind("2027-01-15", "2027-01-16", [1, 0]);
  assert.match(
    r.records[0].message,
    /Tomorrow, 16 Jan 2027\. The market is closed/,
  );
  assert.match(
    remind("2027-01-16", "2027-01-16", [1, 0]).records[0].message,
    /^Today/,
  );
  assert.equal(remind("2027-01-17", "2027-01-16", [1, 0]).records.length, 0);
});
test("each reminder step fires once, and a moved date reminds again", () => {
  const first = remind("2027-01-04", "2027-01-06", [5, 1]);
  assert.equal(first.records.length, 1);
  const { seen } = first;
  assert.equal(
    remind("2027-01-04", "2027-01-06", [5, 1], { seen }).records.length,
    0,
  );
  assert.equal(
    remind("2027-01-05", "2027-01-06", [5, 1], { seen }).records.length,
    1,
  );
  assert.equal(
    remind("2027-01-04", "2027-01-07", [5, 1], { seen }).records.length,
    1,
  );
});
test("reminders need the time", () => {
  assert.throws(
    () => run({ rules: [{ id: "e", type: "event" }], events: [] }),
    /now/,
  );
});

test("circuit breaker levels follow the exchange table", () => {
  const r = { id: "b", type: "breaker", instruments: ["NSE:X"] };
  const say = (price, time) =>
    run({ rules: [r], quotes: [q(price, time)] }).records.map((x) => x.message);
  assert.equal(say(91, "10:00").length, 0);
  assert.match(say(90, "12:59")[0], /45-minute/);
  assert.match(say(110, "13:00")[0], /15-minute halt/);
  assert.match(say(90, "14:30")[0], /no halt/);
  const fifteen = (time) => say(85, time).find((m) => m.includes("15% index"));
  assert.match(fifteen("12:00"), /105-minute/);
  assert.match(fifteen("13:59"), /45-minute/);
  assert.match(fifteen("14:00"), /rest of the day/);
  assert.equal(say(80, "10:00").length, 3);
  const past = run({
    rules: [r],
    quotes: [q(85, "12:00")],
    now: T("10:00", "2027-01-05"),
  });
  assert.equal(past.records.length, 0);
});

test("bad rules and records are refused in plain words", () => {
  const quotes = [q(100, "10:00")];
  const bad = (r, re) => assert.throws(() => run({ rules: [r], quotes }), re);
  bad({ id: "r", type: "price", conditions: [] }, /at least one condition/);
  bad(above("110"), /number above zero/);
  bad(rule([{ is: "toString", value: 1 }]), /unknown condition/);
  bad(above(1, { repeat: "hourly" }), /repeat/);
  bad({ id: "r", type: "text", any: [" "] }, /empty/);
  bad({ id: "b", type: "breaker" }, /index/);
  assert.throws(
    () => run({ rules: [above(1), above(2)], quotes }),
    /share an id/,
  );
  for (const change of [
    { at: "2027-01-04T10:00:00" },
    { at: "2027-02-30T10:00:00+05:30" },
    { price: 0 },
    { price: NaN },
    { previousClose: 0 },
    { volume: -1 },
    { uid: "" },
  ])
    assert.throws(
      () => run({ rules: [above(1)], quotes: [{ ...quotes[0], ...change }] }),
      { code: "INVALID_INPUT" },
    );
});

test("reminders stop at the end of the published calendar and say so", () => {
  const r = remind("2027-12-30", "2028-01-03", [5]);
  assert.equal(r.records.length, 0);
  assert.match(r.unavailable[0].reason, /calendar ends on 31 Dec 2027/);
});
test("a holiday announced later shifts reminders and quietens stale prices", () => {
  const calendar = { holidays: ["2027-01-05"] };
  assert.match(
    remind("2027-01-04", "2027-01-06", [1], { calendar }).records[0].message,
    /next trading day/,
  );
  const old = {
    rules: [above(500)],
    quotes: [q(100, "10:00")],
    now: T("11:00", "2027-01-05"),
  };
  assert.equal(run(old).stale.length, 1);
  assert.equal(run({ ...old, calendar }).stale.length, 0);
});
test("calendar helpers", () => {
  assert.equal(tradingDaysUntil("2027-04-13", "2027-04-16"), 1);
  assert.equal(tradingDaysUntil("2027-04-13", "2027-04-12"), -1);
  assert.deepEqual(breakerHalt(15, 840), { rest: true, halt: null });
});
test("quiet hours can cross midnight", () => {
  const night = { from: "22:00", to: "07:00" };
  const at = (t) => inQuietHours(Date.parse(T(t)), night);
  assert.deepEqual(["21:59", "22:00", "06:59", "07:00"].map(at), [
    false,
    true,
    true,
    false,
  ]);
  assert.equal(inQuietHours(0, null), false);
  assert.throws(() => inQuietHours(0, { from: "25:00", to: "07:00" }));
});
test("5,000 prices and 200 rules finish quickly", () => {
  const quotes = Array.from({ length: 5000 }, (_, i) =>
    q(100 + (i % 20), "10:00", {
      instrument: "NSE:C" + (i % 500),
      at: new Date(Date.parse(T("09:15")) + i * 1000).toISOString(),
    }),
  );
  const rules = Array.from({ length: 200 }, (_, i) =>
    above(100 + (i % 30), { id: "r" + i }),
  );
  const start = performance.now();
  run({ rules, quotes });
  assert.ok(performance.now() - start < 3000);
});

test("a share's first day has no percentage move, and that is reported", () => {
  const r = run({
    rules: [rule([{ is: "rise_pct", value: 1 }])],
    quotes: [q(150, "10:00", { previousClose: undefined })],
  });
  assert.equal(r.records.length, 0);
  assert.match(r.unavailable[0].reason, /previousClose/);
  const price = run({
    rules: [above(110)],
    quotes: [q(150, "10:00", { previousClose: undefined })],
  });
  assert.equal(price.records[0].changePct, null);
});
test("a whole-day record is not added to the day's ticks", () => {
  const quotes = [
    q(100, "10:00", { volume: 600 }),
    q(100, "15:30", { volume: 900, span: "day" }),
  ];
  const r = (value) =>
    run({ rules: [rule([{ is: "volume_above", value }])], quotes }).summary
      .prices;
  assert.deepEqual([r(900), r(901)], [1, 0]);
});
test("cancelled events give no reminder", () => {
  const events = [meeting("2027-01-05", { status: "cancelled" })];
  assert.equal(
    run({ rules: [{ id: "e", type: "event" }], events, now: T("09:00") })
      .records.length,
    0,
  );
});
