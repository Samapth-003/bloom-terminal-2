/**
 * Splits and bonuses. Exchange files hold the price that traded, so a 1:1 bonus looks like a fall of half.
 * Likely ones are pointed out. Older prices are corrected only after the person says what happened.
 * One entry: { instrument, date, old, new } means "old shares became new shares" on that ex-date. old === new means the move was real.
 */
import { istDate } from "../shared/bloom-core.js";
import { mode, prefs } from "./prefs.js";

const KEY = `${mode}.splits`;
export const splits = { all: () => prefs.get(KEY, []), of: (key) => splits.all().filter((s) => s.instrument === key), save: (list) => prefs.set(KEY, list) };

/** Common results of a split or bonus: [shares before, shares after]. */
const USUAL = [[1, 2], [1, 5], [1, 10], [1, 3], [1, 4], [1, 6], [2, 3], [3, 4], [4, 5], [2, 5], [10, 1], [5, 1], [2, 1]];
const nearest = (ratio) => USUAL.map(([a, b]) => ({ old: a, new: b, off: Math.abs(ratio / (a / b) - 1) })).sort((x, y) => x.off - y.off)[0];
const near = (a, b, share) => Math.abs(a / b - 1) <= share;
const gapDays = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;

/** Whole-day records of one company, oldest first, with their Indian date. */
const sessions = (rows) => { const m = new Map(); for (const r of rows) { const date = istDate(r.at); if (!m.has(date) || r.span === "day") m.set(date, r); } return [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)); };

/**
 * Days on which one company's price moved the way a split or bonus moves it.
 * `known`: the exchange file itself restated the previous close, so that day's change is already right.
 */
export function likelySplits(rows) {
  const days = sessions(rows), out = [];
  for (let i = 1; i < days.length; i++) {
    const [before, a] = days[i - 1], [date, b] = days[i]; if (gapDays(before, date) > 10) continue;
    const ratio = (b.open ?? b.price) / a.price, told = b.previousClose && gapDays(before, date) <= 5 ? b.previousClose / a.price : 1, known = told < 0.88 || told > 1.4;
    const guess = nearest(known ? told : ratio), fits = guess.off <= (known ? 0.03 : 0.12);
    if (known || ratio < 0.62 || ratio > 1.7 || (ratio <= 0.82 && near(ratio, guess.old / guess.new, 0.03))) out.push({ instrument: b.instrument, date, before: a.price, after: b.open ?? b.price, known, old: fits ? guess.old : null, new: fits ? guess.new : null });
  }
  return out;
}

/** Prices before each confirmed ex-date, scaled so that the whole history can be compared. Other companies pass through untouched. */
export function correct(rows, list = splits.all()) {
  const by = new Map(); for (const s of list) if (s.old !== s.new) (by.get(s.instrument) ?? by.set(s.instrument, []).get(s.instrument)).push(s);
  if (!by.size) return rows;
  const own = new Map(); for (const r of rows) if (by.has(r.instrument)) (own.get(r.instrument) ?? own.set(r.instrument, []).get(r.instrument)).push(r);
  const made = new Map(), fix = (v, k) => (Number.isFinite(v) ? Math.round(v * k * 10000) / 10000 : v);
  for (const [key, mine] of own) {
    const list = by.get(key), factor = (d) => list.reduce((k, s) => (d < s.date ? (k * s.old) / s.new : k), 1), close = sessions(mine).map(([d, r]) => [d, fix(r.price, factor(d))]);
    for (const r of mine) {
      const d = istDate(r.at), k = factor(d), x = { ...r, adjusted: true };
      for (const f of ["price", "open", "high", "low", "previousClose"]) if (f in x) x[f] = fix(x[f], k);
      if (Number.isFinite(x.volume)) x.volume = Math.round(x.volume / k);
      // On the ex-date itself the day before must be on the new scale too.
      const at = close.findIndex(([x]) => x === d); if (at > 0 && list.some((s) => close[at - 1][0] < s.date && s.date <= d)) x.previousClose = close[at - 1][1];
      made.set(r, x);
    }
  }
  return rows.map((r) => made.get(r) ?? r);
}
