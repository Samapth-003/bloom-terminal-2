/* Bloom 13, derivatives analysis. Pure rules: no network, no storage, no clock. Prices are rupees per unit, open interest and volume are units (not lots).
   Options are valued on the forward price (Black 1976), which fits European options on Indian indices and shares and needs no dividend guess. */
import { need, rows, num, positive, text, date, addDays, addMonths, daysBetween, weekday, dayOf, time, normCdf, normPdf, solve, inForce } from "../../shared/lib.js";
import { isTradingDay, previousTradingDay } from "../../shared/bloom-core.js";
import { charges, exerciseTax } from "../../shared/charges.js";
import { INDICES, closeOf, RATE_PCT } from "./rules.js";

const YEAR = 365 * 864e5, sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
/* ---- one option ---- */
export const yearsTo = (at, expiry, underlying = null) => Math.max(0, (Date.parse(date(expiry, "Expiry") + closeOf(underlying, expiry)) - time(at)) / YEAR);
/* Value and sensitivities. Theta is for one calendar day, vega and rho for one percentage point. */
export function option({ type, forward, strike, years, volPct, ratePct = RATE_PCT, spot = null }) {
  need(type === "call" || type === "put", "An option is a call or a put"); positive(forward, "Forward price"); positive(strike, "Strike"); num(years, "Time left", 0); num(volPct, "Volatility", 0, 1000); num(ratePct, "Interest rate", -20, 100);
  const r = ratePct / 100, v = volPct / 100, df = Math.exp(-r * years), s = type === "call" ? 1 : -1, root = v * Math.sqrt(years), link = spot ? forward / spot : Math.exp(r * years);
  if (root < 1e-9) { const inside = s * (forward - strike) > 0; return { price: df * Math.max(0, s * (forward - strike)), delta: inside ? s * df * link : 0, gamma: 0, theta: 0, vega: 0, rho: 0, chancePct: inside ? 100 : 0 }; }
  const d1 = Math.log(forward / strike) / root + root / 2, d2 = d1 - root, price = df * s * (forward * normCdf(s * d1) - strike * normCdf(s * d2)), carry = Math.log(link) / years;
  return { price, delta: s * df * normCdf(s * d1) * link, gamma: (df * normPdf(d1) * link * link) / (forward * root), theta: (-(df * forward * normPdf(d1) * v) / (2 * Math.sqrt(years)) + r * price - s * df * carry * forward * normCdf(s * d1)) / 365, vega: (df * forward * normPdf(d1) * Math.sqrt(years)) / 100, rho: (s * strike * years * df * normCdf(s * d2)) / 100, chancePct: 100 * normCdf(s * d2) };
}
/* The volatility that explains a price. Null when the price is below the option's floor or there is no time left. */
export function impliedVol({ type, forward, strike, years, price, ratePct = RATE_PCT }) {
  positive(forward, "Forward price"); positive(strike, "Strike"); if (!(price > 0) || !(years > 0)) return null; const df = Math.exp((-ratePct / 100) * years), floor = df * Math.max(0, type === "call" ? forward - strike : strike - forward), cap = df * (type === "call" ? forward : strike); if (price <= floor + 1e-9 || price >= cap) return null;
  return solve((v) => option({ type, forward, strike, years, volPct: v, ratePct }).price - price, 0.01, 1000);
}

/* ---- expiry days and lot sizes ---- */
const settle = (d) => (isTradingDay(d) ? d : previousTradingDay(d));
const lastOf = (d, day) => { const end = addDays(addMonths(d.slice(0, 7) + "-01", 1), -1); return addDays(end, -((weekday(end) - day + 7) % 7)); };
/* The next expiries of an index, moved to the previous trading day on a holiday. */
export function expiries(index, from, count = 8) {
  const x = INDICES[index]; need(x, `${index} is not an index on record`); const out = new Map(); let d = date(from);
  try { for (let week = addDays(d, (x.day - weekday(d) + 7) % 7), i = 0; i < 60 && out.size < count; i++, week = addDays(week, 7)) { const month = week === lastOf(week, x.day); if (!x.weekly && !month) continue; const on = settle(week); if (on >= d) out.set(on, { date: on, monthly: month, moved: on !== week, lot: inForce(x.lots, on, "lot size").lot }); } } catch (e) { if (e.code !== "OUT_OF_RANGE") throw e; }
  return [...out.values()];
}
export const lotFor = (index, expiry) => (INDICES[index] && expiry >= INDICES[index].lots[0].from ? inForce(INDICES[index].lots, expiry).lot : null);

/* ---- contracts ---- */
const KINDS = ["call", "put", "future"];
export function clean(list) {
  return rows(list, "contracts").map((c, i) => { const at = `Contract ${i + 1}`; need(KINDS.includes(c.kind), `${at}: the kind must be call, put or future`); const o = { underlying: text(c.underlying, `${at}: underlying`), kind: c.kind, expiry: date(c.expiry, `${at}: expiry`), strike: c.kind === "future" ? null : positive(c.strike, `${at}: strike`), at: text(c.at, `${at}: time`), price: num(c.price ?? 0, `${at}: price`, 0) };
    time(o.at, at); for (const k of ["openInterest", "volume"]) o[k] = c[k] === undefined || c[k] === null ? null : num(c[k], `${at}: ${k}`, 0); o.openInterestChange = c.openInterestChange ?? null; for (const k of ["spot", "previousClose", "lot"]) o[k] = c[k] > 0 ? c[k] : null; return o; });
}
const newest = (list) => { const m = new Map(); for (const c of list) { const k = `${c.expiry}|${c.kind}|${c.strike}`, p = m.get(k); if (!p || time(c.at) >= time(p.at)) m.set(k, c); } return [...m.values()]; };
/* One expiry: every strike with implied volatility and delta, plus the usual summaries. */
export function chain(contracts, { underlying, expiry, spot = null, ratePct = RATE_PCT }) {
  const mine = newest(contracts.filter((c) => c.underlying === underlying && c.expiry === expiry)), at = mine.map((c) => c.at).sort((a, b) => time(a) - time(b)).at(-1); need(at, "There are no contracts for this expiry"); const day = dayOf(at), fresh = mine.filter((c) => dayOf(c.at) === day), years = yearsTo(at, expiry, underlying), options = fresh.filter((c) => c.kind !== "future"), strikes = [...new Set(options.map((c) => c.strike))].sort((a, b) => a - b), by = (k, s) => options.find((c) => c.kind === k && c.strike === s) ?? null, S = spot ?? fresh.find((c) => c.spot)?.spot ?? null, fut = fresh.find((c) => c.kind === "future" && c.price > 0);
  const both = strikes.map((s) => ({ s, c: by("call", s), p: by("put", s) })).filter((x) => x.c?.price > 0 && x.p?.price > 0), mid = both.length ? both.reduce((a, b) => (Math.abs(b.c.price - b.p.price) < Math.abs(a.c.price - a.p.price) ? b : a)) : null, parity = mid ? mid.s + (mid.c.price - mid.p.price) * Math.exp((ratePct / 100) * years) : null, forward = parity ?? fut?.price ?? (S ? S * Math.exp((ratePct / 100) * years) : null);
  const read = (c) => { if (!c) return null; const iv = forward && c.price > 0 ? impliedVol({ type: c.kind, forward, strike: c.strike, years, price: c.price, ratePct }) : null, g = iv !== null ? option({ type: c.kind, forward, strike: c.strike, years, volPct: iv, ratePct, spot: S }) : null; return { price: c.price || null, openInterest: c.openInterest, openInterestChange: c.openInterestChange, volume: c.volume, iv, delta: g?.delta ?? null, theta: g?.theta ?? null, vega: g?.vega ?? null }; };
  const list = strikes.map((strike) => ({ strike, call: read(by("call", strike)), put: read(by("put", strike)) })), total = (k, f) => { const v = options.filter((c) => c.kind === k && c[f] !== null); return v.length ? sum(v, (c) => c[f]) : null; }, oi = [total("call", "openInterest"), total("put", "openInterest")], vol = [total("call", "volume"), total("put", "volume")], top = (k) => list.filter((r) => r[k]?.openInterest > 0).sort((a, b) => b[k].openInterest - a[k].openInterest)[0]?.strike ?? null;
  const pain = oi[0] || oi[1] ? strikes.map((s) => ({ strike: s, paid: sum(options, (c) => (c.openInterest ?? 0) * Math.max(0, c.kind === "call" ? s - c.strike : c.strike - s)) })).sort((a, b) => a.paid - b.paid)[0].strike : null, ref = S ?? forward, atm = ref && strikes.length ? strikes.reduce((a, b) => (Math.abs(b - ref) < Math.abs(a - ref) ? b : a)) : null, row = list.find((r) => r.strike === atm), ivs = [row?.call?.iv, row?.put?.iv].filter((x) => x), straddle = row?.call?.price && row?.put?.price ? row.call.price + row.put.price : null;
  return { underlying, expiry, at, years, daysLeft: daysBetween(day, expiry), spot: S, forward, future: fut?.price ?? null, lot: fresh.find((c) => c.lot)?.lot ?? lotFor(underlying, expiry), atm, atmVolPct: ivs.length ? sum(ivs, (x) => x) / ivs.length : null, straddle, straddlePct: straddle && ref ? (100 * straddle) / ref : null, putCallOi: oi[0] ? oi[1] / oi[0] : null, putCallVolume: vol[0] ? vol[1] / vol[0] : null, callOi: oi[0], putOi: oi[1], maxPain: pain, topCall: top("call"), topPut: top("put"), rows: list };
}
/* Futures of one underlying: gap to the cash price, yearly carry, and what price and open interest did together. */
export function futures(contracts, { underlying, spot = null }) {
  const all = newest(contracts.filter((c) => c.underlying === underlying && c.kind === "future")), day = all.map((c) => dayOf(c.at)).sort().at(-1), live = all.filter((c) => dayOf(c.at) === day && c.expiry >= day && c.price > 0).sort((a, b) => a.expiry.localeCompare(b.expiry)), total = sum(live, (c) => c.openInterest ?? 0);
  return { rolledPct: live.length > 1 && total ? (100 * (total - (live[0].openInterest ?? 0))) / total : null, rows: live.map((c) => { const S = spot ?? c.spot, days = daysBetween(day, c.expiry), up = c.previousClose ? c.price - c.previousClose : null, oi = c.openInterestChange; return { expiry: c.expiry, price: c.price, changePct: up === null ? null : (100 * up) / c.previousClose, basis: S ? c.price - S : null, basisPct: S ? 100 * (c.price / S - 1) : null, carryPct: S && days > 0 ? 100 * (c.price / S - 1) * (365 / days) : null, openInterest: c.openInterest, openInterestChange: oi, volume: c.volume, lot: c.lot ?? lotFor(underlying, c.expiry), build: !up || !oi ? null : up > 0 ? (oi > 0 ? "New buying" : "Short covering") : oi > 0 ? "New selling" : "Buyers leaving" }; }) };
}
/* Daily volume and open interest of series that have already expired. Each contract counts once a day, by its last reading. */
export function archive(contracts, asOf) {
  date(asOf, "Date"); const once = new Map(); for (const c of contracts) { const d = dayOf(c.at); if (c.expiry >= asOf || d > asOf || d > c.expiry) continue; const k = `${d}|${c.underlying}|${c.expiry}|${c.kind}|${c.strike}`, p = once.get(k); if (!p || time(c.at) >= time(p.at)) once.set(k, c); }
  const out = new Map(); for (const c of once.values()) { const d = dayOf(c.at), r = out.get(d) ?? out.set(d, { date: d, contracts: 0, volume: 0, openInterest: 0 }).get(d); r.contracts++; r.volume += c.volume ?? 0; r.openInterest += c.openInterest ?? 0; } return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/* ---- positions with several legs, all with one expiry ----
   legs: { side: "buy" | "sell", kind, strike, price, lots, volPct? }. Results are rupees for the whole position. */
export function strategy({ legs, lot, expiry, at, forward, spot = null, ratePct = RATE_PCT, volPct = null, brokerage = 0, withCharges = true, underlying = null }) {
  const list = rows(legs, "Legs"); need(list.length > 0 && list.length <= 12, "Use 1 to 12 legs"); positive(lot, "Lot size"); positive(forward, "Forward price"); const day = dayOf(at), years = yearsTo(at, expiry, underlying), L = list.map((l, i) => { const t = `Leg ${i + 1}`; need(l.side === "buy" || l.side === "sell", `${t}: buy or sell`); need(KINDS.includes(l.kind), `${t}: call, put or future`); const q = positive(l.lots, `${t}: lots`) * lot; return { ...l, sign: l.side === "buy" ? 1 : -1, quantity: q, strike: l.kind === "future" ? null : positive(l.strike, `${t}: strike`), price: num(l.price, `${t}: price`, 0), volPct: l.volPct ?? volPct }; });
  const fee = (segment, side, value, count = 1) => (withCharges && value > 0 ? charges({ segment, side, value, date: day, brokerage: brokerage * count }).total : 0), entry = sum(L, (l) => fee(l.kind === "future" ? "futures" : "options", l.side, l.price * l.quantity)), ends = (l, s) => (l.kind === "future" ? s : Math.max(0, l.kind === "call" ? s - l.strike : l.strike - s));
  const exit = (s) => (withCharges ? sum(L, (l) => (l.kind === "future" ? fee("futures", l.side === "buy" ? "sell" : "buy", s * l.quantity) : l.side === "buy" ? exerciseTax(ends(l, s) * l.quantity, day) : 0)) : 0), atExpiry = (s) => sum(L, (l) => l.sign * l.quantity * (ends(l, s) - l.price)) - entry - exit(s);
  const strikes = [...new Set(L.filter((l) => l.strike).map((l) => l.strike))].sort((a, b) => a - b), far = 4 * Math.max(forward, ...strikes), eps = 1e-9 * forward, knots = [eps, ...strikes, far, 2 * far], v = knots.map(atExpiry), slope = (v.at(-1) - v.at(-2)) / far, tiny = 1e-6 * lot, zero = [];
  for (let i = 1; i < knots.length; i++) if (v[i - 1] > 0 !== v[i] > 0) { const x = solve(atExpiry, knots[i - 1], knots[i]); if (x !== null) zero.push(x); } if (Math.abs(slope) > tiny && v.at(-1) > 0 !== slope > 0) { const x = knots.at(-1) - v.at(-1) / slope; if (x > 0) zero.push(x); }
  const inner = v.slice(0, -2), now = (s, t = years) => sum(L, (l) => { const F = (s * forward) / (spot ?? forward); return l.sign * l.quantity * ((l.kind === "future" ? F : option({ type: l.kind, forward: F, strike: l.strike, years: t, volPct: need(l.volPct > 0, "Volatility is needed to value this before expiry") && l.volPct, ratePct }).price) - l.price); }) - entry;
  let chance = null, greeks = null; if (L.every((l) => l.kind === "future" || l.volPct > 0)) { greeks = { delta: 0, gamma: 0, theta: 0, vega: 0 }; for (const l of L) { const g = l.kind === "future" ? { delta: 1, gamma: 0, theta: 0, vega: 0 } : option({ type: l.kind, forward, strike: l.strike, years, volPct: l.volPct, ratePct, spot }); for (const k in greeks) greeks[k] += l.sign * l.quantity * g[k]; } }
  const vol = volPct ?? L.find((l) => l.volPct)?.volPct; if (vol > 0 && years > 0) { const cdf = (x) => normCdf((Math.log(x / forward) + (vol / 100) ** 2 * years / 2) / ((vol / 100) * Math.sqrt(years))), b = [0, ...zero, Infinity]; chance = 0; for (let i = 1; i < b.length; i++) { const m = b[i] === Infinity ? (b[i - 1] || forward) * 1.5 + 1 : (b[i - 1] + b[i]) / 2; if (atExpiry(Math.max(m, eps)) > 0) chance += (b[i] === Infinity ? 1 : cdf(b[i])) - (b[i - 1] ? cdf(b[i - 1]) : 0); } chance *= 100; }
  return { atExpiry, now, breakevens: zero, maxProfit: slope > tiny ? Infinity : Math.max(...inner), maxLoss: slope < -tiny ? -Infinity : Math.min(...inner), premium: sum(L.filter((l) => l.kind !== "future"), (l) => -l.sign * l.price * l.quantity), entryCharges: entry, chancePct: chance, greeks, sellsOptions: L.some((l) => l.side === "sell" && l.kind !== "future") };
}
/* Ready-made positions, as steps of strikes away from the middle one. */
export const PRESETS = [["Buy a call", [["buy", "call", 0]]], ["Buy a put", [["buy", "put", 0]]], ["Bull call spread", [["buy", "call", 0], ["sell", "call", 2]]], ["Bear put spread", [["buy", "put", 0], ["sell", "put", -2]]], ["Buy a straddle", [["buy", "call", 0], ["buy", "put", 0]]], ["Iron condor", [["buy", "put", -4], ["sell", "put", -2], ["sell", "call", 2], ["buy", "call", 4]]], ["Iron butterfly", [["buy", "put", -3], ["sell", "put", 0], ["sell", "call", 0], ["buy", "call", 3]]], ["Future with a put", [["buy", "future", 0], ["buy", "put", -1]]]];

/** input: { contracts, quotes?, underlying?, expiry?, ratePct? }
    contracts: [{ underlying, kind: "call" | "put" | "future", expiry, strike, at, price, openInterest, openInterestChange?, volume?, previousClose?, spot?, lot? }]. */
export function run(input) {
  need(input && typeof input === "object" && !Array.isArray(input), "Send an input object"); const list = clean(input.contracts); need(list.length, "There are no contracts"); const names = [...new Set(list.map((c) => c.underlying))].sort(), underlying = input.underlying ?? names[0]; need(names.includes(underlying), `There are no contracts for ${underlying}`);
  const mine = list.filter((c) => c.underlying === underlying), asOf = mine.map((c) => dayOf(c.at)).sort().at(-1), dates = [...new Set(mine.filter((c) => c.expiry >= asOf && c.kind !== "future").map((c) => c.expiry))].sort(), alias = { "NSE:NIFTY": ["NSE:NIFTY 50", "NSE:NIFTY50"], "NSE:BANKNIFTY": ["NSE:NIFTY BANK"] }[underlying] ?? [], q = rows(input.quotes ?? [], "quotes").filter((x) => [underlying, ...alias].includes(x.instrument) && dayOf(x.at ?? x.date) === asOf).sort((a, b) => time(a.at) - time(b.at)).at(-1), spot = q?.price ?? mine.filter((c) => dayOf(c.at) === asOf && c.spot).at(-1)?.spot ?? null, expiry = input.expiry ?? dates[0] ?? null, notes = [];
  if (!spot) notes.push("There is no cash price for this day, so the future or option prices are used in its place."); const result = expiry && dates.includes(expiry) ? chain(mine, { underlying, expiry, spot, ratePct: input.ratePct }) : null; if (input.expiry) need(result, `There are no live options expiring on ${input.expiry}`);
  const { rows: strikes, ...head } = result ?? { rows: [] }; return { summary: { underlying, asOf, spot, ...head }, records: strikes, underlyings: names, expiries: dates, futures: futures(mine, { underlying, spot }), archive: archive(mine, asOf), notes };
}
