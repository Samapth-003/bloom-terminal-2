/** Small pure calculations behind the market screens. */
import { istDate, percentChange, previousTradingDay, quarterRange, round, shiftQuarter } from "../shared/bloom-core.js";

export function groupBy(records, field = "instrument") {
  const map = new Map();
  for (const r of records) (map.get(r[field]) ?? map.set(r[field], []).get(r[field])).push(r);
  return map;
}
const newest = (a, b) => Date.parse(b.at) - Date.parse(a.at) || (b.span === "day") - (a.span === "day");

/** One closing value per session, oldest first. A whole-day record wins over single trades. */
export function dailyCloses(records) {
  const days = new Map();
  for (const r of [...records].sort(newest)) {
    const day = istDate(r.at), old = days.get(day);
    if (!old || (r.span === "day" && old.span !== "day")) days.set(day, r);
  }
  return [...days].map(([date, r]) => ({ date, at: Date.parse(r.at), price: r.price })).reverse();
}
/** Trades of the latest session, oldest first. */
export function intraday(records) {
  const ticks = records.filter((r) => r.span !== "day").sort(newest);
  if (!ticks.length) return [];
  const day = istDate(ticks[0].at);
  return ticks.filter((r) => istDate(r.at) === day).reverse().map((r) => ({ at: Date.parse(r.at), price: r.price }));
}
/** Latest price of one instrument with its session figures, or null. */
export function quoteOf(records) {
  if (!records?.length) return null;
  const list = [...records].sort(newest), latest = list[0], day = istDate(latest.at);
  const today = list.filter((r) => istDate(r.at) === day), whole = today.find((r) => r.span === "day");
  const used = whole ? [whole] : today;
  let high = -Infinity, low = Infinity, volume = 0, counted = false;
  for (const r of used) {
    high = Math.max(high, r.high ?? r.price); low = Math.min(low, r.low ?? r.price);
    if (Number.isFinite(r.volume)) { volume += r.volume; counted = true; }
  }
  const first = used.at(-1), withDay = used.find((r) => Number.isFinite(r.dayVolume));
  let previousClose = latest.previousClose ?? used.find((r) => r.previousClose)?.previousClose ?? null;
  if (previousClose === null) {
    // Only the session just before counts. An older close would give a misleading change.
    let before = null;
    try { before = previousTradingDay(day); } catch { /* outside the calendar */ }
    previousClose = before && (dailyCloses(list).find((d) => d.date === before)?.price ?? null);
  }
  return {
    price: latest.price, at: latest.at, quality: latest.quality, source: latest.source, previousClose,
    change: previousClose ? round(latest.price - previousClose, 2) : null, percent: percentChange(latest.price, previousClose),
    open: first.open ?? first.price, high, low, volume: withDay ? withDay.dayVolume : counted ? volume : null,
  };
}
/** Latest filing per quarter for one basis, newest first. Consolidated wins when both exist. */
export function quarterly(records, count = 6) {
  const basis = records.some((r) => r.basis === "consolidated") ? "consolidated" : records[0]?.basis;
  const map = new Map();
  for (const r of [...records].sort(newest)) if (r.basis === basis && !map.has(r.period)) map.set(r.period, r);
  const rows = [...map.values()].sort((a, b) => (a.period < b.period ? 1 : -1));
  return {
    basis: basis ?? null,
    rows: rows.slice(0, count).map((r) => {
      const yearAgo = map.get(shiftQuarter(r.period, -4));
      return {
        ...r, end: quarterRange(r.period).end,
        margin: r.revenue > 0 ? round((r.profit / r.revenue) * 100, 2) : null,
        debtEquity: Number.isFinite(r.debt) && r.equity > 0 ? round(r.debt / r.equity, 2) : null,
        growth: yearAgo ? percentChange(r.revenue, yearAgo.revenue) : null,
      };
    }),
  };
}
export const upcoming = (events, now) => events.filter((e) => Date.parse(e.eventAt) >= now - 3600000 && e.status !== "cancelled").sort((a, b) => Date.parse(a.eventAt) - Date.parse(b.eventAt));
/** One company over time, from whole-day records: how far it moved, how busy it was, and where it stands between its high and low of a year. */
export function trail(records) {
  const days = new Map(); for (const r of [...records].sort(newest)) { const d = istDate(r.at), old = days.get(d); if (!old || (r.span === "day" && old.span !== "day")) days.set(d, r); }
  const list = [...days], last = list[0]?.[1]; if (!last) return null;
  const back = (n) => (list[n] ? percentChange(last.price, list[n][1].price) : null), year = list.slice(0, 250).map(([, r]) => r), rest = year.slice(1);
  const high = Math.max(...year.map((r) => r.high ?? r.price)), low = Math.min(...year.map((r) => r.low ?? r.price)), usual = rest.slice(0, 20).map((r) => r.volume).filter(Number.isFinite);
  return {
    date: list[0][0], price: last.price, week: back(5), month: back(20), days: year.length, high, low,
    fromHigh: percentChange(last.price, high), place: high > low ? (last.price - low) / (high - low) : null,
    newHigh: rest.length >= 20 && (last.high ?? last.price) > Math.max(...rest.map((r) => r.high ?? r.price)), newLow: rest.length >= 20 && (last.low ?? last.price) < Math.min(...rest.map((r) => r.low ?? r.price)),
    busy: usual.length >= 5 && Number.isFinite(last.volume) ? last.volume / (usual.reduce((a, b) => a + b, 0) / usual.length) : null,
    moves: new Map(list.flatMap(([d, r], i) => { const before = r.previousClose ?? list[i + 1]?.[1].price; return before ? [[d, percentChange(r.price, before)]] : []; })),
  };
}
const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
/** The plain average of many companies' moves, by day. */
export function averageMoves(trails) {
  const all = new Map(); for (const t of trails) for (const [d, p] of t.moves) if (Number.isFinite(p)) (all.get(d) ?? all.set(d, []).get(d)).push(p);
  return new Map([...all].map(([d, l]) => [d, average(l)]));
}
/** How banks moved on days foreign funds bought, and on days they sold. */
export function withFlows(moves, flows) {
  const both = flows.filter((f) => f.who === "FII" && moves.has(f.date)).map((f) => ({ net: f.net, move: moves.get(f.date) })), bought = both.filter((x) => x.net > 0), sold = both.filter((x) => x.net < 0);
  return { bought: { days: bought.length, move: average(bought.map((x) => x.move)) }, sold: { days: sold.length, move: average(sold.map((x) => x.move)) } };
}
