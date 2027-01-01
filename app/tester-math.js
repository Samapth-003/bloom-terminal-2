/**
 * Applies a buy and a sell rule to past daily prices. Describes the past in percent per trade. There is no account and no play money.
 * A signal is read at the close, and the purchase is at the next opening price. When a day reaches both the stop and the target, the stop is taken.
 */
import { rsi, sma } from "../functions/04/index.js";
import { median } from "./shock-math.js";

export const ENTRIES = {
  above: { label: "Closes above its average", fields: [["n", "Days in the average", 50, 2, 250]] },
  below: { label: "Closes below its average", fields: [["n", "Days in the average", 50, 2, 250]] },
  high: { label: "Makes a new high", fields: [["n", "Highest in how many days", 50, 5, 250]] },
  fall: { label: "Falls sharply", fields: [["pct", "Fall, percent", 8, 1, 60], ["n", "Within how many days", 5, 1, 60]] },
  rsi: { label: "RSI drops below a level", fields: [["level", "RSI level", 30, 5, 70], ["n", "RSI days", 14, 2, 50]] },
  busy: { label: "Rises on heavy volume", fields: [["times", "Times the usual volume", 2, 1.2, 20], ["n", "Usual volume over how many days", 20, 5, 100]] },
};
/** True at each day whose close meets the rule. null while there are too few days before it. */
export function states(bars, rule) {
  const close = bars.map((b) => b.close), n = rule.n, avg = rule.type === "above" || rule.type === "below" ? sma(close, n) : null, r = rule.type === "rsi" ? rsi(close, n) : null;
  return bars.map((b, i) => {
    if (avg) return avg[i] === null || avg[i] === undefined ? null : rule.type === "above" ? b.close > avg[i] : b.close < avg[i];
    if (r) return r[i] === null || r[i] === undefined ? null : r[i] < rule.level;
    if (i < n) return null;
    if (rule.type === "fall") return 100 * (b.close / close[i - n] - 1) <= -rule.pct;
    if (rule.type === "high") { let top = 0; for (let k = i - n; k < i; k++) top = Math.max(top, bars[k].high); return b.close > top; }
    let v = 0; for (let k = i - n; k < i; k++) v += bars[k].volume ?? 0; return v > 0 && (b.volume ?? 0) >= (rule.times * v) / n && b.close > close[i - 1];
  });
}
/** From a purchase at the open of day `i`. null when the prices end before the sale. */
export function sale(bars, i, exit, cost, avg = null) {
  const paid = bars[i].open, stop = exit.stop ? paid * (1 - exit.stop / 100) : 0, target = exit.target ? paid * (1 + exit.target / 100) : Infinity, last = i + exit.days - 1;
  const done = (k, price, why) => ({ buy: i, sell: k, why, net: 100 * (price / paid - 1) - cost });
  for (let k = i; k <= last; k++) {
    const b = bars[k]; if (!b) return null;
    if (k > i && b.open <= stop) return done(k, b.open, "stop"); if (b.low <= stop) return done(k, stop, "stop");
    if (k > i && b.open >= target) return done(k, b.open, "target"); if (b.high >= target) return done(k, target, "target");
    if (avg && k < last && avg[k] && b.close < avg[k]) return bars[k + 1] ? done(k + 1, bars[k + 1].open, "average") : null;
  }
  return done(last, bars[last].close, "time");
}
const mean = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
/** One company: its trades, never two at once, and what buying on any day with the same exits gave. */
export function testOne(bars, { entry, exit, cost }) {
  const on = states(bars, entry), avg = exit.average ? sma(bars.map((b) => b.close), exit.average) : null, trades = [], any = []; let free = 0;
  for (let i = 1; i + 1 < bars.length; i++) {
    if (on[i] === null) continue;
    const s = sale(bars, i + 1, exit, cost, avg); if (!s) continue; any.push({ date: bars[i + 1].date, net: s.net });
    if (on[i] && on[i - 1] === false && i + 1 >= free) { trades.push({ ...s, bought: bars[s.buy].date, sold: bars[s.sell].date, paid: bars[s.buy].open }); free = s.sell + 1; }
  }
  return { trades, any };
}
/** Many companies together. `bars`: Map of company to its daily prices, oldest first. */
export function testRule(all, rule) {
  const trades = [], any = [], held = []; let from = null, to = null;
  for (const [instrument, bars] of all) { if (bars.length < 2) continue; const r = testOne(bars, rule); for (const t of r.trades) trades.push({ instrument, ...t }); any.push(...r.any); if (!from || bars[0].date < from) from = bars[0].date; if (!to || bars.at(-1).date > to) to = bars.at(-1).date; held.push(100 * (bars.at(-1).close / bars[0].close - 1)); }
  trades.sort((a, b) => (a.bought < b.bought ? 1 : a.bought > b.bought ? -1 : 0));
  const sorted = any.map((x) => x.date).sort(), middle = sorted[sorted.length >> 1] ?? null, tell = (t, a) => { const n = t.map((x) => x.net); return { trades: n.length, won: n.filter((x) => x > 0).length, average: mean(n), median: median(n), worst: n.length ? Math.min(...n) : null, best: n.length ? Math.max(...n) : null, any: mean(a.map((x) => x.net)) }; };
  const whole = tell(trades, any), early = tell(trades.filter((t) => t.bought < middle), any.filter((x) => x.date < middle)), late = tell(trades.filter((t) => t.bought >= middle), any.filter((x) => x.date >= middle));
  const spread = whole.trades > 1 ? Math.sqrt(trades.reduce((s, t) => s + (t.net - whole.average) ** 2, 0) / (whole.trades - 1)) : null, edge = whole.trades ? whole.average - whole.any : null, sure = spread > 0 ? edge / (spread / Math.sqrt(whole.trades)) : 0;
  const verdict = whole.trades < 30 ? "few" : edge <= 0 ? "none" : sure >= 2 && early.trades && late.trades && early.average > early.any && late.average > late.any ? "better" : "luck";
  return { from, to, middle, whole, early, late, edge, verdict, held: mean(held), trades, ends: Object.fromEntries(["stop", "target", "average", "time"].map((k) => [k, trades.filter((t) => t.why === k).length])) };
}
