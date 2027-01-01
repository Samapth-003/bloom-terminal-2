/* Bloom 07, portfolio management. Pure rules: no network, no storage, no clock. Amounts are plain rupees. */
import { need, rows, num, positive, text, date, dailyBars, addMonths, daysBetween, financialYear, solve, inForce, showDate } from "../../shared/lib.js";
import { charges } from "../../shared/charges.js";
import { TAX, EXEMPTION, CESS_PCT, SURCHARGE_CAP_PCT, GRANDFATHER_BEFORE } from "./rules.js";

const TYPES = ["buy", "sell", "bonus", "split", "dividend"], EPS = 1e-7, sum = (list, f) => list.reduce((s, x) => s + f(x), 0);
/* More than 12 months. Bought 10 January 2026: long-term from 11 January 2027. */
export const isLong = (bought, sold) => sold > addMonths(bought, 12);
const opening = (fy) => `${fy.slice(0, 4)}-04-01`;

function clean(transactions, estimate, brokerage) {
  return rows(transactions, "Transactions").map((t, i) => {
    const at = `Line ${i + 1}`, type = TYPES.includes(t.type) ? t.type : need(false, `${at}: the type must be ${TYPES.join(", ")}`), id = text(t.instrument, `${at}: company`); date(t.date, `${at}: date`);
    const o = { i, type, instrument: id, date: t.date, known: true };
    if (type === "buy" || type === "sell") {
      o.quantity = positive(t.quantity, `${at}: quantity`); o.price = num(t.price, `${at}: price`, 0); need(type === "buy" || o.price > 0, `${at}: a sale needs a price`);
      o.stt = num(t.stt ?? 0, `${at}: STT`, 0); o.fees = num(t.charges ?? 0, `${at}: charges`, 0); o.entered = t.stt !== undefined || t.charges !== undefined; o.estimate = estimate && !o.entered; o.brokerage = brokerage;
      if (t.fmv2018 !== undefined && t.fmv2018 !== null) o.fmv = num(t.fmv2018, `${at}: 31 January 2018 price`, 0);
    } else if (type === "dividend") o.amount = num(t.amount, `${at}: dividend`, 0);
    else { o.from = positive(t.from, `${at}: first number of the ratio`); o.to = positive(t.to, `${at}: second number of the ratio`); }
    return o;
  }).sort((a, b) => a.date.localeCompare(b.date) || rank(a) - rank(b) || a.i - b.i);
}
const rank = (t) => ({ split: 0, bonus: 0, buy: 1, sell: 2, dividend: 3 })[t.type]; // an ex-date applies before that day's trades
function cost(o, quantity, segment) { // share of fees for part of an order
  const part = quantity / o.quantity;
  if (!o.estimate) return { stt: o.stt * part, fees: o.fees * part, estimated: false };
  if (!o.price) return { stt: 0, fees: 0, estimated: false };
  let c; try { c = charges({ segment, side: o.type, value: quantity * o.price, date: o.date, brokerage: o.brokerage * part }); } catch { return { stt: 0, fees: 0, estimated: false, unknown: true }; }
  return { stt: c.stt, fees: c.total - c.stt, estimated: true };
}
/* First in, first out, which is how shares in a demat account are matched. Shares bought and sold on the
   same day are intraday trades: they never reach the account, and they are business income, not capital gains. */
export function ledger(transactions, { estimateCharges = false, brokerage = 0 } = {}) {
  const list = clean(transactions, estimateCharges, num(brokerage, "Brokerage", 0)), lots = new Map(), realised = [], intraday = [], dividends = [], flows = [], actions = [], notes = new Set();
  const of = (id) => lots.get(id) ?? lots.set(id, []).get(id), pay = (o, q, seg) => { const c = cost(o, q, seg); if (c.unknown) notes.add(`Charges before 1 March 2026 are not estimated. Enter them from the contract note for exact figures.`); return c; };
  const groups = new Map(); for (const t of list) { const k = `${t.date}|${t.instrument}`; (groups.get(k) ?? groups.set(k, []).get(k)).push(t); }
  for (const day of groups.values()) {
    const id = day[0].instrument, own = of(id), buys = [], sells = [];
    for (const t of day) {
      if (t.type === "split") { const k = t.from / t.to; for (const l of own) { l.quantity *= k; l.price /= k; if (l.fmv !== undefined) l.fmv /= k; } actions.push({ instrument: id, type: "split", from: t.from, to: t.to, exDate: t.date }); }
      else if (t.type === "bonus") { const held = sum(own, (l) => l.quantity), extra = Math.floor((held * t.from) / t.to + EPS); actions.push({ instrument: id, type: "bonus", from: t.from, to: t.to, exDate: t.date }); if (extra > 0) own.push({ instrument: id, date: t.date, quantity: extra, price: 0, fees: 0, stt: 0, bonus: true }); }
      else if (t.type === "dividend") { dividends.push({ instrument: id, date: t.date, amount: t.amount, year: financialYear(t.date) }); flows.push({ date: t.date, amount: t.amount, instrument: id }); }
      else (t.type === "buy" ? buys : sells).push({ ...t, left: t.quantity });
    }
    for (const s of sells) for (const b of buys) { // same-day part first
      const q = Math.min(s.left, b.left); if (q <= EPS) continue;
      const cb = pay(b, q, "intraday"), cs = pay(s, q, "intraday"), all = cb.stt + cb.fees + cs.stt + cs.fees;
      intraday.push({ instrument: id, date: s.date, quantity: q, buy: b.price, sell: s.price, charges: all, gain: q * (s.price - b.price) - all, year: financialYear(s.date) });
      flows.push({ date: s.date, amount: q * (s.price - b.price) - all, instrument: id }); s.left -= q; b.left -= q;
    }
    for (const b of buys) if (b.left > EPS) { const c = pay(b, b.left, "delivery"); own.push({ instrument: id, date: b.date, quantity: b.left, price: b.price, fees: c.fees / b.left, stt: c.stt / b.left, fmv: b.fmv }); flows.push({ date: b.date, amount: -(b.left * b.price + c.fees + c.stt), instrument: id }); }
    for (const s of sells) {
      if (s.left <= EPS) continue;
      const have = sum(own, (l) => l.quantity); need(have + EPS >= s.left, `${id}: you sold ${s.quantity} on ${showDate(s.date)} but the earlier lines only account for ${Number((have + s.quantity - s.left).toFixed(4))}. Add the missing purchase, bonus or split`);
      const total = s.left, c = pay(s, total, "delivery"); flows.push({ date: s.date, amount: total * s.price - c.fees - c.stt, instrument: id });
      while (s.left > EPS) {
        const l = own[0], q = Math.min(l.quantity, s.left), long = isLong(l.date, s.date), sale = q * s.price - (c.fees * q) / total; let basis = q * (l.price + l.fees), lifted = false;
        if (l.date < GRANDFATHER_BEFORE && long) { if (l.fmv === undefined) notes.add(`${id} includes shares bought before 1 February 2018. Add the 31 January 2018 price to those lines, or the taxable gain is overstated.`); else { const better = Math.max(basis, Math.min(q * l.fmv, q * s.price)); lifted = better > basis; basis = better; } }
        realised.push({ instrument: id, bought: l.date, sold: s.date, quantity: q, cost: basis, proceeds: sale, gain: sale - basis, profit: sale - (c.stt * q) / total - q * (l.price + l.fees + l.stt), term: long ? "Long" : "Short", year: financialYear(s.date), bonus: !!l.bonus, grandfathered: lifted });
        l.quantity -= q; s.left -= q; if (l.quantity <= EPS) own.shift();
      }
    }
  }
  return { lots: [...lots.values()].flat(), realised, intraday, dividends, flows, actions, notes: [...notes] };
}

/* Tax for one financial year. Short-term losses reduce either kind of gain, long-term losses only long-term gains.
   Losses and the exemption go to the highest rate first. */
export function tax(realised, year, { broughtShort = 0, broughtLong = 0, surchargePct = 0 } = {}) {
  num(broughtShort, "Short-term loss brought forward", 0); num(broughtLong, "Long-term loss brought forward", 0); num(surchargePct, "Surcharge", 0, 37);
  const mine = realised.filter((r) => r.year === year), pots = { Short: new Map(), Long: new Map() };
  for (const r of mine) { const k = inForce(TAX, r.sold, "capital gains rate"), rate = r.term === "Short" ? k.shortPct : k.longPct; pots[r.term].set(rate, (pots[r.term].get(rate) ?? 0) + r.gain); }
  const net = (m) => { const list = [...m].map(([rate, gain]) => ({ rate, gain })).sort((a, b) => b.rate - a.rate); let loss = sum(list.filter((x) => x.gain < 0), (x) => -x.gain); const up = list.filter((x) => x.gain > 0); for (const x of up) { const u = Math.min(x.gain, loss); x.gain -= u; loss -= u; } return { up, loss }; };
  const S = net(pots.Short), L = net(pots.Long), use = (amount, list) => { for (const x of list) { const u = Math.min(amount, x.gain); x.gain -= u; amount -= u; } return amount; };
  const raw = { shortGain: sum([...pots.Short], (x) => x[1]), longGain: sum([...pots.Long], (x) => x[1]) };
  const shortLeft = use(S.loss, L.up), carryShort = use(use(broughtShort, S.up), L.up), carryLong = use(broughtLong, L.up), taxableLong = sum(L.up, (x) => x.gain), exemption = EXEMPTION.some((e) => e.from <= opening(year)) ? inForce(EXEMPTION, opening(year)).amount : 0, used = Math.min(exemption, taxableLong);
  use(used, L.up);
  const shortTax = sum(S.up, (x) => (x.gain * x.rate) / 100), longTax = sum(L.up, (x) => (x.gain * x.rate) / 100), surcharge = ((shortTax + longTax) * Math.min(surchargePct, SURCHARGE_CAP_PCT)) / 100, cess = ((shortTax + longTax + surcharge) * CESS_PCT) / 100;
  return { year, ...raw, sales: mine.length, exemption, exemptionUsed: used, exemptionLeft: exemption - used, taxableShort: sum(S.up, (x) => x.gain), taxableLong: sum(L.up, (x) => x.gain), shortTax, longTax, surcharge, cess, total: shortTax + longTax + surcharge + cess, carryShort: shortLeft + carryShort, carryLong: L.loss + carryLong };
}
/* Yearly return that makes every payment in and out balance. Null when there is no single sensible answer. */
export function xirr(flows) {
  const f = rows(flows, "Payments").filter((x) => x.amount !== 0).sort((a, b) => a.date.localeCompare(b.date)); if (!f.some((x) => x.amount > 0) || !f.some((x) => x.amount < 0)) return null;
  const days = f.map((x) => daysBetween(f[0].date, x.date)); if (!days.at(-1)) return null;
  const npv = (r) => f.reduce((s, x, i) => s + x.amount / (1 + r) ** (days[i] / 365), 0);
  const marks = [-0.999, -0.9, -0.7, -0.5, -0.3, -0.15, 0, 0.1, 0.2, 0.35, 0.6, 1, 2, 5, 20, 100], roots = [];
  for (let i = 1; i < marks.length; i++) { const r = solve(npv, marks[i - 1], marks[i]); if (r !== null && !roots.some((x) => Math.abs(x - r) < 1e-6)) roots.push(r); }
  return roots.length === 1 ? 100 * roots[0] : null;
}

/** input: { quotes, transactions?, holdings?, companies?, estimateCharges?, brokerage?, taxYear?, losses? }
    Give transactions for lots, tax and yearly return, or holdings ([{ instrument, quantity, unitCost }]) for a plain valuation.
    records are the open positions, ready for function 08. */
export function run(input) {
  need(input && typeof input === "object" && !Array.isArray(input), "Send an input object"); need(input.transactions || input.holdings, "Give transactions or holdings");
  const bars = dailyBars(input.quotes ?? []), asOf = [...bars.values()].map((s) => s.at(-1).date).sort().at(-1) ?? null, notes = [], names = new Map(rows(input.companies ?? [], "companies").map((c) => [c.key, c]));
  let book = null, held;
  if (input.transactions) {
    book = ledger(input.transactions, input); notes.push(...book.notes); held = new Map();
    const late = rows(input.transactions, "Transactions").filter((t) => asOf && t.date > asOf).length; if (late) notes.push(`${late} of your lines are dated after the latest price, ${showDate(asOf)}.`);
    for (const l of book.lots) { const h = held.get(l.instrument) ?? held.set(l.instrument, { quantity: 0, cost: 0, lots: [] }).get(l.instrument); h.quantity += l.quantity; h.cost += l.quantity * (l.price + l.fees + l.stt); h.lots.push(l); }
  } else {
    held = new Map(); for (const h of rows(input.holdings, "holdings")) { const id = text(h.instrument, "Holding company"); need(!held.has(id), `${id} is listed twice. Combine the two lines`); const q = positive(h.quantity, `Quantity of ${id}`); held.set(id, { quantity: q, cost: q * num(h.unitCost, `Cost of ${id}`, 0), lots: null, price: h.price === undefined || h.price === null ? null : positive(h.price, `Price of ${id}`) }); }
  }
  const records = [...held].filter(([, h]) => h.quantity > EPS).map(([id, h]) => {
    const s = bars.get(id), last = s?.at(-1), price = last?.close ?? h.price ?? null, prev = s?.at(-2)?.close ?? null, value = price === null ? null : h.quantity * price, r = { instrument: id, name: names.get(id)?.name ?? id.replace(/^[A-Z]+:/, ""), sector: names.get(id)?.sector ?? null, quantity: Number(h.quantity.toFixed(6)), unitCost: h.cost / h.quantity, cost: h.cost, price, date: last?.date ?? null, value, gain: value === null ? null : value - h.cost, gainPct: value === null || !h.cost ? null : 100 * (value / h.cost - 1), dayChange: prev === null || last.date !== asOf ? null : h.quantity * (price - prev), weightPct: null };
    if (h.lots && asOf) { const day = last?.date ?? asOf, part = (long) => h.lots.filter((l) => isLong(l.date, day) === long); r.longQuantity = sum(part(true), (l) => l.quantity); r.shortQuantity = sum(part(false), (l) => l.quantity); r.longGain = price === null ? null : sum(part(true), (l) => { const c = l.price + l.fees; return l.quantity * (price - (l.fmv !== undefined && l.date < GRANDFATHER_BEFORE ? Math.max(c, Math.min(l.fmv, price)) : c)); }); r.shortGain = price === null ? null : sum(part(false), (l) => l.quantity * (price - l.price - l.fees)); const next = part(false).map((l) => l.date).sort()[0]; r.nextLong = next ? addMonths(next, 12).replace(/.*/, (d) => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10)) : null; }
    return r;
  });
  const priced = records.filter((r) => r.value !== null), value = sum(priced, (r) => r.value), cost = sum(priced, (r) => r.cost), missing = records.filter((r) => r.value === null);
  if (missing.length) notes.push(`No price for ${missing.map((r) => r.name).join(", ")}. ${missing.length === 1 ? "It is" : "They are"} left out of every total.`);
  const stale = priced.filter((r) => r.date && asOf && daysBetween(r.date, asOf) > 5); if (stale.length) notes.push(`The last price for ${stale.map((r) => r.name).join(", ")} is more than five days older than the rest.`);
  for (const r of priced) r.weightPct = value ? (100 * r.value) / value : null; records.sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const group = new Map(); for (const r of priced) group.set(r.sector ?? "Not given", (group.get(r.sector ?? "Not given") ?? 0) + r.value);
  const moved = priced.filter((r) => r.dayChange !== null), dayChange = moved.length ? sum(moved, (r) => r.dayChange) : null, years = book ? [...new Set([...book.realised, ...book.intraday, ...book.dividends].map((x) => x.year).concat(asOf ? financialYear(asOf) : []))].sort().reverse() : [], taxYear = input.taxYear ?? years[0] ?? null;
  return {
    summary: { asOf, positions: records.length, unpriced: missing.length, cost, value, gain: value - cost, gainPct: cost > 0 ? 100 * (value / cost - 1) : null, dayChange, dayChangePct: dayChange === null || value === dayChange ? null : (100 * dayChange) / (value - dayChange), xirrPct: book && asOf && !missing.length ? xirr([...book.flows.filter((f) => f.date <= asOf), { date: asOf, amount: value }]) : null, realised: book ? sum(book.realised, (r) => r.profit) : null, intraday: book ? sum(book.intraday, (r) => r.gain) : null, dividends: book ? sum(book.dividends, (r) => r.amount) : null },
    records, sectors: [...group].map(([sector, v]) => ({ sector, value: v, weightPct: (100 * v) / value })).sort((a, b) => b.value - a.value), realised: book?.realised ?? [], intraday: book?.intraday ?? [], dividends: book?.dividends ?? [], actions: book?.actions ?? [], years, tax: book && taxYear ? tax(book.realised, taxYear, input.losses) : null, notes,
  };
}
