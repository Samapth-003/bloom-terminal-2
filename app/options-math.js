/** One day of futures and options, cut down to what the options screen needs. */
import { chain, clean, futures } from "../functions/13/index.js";

export const INDEX_KEYS = ["NSE:BANKNIFTY", "NSE:NIFTY", "NSE:FINNIFTY", "NSE:MIDCPNIFTY", "NSE:NIFTYNXT50", "BSE:SENSEX", "BSE:BANKEX"];
const sum = (list, f) => list.reduce((a, x) => a + (f(x) ?? 0), 0), round = (v, d = 4) => (v === null || v === undefined || !Number.isFinite(v) ? null : Number(v.toFixed(d)));
const FIELDS = ["kind", "expiry", "strike", "price", "openInterest", "openInterestChange", "volume", "previousClose", "spot", "lot"];
export const pack = (c) => FIELDS.map((f) => c[f] ?? null);
export const unpack = (underlying, at, rows) => rows.map((r) => ({ underlying, at, ...Object.fromEntries(FIELDS.map((f, i) => [f, r[i]]).filter(([, v]) => v !== null)) }));

/** contracts of one date, as readDaily gives them, to { date, exchange, at, indices, stocks, all }. */
export function digest(contracts, exchange = "NSE") {
  const at = contracts[0].at, date = at.slice(0, 10), by = new Map();
  for (const c of contracts) (by.get(c.underlying) ?? by.set(c.underlying, []).get(c.underlying)).push(c);
  const indices = {}, stocks = {}, all = {};
  for (const [key, list] of by) {
    all[key] = list.map(pack);
    const fut = futures(list, { underlying: key }), options = list.filter((c) => c.kind !== "future" && c.expiry >= date), expiries = [...new Set(options.map((c) => c.expiry))].sort();
    if (INDEX_KEYS.includes(key) || key.startsWith("SAMPLE:")) indices[key] = expiries.slice(0, 3).map((expiry) => { const c = chain(clean(list), { underlying: key, expiry }); return { expiry, spot: c.spot, putCall: round(c.putCallOi), callOi: c.callOi, putOi: c.putOi, maxPain: c.maxPain, topCall: c.topCall, topPut: c.topPut, straddle: round(c.straddle, 2), iv: round(c.atmVolPct, 2), future: fut.rows[0]?.price ?? null, futureOi: sum(fut.rows, (r) => r.openInterest) }; });
    else {
      const calls = options.filter((c) => c.kind === "call"), puts = options.filter((c) => c.kind === "put"), callOi = sum(calls, (c) => c.openInterest), near = fut.rows[0], before = sum(fut.rows, (r) => r.openInterest) - sum(fut.rows, (r) => r.openInterestChange), up = near?.changePct ?? null, added = sum(fut.rows, (r) => r.openInterestChange);
      stocks[key] = { spot: list.find((c) => c.spot)?.spot ?? null, putCall: callOi ? round(sum(puts, (c) => c.openInterest) / callOi) : null, changePct: round(up, 2), futureOi: sum(fut.rows, (r) => r.openInterest), oiChangePct: before > 0 ? round((100 * added) / before, 2) : null, build: !up || !added ? null : up > 0 ? (added > 0 ? "New buying" : "Short covering") : added > 0 ? "New selling" : "Buyers leaving" };
    }
  }
  return { id: `${date} ${exchange}`, date, exchange, at, indices, stocks, all };
}
/** Strikes near the price where contracts were added and closed most. */
export function shifts(rows, count = 5) {
  const list = rows.flatMap((r) => ["call", "put"].map((side) => ({ strike: r.strike, side, change: r[side]?.openInterestChange ?? null, open: r[side]?.openInterest ?? null }))).filter((x) => x.change);
  return { added: list.filter((x) => x.change > 0).sort((a, b) => b.change - a.change).slice(0, count), closed: list.filter((x) => x.change < 0).sort((a, b) => a.change - b.change).slice(0, count) };
}
