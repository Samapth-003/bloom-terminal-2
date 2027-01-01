/* Bloom 08, risk management. Pure rules: no network, no storage, no clock. Amounts are plain rupees.
   Every figure describes today's holdings replayed over past prices, not what the account actually did. */
import { need, rows, num, positive, text, dailyBars, adjust, suspectedActions, quantile, mean, stdev, showDate } from "../../shared/lib.js";
import { FALLS, SESSIONS } from "./rules.js";

export const DEFAULTS = { sessions: 250, confidence: 95, horizon: 1, participation: 10, maxStockPct: 20, maxSectorPct: 35 };
export const MIN_SESSIONS = 30, MARKETS = ["NSE:NIFTY 50", "NSE:NIFTY50", "NSE:NIFTY", "SAMPLE:MARKET"];
const Z = { 90: 1.2815515655446, 95: 1.6448536269515, 97.5: 1.9599639845401, 99: 2.3263478740408 }, sum = (a, f = (x) => x) => a.reduce((s, x, i) => s + f(x, i), 0);
export const LEVELS = Object.keys(Z).map(Number).sort((a, b) => a - b);

export function covariance(a, b) { need(a.length === b.length && a.length > 1, "Two return lists of the same length are needed"); const x = mean(a), y = mean(b); return sum(a, (v, i) => (v - x) * (b[i] - y)) / (a.length - 1); }
export function correlation(a, b) { const d = stdev(a) * stdev(b); return d > 0 ? Math.max(-1, Math.min(1, covariance(a, b) / d)) : null; }
/* Deepest fall from an earlier high, with the day it began, its lowest day and the day it was recovered. */
export function drawdown(series) {
  let peak = null, worst = { pct: 0, from: null, to: null, recovered: null }; const path = [];
  for (const p of series) { if (!peak || p.value >= peak.value) { peak = p; } const pct = 100 * (p.value / peak.value - 1); path.push(pct); if (pct < worst.pct) worst = { pct, from: peak.date, to: p.date, high: peak.value, recovered: null }; else if (worst.from && !worst.recovered && p.date > worst.to && p.value >= worst.high) worst.recovered = p.date; }
  const { high, ...rest } = worst; return { ...rest, now: path.at(-1) ?? 0, path };
}
/* Loss figures from a list of daily profit and loss, as positive rupees. */
export function valueAtRisk(pnl, confidence = 95, horizon = 1) {
  need(Z[confidence], `Use a confidence of ${LEVELS.join(", ")}`); num(horizon, "Days", 1, 60); need(Array.isArray(pnl) && pnl.length >= MIN_SESSIONS, `At least ${MIN_SESSIONS} days of history are needed`);
  const k = Math.sqrt(horizon), cut = quantile(pnl, 1 - confidence / 100), tail = pnl.filter((x) => x <= cut);
  return { historical: Math.max(0, -cut) * k, shortfall: Math.max(0, -mean(tail)) * k, normal: Z[confidence] * stdev(pnl) * k, tailDays: tail.length };
}
/* Shares to buy so that a fall to the stop price loses no more than riskPct of capital. */
export function positionSize({ capital, riskPct, entry, stop, maxPct = 100, costPct = 0, lot = 1 }) {
  positive(capital, "Capital"); num(riskPct, "Risk per trade", 0, 100); positive(entry, "Entry price"); num(stop, "Exit price", 0); num(maxPct, "Largest position", 0, 100); num(costPct, "Charges", 0, 10); positive(lot, "Lot size"); need(stop !== entry, "The exit price must differ from the entry price");
  const perShare = Math.abs(entry - stop) + ((entry + stop) * costPct) / 200, byRisk = (capital * riskPct) / 100 / perShare, byMoney = (capital * maxPct) / 100 / entry, quantity = Math.floor(Math.min(byRisk, byMoney) / lot + 1e-9) * lot;
  return { quantity, side: stop < entry ? "buy" : "sell", value: quantity * entry, weightPct: (100 * quantity * entry) / capital, loss: quantity * perShare, lossPct: (100 * quantity * perShare) / capital, limitedBy: byMoney < byRisk ? "size" : "risk" };
}

/** input: { quotes, positions, benchmark?, companies?, actions?, sessions?, confidence?, horizon?, participation?, maxStockPct?, maxSectorPct? }
    positions are the records of function 07: { instrument, quantity }. */
export function run(input) {
  need(input && typeof input === "object" && !Array.isArray(input), "Send an input object");
  const s = { ...DEFAULTS, ...Object.fromEntries(Object.keys(DEFAULTS).filter((k) => input[k] !== undefined).map((k) => [k, input[k]])) }; num(s.sessions, "Sessions", MIN_SESSIONS, 5000); num(s.participation, "Share of volume", 0.1, 100); num(s.maxStockPct, "Company limit", 0, 100); num(s.maxSectorPct, "Sector limit", 0, 100);
  const raw = dailyBars(input.quotes), actions = rows(input.actions ?? [], "actions"), info = new Map(rows(input.companies ?? [], "companies").map((c) => [c.key, c])), notes = [], name = (id) => info.get(id)?.name ?? id.replace(/^[A-Z]+:/, ""), seen = new Set();
  const held = rows(input.positions, "positions").map((p) => { const id = text(p.instrument, "Position company"); need(!seen.has(id), `${id} is listed twice. Combine the two lines`); seen.add(id); return { instrument: id, quantity: positive(p.quantity, `Quantity of ${id}`) }; }); need(held.length, "There are no positions to measure");
  const bars = new Map(), series = (id) => { if (!bars.has(id)) { const b = raw.get(id) ?? [], a = adjust(b, actions.filter((x) => x.instrument === id)); bars.set(id, a); const jump = suspectedActions(a)[0]; if (jump) notes.push(`${name(id)} opened ${jump.ratio < 1 ? "far below" : "far above"} its previous close on ${showDate(jump.date)}. If that was a split or bonus, enter it, or every figure here is wrong.`); } return bars.get(id); };
  const known = held.filter((p) => series(p.instrument).length), out = held.filter((p) => !known.includes(p)), thin = known.filter((p) => series(p.instrument).length <= MIN_SESSIONS), used = known.filter((p) => !thin.includes(p));
  const list = (x) => x.map((p) => name(p.instrument)).join(", "), worth = (p) => p.quantity * series(p.instrument).at(-1).close, total = sum(known, worth);
  if (out.length) notes.push(`Not measured, because there are no prices: ${list(out)}. The real risk is higher than shown.`); if (thin.length) notes.push(`Left out of the risk figures, because there are ${MIN_SESSIONS} or fewer days of prices: ${list(thin)}. They are ${((100 * sum(thin, worth)) / total).toFixed(1)}% of the value.`);
  need(used.length, `No position has more than ${MIN_SESSIONS} days of prices. Load a longer price history`);
  const maps = used.map((p) => new Map(series(p.instrument).map((b) => [b.date, b.close]))), shared = [...maps[0].keys()].filter((d) => maps.every((m) => m.has(d))).sort().slice(-s.sessions - 1); need(shared.length > MIN_SESSIONS, `The positions share only ${shared.length} days of prices. At least ${MIN_SESSIONS + 1} are needed`);
  const ends = used.map((p) => series(p.instrument).at(-1).date), asOf = [...ends].sort().at(-1), behind = used.filter((_, i) => ends[i] < asOf); if (behind.length) notes.push(`The latest price of ${list(behind)} is older than ${showDate(asOf)}.`);
  const span = series(used[0].instrument).filter((b) => b.date >= shared[0]).length; if (span > shared.length * 1.05) notes.push("Some companies are missing days of prices. Only days they all share are used, so a few daily moves cover more than one day.");
  if (shared.length <= 200) notes.push(`Only ${shared.length - 1} days of moves are used. Loss estimates from less than a year are rough.`);
  const R = maps.map((m) => shared.slice(1).map((d, i) => m.get(d) / m.get(shared[i]) - 1)), V = used.map(worth), value = sum(V), W = V.map((v) => v / value), pnl = shared.slice(1).map((_, t) => sum(V, (v, i) => v * R[i][t])), daily = pnl.map((x) => x / value);
  const cov = R.map((a) => R.map((b) => covariance(a, b))), variance = sum(W, (w, i) => w * sum(W, (x, j) => x * cov[i][j])), sd = Math.sqrt(variance), loss = valueAtRisk(pnl, s.confidence, s.horizon), path = shared.map((d) => ({ date: d, value: sum(used, (p, i) => p.quantity * maps[i].get(d)) })), dd = drawdown(path);
  let ew = daily.slice(0, 20).reduce((a, x) => a + x * x, 0) / Math.min(20, daily.length); for (const x of daily.slice(20)) ew = 0.94 * ew + 0.06 * x * x;
  const bench = input.benchmark ?? MARKETS.find((m) => raw.has(m)) ?? null; let market = null;
  if (bench) { const m = new Map((raw.get(bench) ?? []).map((b) => [b.date, b.close])), idx = shared.map((d, i) => i).slice(1).filter((i) => m.has(shared[i]) && m.has(shared[i - 1])); if (idx.length >= MIN_SESSIONS) market = { idx, r: idx.map((i) => m.get(shared[i]) / m.get(shared[i - 1]) - 1) }; }
  const against = (r) => { if (!market) return null; const v = covariance(market.r, market.r); return v > 0 ? covariance(market.idx.map((i) => r[i - 1]), market.r) / v : null; }, beta = against(daily);
  if (!market) notes.push(bench ? `There are too few prices for ${name(bench)}, so the stress tests assume your holdings move as much as the market.` : "There is no market index in the prices, so the stress tests assume your holdings move as much as the market. Add NIFTY 50 to the price file for a better estimate.");
  const records = used.map((p, i) => { const b = series(p.instrument), vol = b.slice(-20).map((x) => x.volume).filter((x) => x !== null), typical = vol.length >= 5 ? quantile(vol, 0.5) : null; return { instrument: p.instrument, name: name(p.instrument), sector: info.get(p.instrument)?.sector ?? null, quantity: p.quantity, price: b.at(-1).close, value: V[i], weightPct: 100 * W[i], volatilityPct: 100 * stdev(R[i]) * Math.sqrt(SESSIONS), beta: against(R[i]), riskSharePct: variance > 0 ? (100 * W[i] * sum(W, (x, j) => x * cov[i][j])) / variance : null, worstDayPct: 100 * Math.min(...R[i]), drawdownPct: drawdown(shared.map((d) => ({ date: d, value: maps[i].get(d) }))).pct, daysToSell: typical ? p.quantity / (typical * s.participation / 100) : null }; }).sort((a, b) => b.value - a.value);
  const sectors = new Map(); for (const r of records) sectors.set(r.sector ?? "Not given", (sectors.get(r.sector ?? "Not given") ?? 0) + r.weightPct); const sectorList = [...sectors].map(([sector, weightPct]) => ({ sector, weightPct })).sort((a, b) => b.weightPct - a.weightPct), hhi = sum(W, (w) => w * w);
  const limits = [...records.filter((r) => r.weightPct > s.maxStockPct).map((r) => ({ name: r.name, kind: "Company", weightPct: r.weightPct, limitPct: s.maxStockPct })), ...sectorList.filter((r) => r.sector !== "Not given" && r.weightPct > s.maxSectorPct).map((r) => ({ name: r.sector, kind: "Sector", weightPct: r.weightPct, limitPct: s.maxSectorPct }))];
  const k = beta ?? 1, stress = FALLS.map((f) => { const p = Math.max(-100, k * f.fallPct); return { ...f, portfolioPct: p, change: (value * p) / 100 }; }), worst = pnl.map((x, i) => ({ date: shared[i + 1], change: x, pct: 100 * daily[i] })).sort((a, b) => a.change - b.change).slice(0, 10);
  return { summary: { asOf, from: shared[0], sessions: daily.length, positions: held.length, measured: used.length, value: total, measuredValue: value, volatilityPct: 100 * sd * Math.sqrt(SESSIONS), recentVolatilityPct: 100 * Math.sqrt(ew) * Math.sqrt(SESSIONS), beta, var: loss.historical, varPct: (100 * loss.historical) / value, shortfall: loss.shortfall, normalVar: loss.normal, tailDays: loss.tailDays, confidence: s.confidence, horizon: s.horizon, drawdownPct: dd.pct, drawdownFrom: dd.from, drawdownTo: dd.to, recovered: dd.recovered, nowFromHighPct: dd.now, effectiveHoldings: 1 / hhi, diversificationPct: sd > 0 ? 100 * (1 - sd / sum(W, (w, i) => w * stdev(R[i]))) : null },
    records, sectors: sectorList, limits, stress, worst, path: path.map((p, i) => ({ ...p, fallPct: dd.path[i] })), daily: daily.map((x) => 100 * x), correlation: { ids: used.map((p) => p.instrument), names: used.map((p) => name(p.instrument)), rows: R.map((a) => R.map((b) => correlation(a, b))) }, notes };
}
