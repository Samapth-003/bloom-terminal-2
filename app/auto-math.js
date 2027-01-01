/** Turns the collected figures into what the screens read, and studies them year by year. Pure, so it can be tested without a page. */
import { nextTradingDay } from "../shared/bloom-core.js";
import { DUTY } from "../functions/15/rules.js";

const DAY = 86400000, OUNCE = 31.1034768, RBI = { name: "Reserve Bank of India", url: "https://www.rbi.org.in/" };
const plus = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10), gap = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY;

/** Bonds and bills sold lately, each at the yield of its newest auction. Older sales would bend the yield curve, so they stay out. States sell dozens of bonds a month: those of the newest sale stand for them. */
export function bondList({ bills = [], auctions = [], maturities = {}, states = {} }, today, within = 120) {
  const out = new Map(), recent = (d) => gap(d, today) <= within;
  for (const [on, name, coupon, , yieldPct] of auctions) { const maturity = maturities[name]; if (recent(on) && maturity > today) out.set(name, { name, type: "gsec", coupon, maturity, yieldPct, yieldDate: on }); }
  for (const [i, days] of [[1, 91], [2, 182], [3, 364]]) { const r = bills.findLast((x) => x[i] !== null); if (!r || !recent(r[0])) continue; let paid = r[0]; try { paid = nextTradingDay(r[0]); } catch { paid = plus(r[0], 1); } const maturity = plus(paid, days); if (maturity > plus(today, 5)) out.set(`bill${days}`, { name: `Treasury bill, ${days} days`, type: "tbill", coupon: 0, maturity, yieldPct: r[i], yieldDate: r[0] }); }
  for (const b of states.bonds ?? []) if (b.on === states.date && recent(b.on) && b.maturity > today) out.set(b.name, { name: b.name, type: "sdl", coupon: b.coupon, maturity: b.maturity, yieldPct: b.yieldPct, yieldDate: b.on });
  return [...out.values()];
}
/** One figure a month: the average of what the auctions gave. Bonds with 9 to 11 years left stand for ten years. */
export function yields({ bills = [], auctions = [], maturities = {} }) {
  const month = (rows) => { const by = new Map(); for (const [d, v] of rows) (by.get(d.slice(0, 7)) ?? by.set(d.slice(0, 7), []).get(d.slice(0, 7))).push(v); return [...by].map(([m, v]) => [m, +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(3)]); };
  const left = ([d, name]) => (maturities[name] ? gap(d, maturities[name]) / 365.25 : +/(\d{4})$/.exec(name)?.[1] + 0.5 - (+d.slice(0, 4) + (+d.slice(5, 7) - 0.5) / 12));
  return { ten: month(auctions.filter((r) => / GS \d{4}$/.test(r[1]) && left(r) >= 8.75 && left(r) <= 11.25).map((r) => [r[0], r[4]])), bill: month(bills.filter((r) => r[1] !== null).map((r) => [r[0], r[1]])), year: month(bills.filter((r) => r[3] !== null).map((r) => [r[0], r[3]])) };
}
/** Collected figures as records of the Economy function. */
export function economyRecords(economy, bonds, seenAt) {
  const out = [...(economy?.records ?? [])], y = yields(bonds ?? {});
  const list = [...(economy?.series ?? []).map((s) => [s.key, s.indicator, s.unit, s.base, s.source, s.points, s.readAt]), ["ten", "10-year government bond yield", "%", null, RBI, y.ten, seenAt], ["bill", "91-day treasury bill yield", "%", null, RBI, y.bill, seenAt]];
  for (const [key, indicator, unit, base, source, points, at] of list) for (const [period, value] of points) out.push({ uid: `auto-${key}-${period}`, country: "IN", at, source, quality: "reported", indicator, unit, period, value, frequency: "month", ...(base ? { base } : {}) });
  return out;
}
const PAIR = [["USDINR", 1], ["EURINR", 2], ["GBPINR", 3], ["JPYINR", 4]];
/** Rupee rates by day. The last five years are enough for the screen. */
export const rateQuotes = ({ rows = [] } = {}, days = 1300) => rows.slice(-days).flatMap((r) => PAIR.map(([p, i]) => ({ instrument: `FX:${p}`, at: `${r[0]}T19:45:00+05:30`, price: r[i], span: "day" })));
/** The dollar rate on a day, or the last one before it. */
export function dollar({ rows = [] } = {}) {
  return (d) => { let lo = 0, hi = rows.length - 1; if (hi < 0 || rows[0][0] > d) return null; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (rows[m][0] <= d) lo = m; else hi = m - 1; } return rows[lo][1]; };
}
/** The average dollar rate of a month, for prices that are monthly averages. */
function monthly({ rows = [] } = {}) { const by = new Map(); for (const r of rows) { const m = r[0].slice(0, 7), x = by.get(m) ?? by.set(m, [0, 0]).get(m); x[0] += r[1]; x[1]++; } return (d) => { const x = by.get(d.slice(0, 7)); return x ? x[0] / x[1] : null; }; }
/** World prices in the rupees and weights India quotes. `duty` in percent is added to gold and silver. */
export function inRupees(commodities = {}, currencies, duty = 0) {
  const avg = monthly(currencies), on = dollar(currencies), turn = (rows = [], unit, rate) => rows.map(([d, p]) => [d, p, rate(d)]).filter((r) => r[2]).map(([d, p, r]) => [d, +(p * unit * r).toFixed(2)]);
  return { gold: turn(commodities.gold, (10 / OUNCE) * (1 + duty / 100), avg), silver: turn(commodities.silver, (1000 / OUNCE) * (1 + duty / 100), avg), wti: turn(commodities.wti, 1, on), gas: turn(commodities.gas, 1, on), brent: turn(commodities.brent, 1, on) };
}
export const dutyOn = (today) => DUTY.findLast((x) => x.from <= today)?.pct ?? 0;
/** Prices for the Commodities function. WORLD marks them as world prices and not those of an Indian exchange. */
export function commodityQuotes(commodities, currencies, today, days = 1300) {
  const r = inRupees(commodities, currencies, dutyOn(today)), end = (d) => `${plus(`${new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 1)).toISOString().slice(0, 10)}`, -1)}`;
  const q = (code, rows, day = (d) => d) => rows.slice(-days).map(([d, price]) => ({ instrument: `WORLD:${code}`, at: `${day(d)}T23:30:00+05:30`, price, span: "day" }));
  return [...q("GOLD", r.gold, end), ...q("SILVER", r.silver, end), ...q("CRUDEOIL", r.wti), ...q("NATURALGAS", r.gas)];
}

/* ---- year by year ---- */
/** points: [[day or month, value]], oldest first. One row for each calendar year, newest last. */
export function byYear(points, { rate = false } = {}) {
  const by = new Map(); for (const [d, v] of points) if (Number.isFinite(v)) (by.get(d.slice(0, 4)) ?? by.set(d.slice(0, 4), []).get(d.slice(0, 4))).push([d, v]);
  let before = null; const out = [];
  for (const [year, list] of [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const v = list.map((x) => x[1]), average = v.reduce((a, b) => a + b, 0) / v.length, months = new Set(list.map((x) => x[0].slice(0, 7))).size, end = v.at(-1), near = before && +before.year === +year - 1 ? before : null;
    out.push({ year, average, low: Math.min(...v), high: Math.max(...v), end, last: list.at(-1)[0], months, change: near ? (rate ? average - near.average : 100 * (average / near.average - 1)) : null }); before = out.at(-1);
  }
  return out;
}
const correlation = (a, b) => { const n = a.length, ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n; let p = 0, x = 0, y = 0; for (let i = 0; i < n; i++) { p += (a[i] - ma) * (b[i] - mb); x += (a[i] - ma) ** 2; y += (b[i] - mb) ** 2; } return x && y ? p / Math.sqrt(x * y) : null; };
/** How two lists moved together, from quarter to quarter. Between -1 and 1, with the number of quarters. */
export function together(a, b, least = 16) {
  const quarter = (s) => { const by = new Map(); for (const [d, v] of s.points) { const k = +d.slice(0, 4) * 4 + Math.floor((+d.slice(5, 7) - 1) / 3), x = by.get(k) ?? by.set(k, [0, 0]).get(k); x[0] += v; x[1]++; } return new Map([...by].map(([k, [t, n]]) => [k, t / n])); };
  const qa = quarter(a), qb = quarter(b), xa = [], xb = [], move = (m, k, rate) => (m.has(k) && m.has(k - 1) ? (rate ? m.get(k) - m.get(k - 1) : m.get(k) / m.get(k - 1) - 1) : null);
  for (const k of qa.keys()) { const x = move(qa, k, a.rate), y = move(qb, k, b.rate); if (x !== null && y !== null) { xa.push(x); xb.push(y); } }
  return xa.length < least ? null : { r: correlation(xa, xb), quarters: xa.length };
}
/** What stands out in one list. Words and figures are kept apart so that they can be shown in either language. */
export function study(s, today) {
  const years = byYear(s.points, s), now = s.points.at(-1); if (!now || years.length < 2) return null;
  const whole = years.filter((y) => y.months >= 10 || (s.points.length < years.length * 10 && y.year < today.slice(0, 4))), pool = whole.length > 1 ? whole : years, at = s.points.map((p) => p[1]), below = at.filter((v) => v < now[1]).length / at.length;
  const top = pool.reduce((a, b) => (b.average > a.average ? b : a)), bottom = pool.reduce((a, b) => (b.average < a.average ? b : a)), last = pool.at(-1); let run = 0;
  for (let i = pool.length - 1; i > 0; i--) { const d = Math.sign(pool[i].average - pool[i - 1].average); if (!d || (run && Math.sign(run) !== d)) break; run += d; }
  const first = pool[0], span = +last.year - +first.year, pace = !s.rate && span >= 3 && first.average > 0 ? 100 * ((last.average / first.average) ** (1 / span) - 1) : null;
  return { years, top, bottom, last, run, below, now: { day: now[0], value: now[1] }, pace, span, first };
}
