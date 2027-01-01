/* Bloom 14, currency monitoring. Pure rules: no network, no storage, no clock. Rates are rupees for the quoted number of units (1, or 100 for the yen). */
import { need, rows, num, positive, date, dailyBars, stdev, inForce, daysBetween, financialYear } from "../../shared/lib.js";
import { PAIRS, GST_VALUE, GST_PCT, TCS, TICK } from "./rules.js";

export const pairOf = (id) => { const m = /^(?:FX|SAMPLE|NSE):([A-Z]{3}INR)$/.exec(id ?? ""); return m ? m[1] : null; };
export const perUnit = (pair) => PAIRS[pair]?.per ?? 1;
const back = (b, n) => (b.length > n ? 100 * (b.at(-1).close / b.at(-1 - n).close - 1) : null);

/* One line for each rupee pair. A rising rate means a weaker rupee. */
export function run(input) {
  need(input && typeof input === "object" && !Array.isArray(input), "Send an input object"); const notes = [], records = [], history = {};
  for (const [id, raw] of dailyBars(input.quotes)) { const pair = pairOf(id); if (!pair) continue; let bars = raw; const per = perUnit(pair);
    if (pair === "JPYINR" && bars.at(-1).close < 5) { bars = bars.map((b) => ({ ...b, open: b.open * 100, high: b.high * 100, low: b.low * 100, close: b.close * 100 })); notes.push("The yen prices looked like rupees for one yen, so they were multiplied by 100 to match how the yen is quoted in India."); }
    const last = bars.at(-1), year = bars.slice(-252), r = bars.slice(-21).map((b, i, a) => (i ? Math.log(b.close / a[i - 1].close) : null)).slice(1), hi = Math.max(...year.map((b) => b.high)), lo = Math.min(...year.map((b) => b.low)); history[pair] = bars.map((b) => ({ date: b.date, rate: b.close }));
    records.push({ instrument: id, pair, name: PAIRS[pair]?.name ?? pair.slice(0, 3), per, rate: last.close, perOne: last.close / per, date: last.date, change: bars.length > 1 ? last.close - bars.at(-2).close : null, changePct: back(bars, 1), weekPct: back(bars, 5), monthPct: back(bars, 21), yearPct: back(bars, 250), high: hi, low: lo, fromHighPct: 100 * (last.close / hi - 1), volatilityPct: r.length >= 10 ? 100 * stdev(r) * Math.sqrt(252) : null, lot: PAIRS[pair]?.lot ?? null }); }
  need(records.length, "There are no rupee pairs in the prices. Use names such as FX:USDINR"); const order = Object.keys(PAIRS), at = (p) => (order.indexOf(p) + 99) % 99; records.sort((a, b) => at(a.pair) - at(b.pair) || a.pair.localeCompare(b.pair)); const asOf = records.map((r) => r.date).sort().at(-1), old = records.filter((r) => daysBetween(r.date, asOf) > 4); if (old.length) notes.push(`The latest rate for ${old.map((r) => r.name).join(", ")} is older than the rest.`);
  const cross = records.flatMap((a) => records.filter((b) => b !== a).map((b) => ({ from: a.pair.slice(0, 3), to: b.pair.slice(0, 3), rate: a.perOne / b.perOne }))), m = records.filter((r) => r.monthPct !== null);
  return { summary: { asOf, pairs: records.length, rupeeMonthPct: m.length ? -m.reduce((s, r) => s + r.monthPct, 0) / m.length : null }, records, cross, history, notes };
}
/* Any currency to any other, through the rupee. rates: { USD: rupees for one dollar, ... } */
export function convert(amount, from, to, rates) { num(amount, "Amount", 0); const one = (c) => (c === "INR" ? 1 : positive(rates[c], `Rate for ${c}`)); return (amount * one(from)) / one(to); }

/* Fair forward rate from the two interest rates. Rupee, pound: 365-day year. Dollar, euro, yen: 360. */
export function forward({ rate, inrPct, foreignPct, days, currency = "USD" }) { positive(rate, "Rate"); num(inrPct, "Rupee interest rate", -5, 100); num(foreignPct, "Foreign interest rate", -5, 100); num(days, "Days", 0, 3650); const base = currency === "GBP" ? 365 : 360, f = (rate * (1 + (inrPct / 100) * (days / 365))) / (1 + (foreignPct / 100) * (days / base)); return { forward: f, premium: f - rate, premiumPct: days ? 100 * (f / rate - 1) * (365 / days) : 0 }; }

export function gstOnExchange(rupees) { num(rupees, "Amount", 0); if (!rupees) return 0; const s = GST_VALUE.find((x) => rupees <= x.upTo); return (Math.min(s.max ?? Infinity, Math.max(s.min ?? 0, s.base + ((rupees - s.over) * s.pct) / 100)) * GST_PCT) / 100; }
export function tcs({ rupees, purpose, sentBefore = 0, date: d }) { num(rupees, "Amount", 0); num(sentBefore, "Amount already sent", 0); const r = inForce(TCS, date(d), "tax rule for money sent abroad"), p = r.purposes[purpose]; need(p, "Choose what the money is for"); const taxed = p.free ? Math.max(0, sentBefore + rupees - Math.max(r.limit, sentBefore)) : rupees; return { taxed, tax: (taxed * p.pct) / 100, pct: p.pct, limit: r.limit, year: financialYear(d) }; }
/* Sending foreign money abroad, or receiving it in India. rate is the market rate for one unit, markupPct what the bank adds or takes. */
export function transfer({ direction, amount, rate, markupPct, fee = 0, purpose = "other", sentBefore = 0, date: d }) {
  need(direction === "send" || direction === "receive", "Choose send or receive"); positive(amount, "Amount"); positive(rate, "Rate"); num(markupPct, "Bank margin", 0, 20); num(fee, "Bank fee", 0); const send = direction === "send", bankRate = rate * (1 + ((send ? 1 : -1) * markupPct) / 100), market = amount * rate, exchanged = amount * bankRate, gst = gstOnExchange(exchanged), feeGst = (fee * GST_PCT) / 100, t = send ? tcs({ rupees: exchanged, purpose, sentBefore, date: d }) : null, margin = Math.abs(exchanged - market), cost = margin + gst + fee + feeGst;
  return { bankRate, market, exchanged, margin, gst, fee, feeGst, tcs: t?.tax ?? 0, tcsTaxed: t?.taxed ?? 0, tcsPct: t?.pct ?? 0, cost, costPct: (100 * cost) / market, rupees: send ? exchanged + gst + fee + feeGst + t.tax : exchanged - gst - fee - feeGst, effectiveRate: (send ? exchanged + gst + fee + feeGst : exchanged - gst - fee - feeGst) / amount };
}
/* Locking a rate with exchange futures. Importers pay foreign money later and buy futures; exporters receive it and sell. */
export function hedge({ pair, amount, side, spot, future, moves = [-10, -5, -2, 0, 2, 5, 10] }) {
  const p = PAIRS[pair]; need(p, `${pair} has no exchange futures on record`); positive(amount, "Amount"); positive(spot, "Rate now"); positive(future, "Futures rate"); need(side === "pay" || side === "receive", "Choose pay or receive"); const lots = Math.floor(amount / p.lot + 1e-9), covered = lots * p.lot, k = side === "pay" ? 1 : -1;
  return { lots, covered, open: amount - covered, action: side === "pay" ? "Buy" : "Sell", lotValue: (p.lot * future) / p.per, tickValue: (p.lot * TICK) / p.per, rows: moves.map((pct) => { const end = spot * (1 + pct / 100), plain = (amount * end) / p.per, gain = (k * covered * (end - future)) / p.per; return { pct, rate: end, unhedged: plain, futuresGain: gain, hedged: plain - k * gain }; }) };
}
