/** What shares did around past jumps and falls of Brent. Describes the past. Pure: no network, no storage. */
const pct = (a, b) => 100 * (a / b - 1);
export const median = (list) => { if (!list.length) return null; const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Index of the last [date, value] on or before a day, or -1. */
export function upTo(s, day) { let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi) >> 1; if (s[m][0] <= day) lo = m + 1; else hi = m; } return lo - 1; }
const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;

/**
 * Days on which Brent first stood `size` percent above (or below, when negative) its level `window` readings earlier.
 * After one is found, the next may start only when that window has passed twice, so one surge is not counted many times.
 */
export function shocks(brent, size, window = 5) {
  const out = []; for (let i = window; i < brent.length; i++) { const move = pct(brent[i][1], brent[i - window][1]); if (size > 0 ? move >= size : move <= size) { out.push({ start: brent[i - window][0], date: brent[i][0], from: brent[i - window][1], to: brent[i][1], move }); i += window * 2 - 1; } }
  return out;
}
/**
 * One company around each shock. `during`: from its close at the start to its first close after the shock day, because Brent settles after Mumbai shuts.
 * `next5` and `next20`: from that close on.
 */
export function around(closes, list) {
  return list.map((s) => {
    const a = upTo(closes, s.start), b = upTo(closes, s.date) + 1; if (a < 0 || b >= closes.length || days(closes[a][0], s.start) > 6 || days(s.date, closes[b][0]) > 6) return null;
    const base = closes[b][1], on = (k) => (b + k < closes.length ? pct(closes[b + k][1], base) : null);
    return { shock: s.date, during: pct(base, closes[a][1]), next5: on(5), next20: on(20) };
  }).filter(Boolean);
}
/** Middle results for one company, with its ordinary moves over the same lengths of time. */
export function summary(closes, list) {
  const r = around(closes, list), col = (k) => r.map((x) => x[k]).filter((x) => x !== null), usual = (k) => { const m = []; for (let i = 0; i + k < closes.length; i++) m.push(pct(closes[i + k][1], closes[i][1])); return median(m); };
  const during = col("during");
  return { events: r.length, during: median(during), fell: during.filter((x) => x < 0).length, worst: during.length ? Math.min(...during) : null, best: during.length ? Math.max(...during) : null, next5: median(col("next5")), next20: median(col("next20")), usual: usual(6), each: r };
}
