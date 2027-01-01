/* Bloom 20, entry and exit prices. Pure rules: no network, no storage, no clock. It never places an order.
   The plan is fixed and was fixed before it was tested: a buy limit half an ATR under the last close, good for 5 sessions;
   a stop 2 ATR under the entry; an exit 3 ATR over the entry; otherwise leave at the close of the 20th session after buying.
   What the model adds is a score: how plans that looked like this one turned out in the years it was tested on. */
import { need, rows, num, date, dailyBars, adjust, suspectedActions, dayOf, daysBetween, showDate } from "../../shared/lib.js";

export const PLAN = { entry: 0.5, stop: 2, exit: 3, valid: 5, hold: 20 };
export const COST = 0.0035; // taxes, exchange charges and a small allowance for slippage, both sides together
export const FULL = 251, LEAST = 30; // sessions needed for a score, and for any prices at all
export const FEATURES = ["r1", "r5", "r20", "r60", "r120", "mom", "d20", "d50", "d200", "rsi", "hi", "lo", "lv20", "lv60", "lv250", "latr", "close_pos"];
export const TIERS = ["weak", "ordinary", "ordinary", "strong"];

/* Smallest price step for shares on NSE, by price */
export const tick = (p) => (p < 250 ? 0.01 : p <= 1000 ? 0.05 : p <= 5000 ? 0.1 : p <= 10000 ? 0.5 : p <= 20000 ? 1 : 5);
export const toTick = (p, how = Math.round) => { const t = tick(p); return Number((how(Number((p / t).toFixed(6))) * t).toFixed(2)); };
export const isIndex = (key) => /^SAMPLE:MARKET$|NIFTY|SENSEX|BANKEX/i.test(key) && !/BEES|ETF/i.test(key);
export const isSample = (key) => key.startsWith("SAMPLE:");

/* Wilder's average */
function wilder(x, n) {
  const out = Array(x.length).fill(NaN);
  if (x.length < n) return out;
  let v = 0;
  for (let i = 0; i < n; i++) v += x[i] / n;
  out[n - 1] = v;
  for (let i = n; i < x.length; i++) out[i] = v += (x[i] - v) / n;
  return out;
}
const spread = (r, i, n) => { // sample deviation of the n values ending at i
  let m = 0, s = 0;
  for (let j = i - n + 1; j <= i; j++) m += r[j] / n;
  for (let j = i - n + 1; j <= i; j++) s += (r[j] - m) ** 2;
  return Math.sqrt(s / (n - 1));
};
const average = (x, i, n) => { let s = 0; for (let j = i - n + 1; j <= i; j++) s += x[j]; return s / n; };

/* Series that every day's features are read from */
export function prepare(bars) {
  const n = bars.length, c = bars.map((b) => b.close), lc = c.map(Math.log), r = lc.map((v, i) => (i ? v - lc[i - 1] : NaN));
  const tr = bars.map((b, i) => (i ? Math.max(b.high, c[i - 1]) - Math.min(b.low, c[i - 1]) : b.high - b.low));
  const up = wilder(r.slice(1).map((_, i) => Math.max(c[i + 1] - c[i], 0)), 14), down = wilder(r.slice(1).map((_, i) => Math.max(c[i] - c[i + 1], 0)), 14);
  return { bars, n, c, lc, r, atr: wilder(tr, 14), rsi: [NaN, ...up.map((u, i) => (100 * u) / (u + down[i] + 1e-12))] };
}
/* What is known at the close of day i. Nothing later is read. */
export function features(p, i) {
  if (i < FULL - 1) return null;
  const { bars, c, lc, r, atr } = p, v20 = spread(r, i, 20), v60 = spread(r, i, 60), v250 = spread(r, i, 250);
  if (!(v20 > 0 && v60 > 0 && v250 > 0 && atr[i] > 0)) return null;
  let top = -Infinity, low = Infinity;
  for (let j = i - 249; j <= i; j++) { top = Math.max(top, bars[j].high); low = Math.min(low, bars[j].low); }
  const move = (k) => (lc[i] - lc[i - k]) / (v60 * Math.sqrt(k)), gap = (k) => (c[i] / average(c, i, k) - 1) / v60 / Math.sqrt(k), b = bars[i];
  return [move(1), move(5), move(20), move(60), move(120), (lc[i - 20] - lc[i - 250]) / (v250 * Math.sqrt(230)), gap(20), gap(50), gap(200), p.rsi[i],
    c[i] / top - 1, c[i] / low - 1, Math.log(v20 + 1e-6), Math.log(v60 + 1e-6), Math.log(v250 + 1e-6), Math.log(atr[i] / c[i]), (c[i] - b.low) / Math.max(b.high - b.low, 1e-9)];
}
/* model.trees: one flat list per tree, [feature, cut, left, right] for a split or [-1, value] for a leaf */
export function score(x, model) {
  let s = 0;
  for (const t of model.trees) { let k = 0; while (t[k][0] >= 0) k = x[t[k][0]] <= t[k][1] ? t[k][2] : t[k][3]; s += t[k][1]; }
  return s;
}
export const tierOf = (s, model) => { let k = 0; while (k < 3 && s > model.cuts[k]) k++; return k; };

/* The middle 80% of where the close may be after 20 sessions */
function range(p, i, x, model) {
  const k = model.range;
  const q = x ? k.full.levels.map((z) => z * Math.exp(k.full.intercept + [12, 13, 14, 15].reduce((s, f, j) => s + x[f] * k.full.weights[j], 0))) : k.short.map((z) => z * (spread(p.r, i, 20) + 1e-6));
  return { low: p.c[i] * Math.exp(q[0]), middle: p.c[i] * Math.exp(q[1]), high: p.c[i] * Math.exp(q[2]), sessions: PLAN.hold };
}
function prices(c, atr) {
  const entry = toTick(c - PLAN.entry * atr, Math.floor), stop = toTick(entry - PLAN.stop * atr), exit = toTick(entry + PLAN.exit * atr);
  const gain = exit / entry - 1 - COST, loss = 1 - stop / entry + COST;
  return { entry, stop, exit, gainPct: gain * 100, lossPct: loss * 100, needPct: (100 * loss) / (gain + loss) };
}
/* What happened to a plan made after the close of day i. null while it is still open. When one day touches both the stop and
   the exit, the stop is counted, and a stop on the day of buying counts while an exit that day does not, because the order is unknown. */
export function outcome(p, i) {
  const { bars, c, atr, n } = p, want = c[i] - PLAN.entry * atr[i];
  let j = i + 1;
  while (j < n && j <= i + PLAN.valid && bars[j].low > want) j++;
  if (j > i + PLAN.valid) return { end: "unfilled", net: null };
  if (j >= n) return null;
  const paid = Math.min(bars[j].open, want), stop = want - PLAN.stop * atr[i], exit = want + PLAN.exit * atr[i];
  for (let k = j; k <= j + PLAN.hold; k++) {
    if (k >= n) return null;
    if (bars[k].low <= stop) return { end: "stop", net: (k > j ? Math.min(bars[k].open, stop) : stop) / paid - 1 - COST, bought: j, sold: k };
    if (k > j && bars[k].high >= exit) return { end: "exit", net: Math.max(bars[k].open, exit) / paid - 1 - COST, bought: j, sold: k };
  }
  return { end: "time", net: c[j + PLAN.hold] / paid - 1 - COST, bought: j, sold: j + PLAN.hold };
}
const tally = (list) => {
  const done = list.filter((x) => x.net !== null), share = (f) => (done.length ? (100 * done.filter(f).length) / done.length : null);
  return { plans: list.length, bought: done.length, exitPct: share((x) => x.end === "exit"), stopPct: share((x) => x.end === "stop"), timePct: share((x) => x.end === "time"), averagePct: done.length ? (100 * done.reduce((s, x) => s + x.net, 0)) / done.length : null };
};
/* Every past day gets the plan this page would have shown. Days the model learned from are left out for real companies. */
export function pastPlans(p, model, real) {
  const out = [];
  for (let i = FULL - 1; i < p.n - 1; i++) {
    if (real && p.bars[i].date <= model.learnedTo) continue;
    const x = features(p, i), o = x && outcome(p, i);
    if (o) out.push({ date: p.bars[i].date, tier: TIERS[tierOf(score(x, model), model)], ...o, bought: o.bought ? p.bars[o.bought].date : null, sold: o.sold ? p.bars[o.sold].date : null });
  }
  return out;
}

function one(instrument, bars, model, { allowed, events, now }) {
  const jump = suspectedActions(bars).at(-1), notes = [];
  // A split that was not entered would look like a crash, so only the days after it are used.
  const clean = jump ? bars.slice(bars.findIndex((b) => b.date === jump.date)) : bars, p = prepare(clean), i = p.n - 1, last = clean.at(-1);
  const row = { instrument, date: last.date, close: last.close, sessions: clean.length, state: "ready", tier: null };
  if (jump) notes.push(`The price jumped on ${showDate(jump.date)} as it would after a split or bonus. Only the days since then are used. Enter the split or bonus to use the full history.`);
  if (clean.length < LEAST) return { row: { ...row, state: "short" }, p, notes: [...notes, `At least ${LEAST} trading days are needed. This company has ${clean.length}.`] };
  const ranged = clean.slice(-20).filter((b) => b.ranged).length;
  if (ranged < 15) return { row: { ...row, state: "closes" }, p, notes: [...notes, "Daily high and low prices are needed to place the stop and the exit."] };
  const x = features(p, i);
  if (!(p.atr[i] > 0 && spread(p.r, i, 20) > 0)) return { row: { ...row, state: "still" }, p, notes: [...notes, "The price has not moved lately, so there is nothing to work from."] };
  row.range = range(p, i, x, model);
  if (now && daysBetween(last.date, now) > 5) notes.push(`These prices stop at ${showDate(last.date)}. Load newer ones before relying on them.`);
  if (isIndex(instrument)) return { row: { ...row, state: "index" }, p, notes: [...notes, "This is an index, which can't be bought directly, so only the likely range is shown."] };
  if (!allowed) return { row: { ...row, state: "withheld" }, p, notes };
  Object.assign(row, prices(last.close, p.atr[i]), { atr: p.atr[i] });
  if (row.stop <= 0) return { row: { ...row, state: "still", entry: null, stop: null, exit: null }, p, notes: [...notes, "This price moves too much for a stop to be placed above zero."] };
  if (x) { row.score = score(x, model); row.tier = TIERS[tierOf(row.score, model)]; }
  else notes.push(`The score needs ${FULL} trading days in a row. This company has ${clean.length}, so the prices below come without one.`);
  const soon = events.filter((e) => e.instrument === instrument && e.kind === "Results" && e.day >= last.date && daysBetween(last.date, e.day) <= 30).sort((a, b) => a.day.localeCompare(b.day))[0];
  if (soon) { row.resultsOn = soon.day; notes.push(`Results are due on ${showDate(soon.day)}. A share can open far past the stop after results.`); }
  return { row, p, notes };
}

/* input: { quotes, model, instrument?, actions?, events?, now?, private?, risk?, money? }
   private: true only where the person using it is the only one who sees the result. Without it, real companies get a range and no prices to buy or sell at. */
export function run(input) {
  const { quotes, model, actions = [], events = [], now = null } = input;
  need(model?.trees?.length && model.cuts?.length === 3, "The model file is missing");
  if (now !== null) date(now, "Today's date");
  const all = dailyBars(quotes), due = rows(events, "Events").filter((e) => e.eventAt).map((e) => ({ instrument: e.instrument, kind: e.kind, day: dayOf(e.eventAt, "Event date") }));
  rows(actions, "Splits and bonus");
  need(all.size, "There are no prices to work from");
  const pick = input.instrument ?? all.keys().next().value;
  need(all.has(pick), `There are no prices for ${pick}`);
  const ids = input.only === true ? [pick] : [...all.keys()], allowed = (id) => input.private === true || isSample(id), made = new Map();
  for (const id of ids) made.set(id, one(id, adjust(all.get(id), actions.filter((a) => a.instrument === id)), model, { allowed: allowed(id), events: due, now }));
  const me = made.get(pick), past = me.row.state === "ready" ? pastPlans(me.p, model, !isSample(pick)) : [];
  const summary = { ...me.row, past: { all: tally(past), strong: tally(past.filter((x) => x.tier === "strong")) } };
  if (me.row.entry && input.money > 0) {
    num(input.money, "Money available", 1, 1e12); num(input.risk ?? 1, "Share of money to risk", 0.01, 100);
    const each = me.row.entry - me.row.stop + me.row.entry * COST, limit = (input.money * (input.risk ?? 1)) / 100;
    const shares = Math.min(Math.floor(limit / each), Math.floor(input.money / me.row.entry));
    summary.size = { shares, cost: shares * me.row.entry, lossAtStop: shares * each, gainAtExit: shares * (me.row.exit - me.row.entry - me.row.entry * COST) };
  }
  const order = { strong: 0, ordinary: 1, weak: 2 };
  return { summary, records: [...made.values()].map((m) => m.row).sort((a, b) => (order[a.tier] ?? 3) - (order[b.tier] ?? 3) || (b.score ?? -9) - (a.score ?? -9)), past, bars: me.p.bars, notes: me.notes };
}
