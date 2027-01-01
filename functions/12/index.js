/* Bloom 12, bond analysis. Pure rules: no network, no storage, no clock.
   Prices and accrued interest are per ₹100 of face value, as Indian bonds are quoted. Holdings and values are plain rupees. */
import { need, rows, num, positive, text, date, serial, addMonths, daysBetween, solve, inForce } from "../../shared/lib.js";
import { TYPES, POLICY, LONG_GAIN_PCT, CESS_PCT } from "./rules.js";

const sum = (a, f) => a.reduce((s, x, i) => s + f(x, i), 0);
/* 30/360: 25 November to 30 January is 65 days */
export function days360(a, b) { const [y, m, d] = a.split("-").map(Number), [Y, M, D] = b.split("-").map(Number), d1 = Math.min(d, 30), d2 = D === 31 && d1 === 30 ? 30 : D; return (Y - y) * 360 + (M - m) * 30 + d2 - d1; }

export function normalise(b) {
  const name = text(b.name ?? b.instrument, "Bond name"), type = b.type ?? "gsec"; need(Object.hasOwn(TYPES, type), `${name}: the type must be ${Object.keys(TYPES).join(", ")}`); const t = TYPES[type], coupon = num(b.coupon ?? 0, `${name}: interest rate`, 0, 50), frequency = type === "tbill" || coupon === 0 ? 0 : b.frequency ?? t.frequency;
  need([0, 1, 2, 4, 12].includes(frequency), `${name}: interest is paid 1, 2, 4 or 12 times a year`); need(type !== "tbill" || coupon === 0, `${name}: a treasury bill pays no interest`); return { ...b, name, type, coupon, frequency, basis: b.basis ?? t.basis, maturity: date(b.maturity, `${name}: maturity`) };
}
/* Remaining payments per ₹100, the accrued interest, and where the settlement day sits between two payments. */
export function schedule(bond, settlement) {
  const b = normalise(bond); date(settlement, "Settlement date"); need(settlement < b.maturity, `${b.name} has matured by ${settlement}`);
  if (!b.frequency) return { b, flows: [{ date: b.maturity, interest: 0, principal: 100 }], accrued: 0, wait: null, previous: null };
  const step = 12 / b.frequency, dates = []; let k = 0, d = b.maturity; while (d > settlement) { dates.unshift(d); k++; need(k < 1300, "The maturity is too far away"); d = addMonths(b.maturity, -step * k, Number(b.maturity.slice(8))); }
  const previous = d, count = b.basis === "30/360" ? days360 : daysBetween, period = b.basis === "30/360" ? 360 / b.frequency : daysBetween(previous, dates[0]), gone = count(previous, settlement), pay = b.coupon / b.frequency;
  return { b, flows: dates.map((x, i) => ({ date: x, interest: pay, principal: i === dates.length - 1 ? 100 : 0 })), accrued: (pay * gone) / period, wait: (period - gone) / period, previous, daysAccrued: gone };
}
/* Full price, including accrued interest, at a yield. Yields compound as often as interest is paid.
   Inside the last interest period, and for treasury bills, the money market rule of simple interest applies. */
function fullPrice(s, y) {
  const r = y / 100; if (!s.b.frequency) { const days = daysBetween(s.settlement, s.b.maturity); return s.b.type === "tbill" || days <= 365 ? 100 / (1 + (r * days) / 365) : 100 / (1 + r / 2) ** ((2 * days) / 365); }
  const f = s.b.frequency; if (s.flows.length === 1) return (100 + s.flows[0].interest) / (1 + (s.wait * r) / f); return sum(s.flows, (x, i) => (x.interest + x.principal) / (1 + r / f) ** (s.wait + i));
}
const ready = (bond, settlement) => ({ ...schedule(bond, settlement), settlement });
export function priceAt(bond, settlement, yieldPct) { num(yieldPct, "Yield", -20, 100); const s = ready(bond, settlement), full = fullPrice(s, yieldPct); return { clean: full - s.accrued, accrued: s.accrued, full }; }
export function yieldAt(bond, settlement, clean) { positive(clean, "Price"); const s = ready(bond, settlement), full = clean + s.accrued, y = solve((r) => fullPrice(s, r) - full, -19.9, 400); need(y !== null, `${s.b.name}: no sensible yield fits a price of ${clean}`); return y; }

/* Everything about one bond. Give price (clean, per ₹100) or yieldPct. */
export function analyse(bond, settlement, { slabPct = 30 } = {}) {
  const s = ready(bond, settlement), b = s.b, has = (v) => v !== undefined && v !== null; need(has(b.price) || has(b.yieldPct), `${b.name}: give a price or a yield`);
  const y = has(b.price) ? yieldAt(b, settlement, b.price) : num(b.yieldPct, `${b.name}: yield`, -20, 100), full = fullPrice(s, y), clean = full - s.accrued, f = b.frequency || (b.type === "tbill" || daysBetween(settlement, b.maturity) <= 365 ? 0 : 2), days = daysBetween(settlement, b.maturity), years = days / 365, h = 0.01, up = fullPrice(s, y + h), down = fullPrice(s, y - h), modified = ((down - up) / (2 * h * full)) * 100, convexity = ((up + down - 2 * full) / (full * (h / 100) ** 2));
  const last = s.flows.length === 1, time = (i) => (b.frequency ? (s.wait + i) / b.frequency : years), macaulay = last ? time(0) : sum(s.flows, (x, i) => (time(i) * (x.interest + x.principal)) / (1 + y / 100 / b.frequency) ** (s.wait + i)) / full, annual = f && !last ? 100 * ((1 + y / 100 / f) ** f - 1) : xirr([{ date: settlement, amount: -full }, ...s.flows.map((x) => ({ date: x.date, amount: x.interest + x.principal }))]);
  return { instrument: b.instrument ?? null, name: b.name, type: b.type, rating: b.rating ?? null, yieldDate: b.yieldDate ?? null, coupon: b.coupon, maturity: b.maturity, years, clean, accrued: s.accrued, daysAccrued: s.daysAccrued ?? 0, full, yieldPct: y, annualYieldPct: annual, currentYieldPct: b.coupon ? (100 * b.coupon) / clean : null, macaulay, modified, convexity, pv01: full * modified * 1e-4, nextPayment: s.flows[0].date, flows: s.flows, afterTax: afterTax(s, clean, slabPct) };
}
function xirr(flows) { const t0 = flows[0].date, r = solve((x) => sum(flows, (f) => f.amount / (1 + x) ** (daysBetween(t0, f.date) / 365)), -0.95, 10); return r === null ? null : 100 * r; }
/* Yearly return after tax when held to maturity. Interest at the slab rate, accrued interest paid to the seller is netted from the first payment. */
function afterTax(s, clean, slabPct) {
  const k = 1 + CESS_PCT / 100, slab = (num(slabPct, "Your tax slab", 0, 45) * k) / 100, interest = s.b.type === "taxfree" ? 0 : slab, gain = 100 - clean, held = s.b.maturity > addMonths(s.settlement, 12), rate = s.b.type !== "tbill" && held ? (LONG_GAIN_PCT * k) / 100 : slab, tax = Math.max(0, gain) * rate;
  return xirr([{ date: s.settlement, amount: -(clean + s.accrued) }, ...s.flows.map((x, i) => ({ date: x.date, amount: x.interest - (x.interest - (i ? 0 : s.accrued)) * interest + x.principal - (x.principal ? tax : 0) }))]);
}
/* Government yield at any number of years, by straight line between bonds. Flat beyond the ends. */
export function curveAt(points, years) { const p = [...points].sort((a, b) => a.years - b.years); need(p.length, "The curve needs at least one government bond"); if (years <= p[0].years) return p[0].yieldPct; if (years >= p.at(-1).years) return p.at(-1).yieldPct; const i = p.findIndex((x) => x.years >= years), a = p[i - 1], b = p[i]; return a.yieldPct + ((b.yieldPct - a.yieldPct) * (years - a.years)) / (b.years - a.years || 1); }
/* Price at other yields, worked out in full and not by duration. */
export const shifts = (bond, settlement, yieldPct, list = [-200, -100, -50, -25, 0, 25, 50, 100, 200]) => { const now = priceAt(bond, settlement, yieldPct); return list.map((bp) => { const p = priceAt(bond, settlement, Math.max(-19, yieldPct + bp / 100)); return { bp, yieldPct: yieldPct + bp / 100, clean: p.clean, changePct: 100 * (p.full / now.full - 1) }; }); };
export const depositEquivalent = (afterTaxPct, slabPct) => { const r = num(slabPct, "Your tax slab", 0, 45) * (1 + CESS_PCT / 100); return afterTaxPct === null ? null : afterTaxPct / (1 - r / 100); };

/** input: { bonds, settlement, economics?, slabPct? }
    bonds: [{ instrument, name, type, coupon, maturity, price | yieldPct, frequency?, face?, rating? }]. face is the rupee face value you hold. */
export function run(input) {
  need(input && typeof input === "object" && !Array.isArray(input), "Send an input object"); const settlement = date(input.settlement, "Settlement date"), all = rows(input.bonds, "bonds"), notes = [], slab = input.slabPct ?? 30, live = all.filter((b) => date(b.maturity, `${b.name ?? b.instrument}: maturity`) > settlement), gone = all.length - live.length;
  if (gone) notes.push(`${gone} ${gone === 1 ? "bond has" : "bonds have"} matured by the settlement date and ${gone === 1 ? "is" : "are"} left out.`);
  const records = live.map((b) => { const r = analyse(b, settlement, { slabPct: slab }); if (b.face !== undefined && b.face !== null) { r.face = num(b.face, `${r.name}: face value held`, 0); r.value = (r.face * r.full) / 100; } return r; });
  const points = records.filter((r) => r.type === "gsec" || r.type === "tbill").map((r) => ({ name: r.name, years: r.years, yieldPct: r.yieldPct })).sort((a, b) => a.years - b.years);
  for (const r of records) r.spreadBp = points.length > 1 && r.type !== "gsec" && r.type !== "tbill" ? 100 * ((r.type === "sdl" ? r.yieldPct : 200 * (Math.sqrt(1 + r.annualYieldPct / 100) - 1)) - curveAt(points, r.years)) : null;
  const eco = rows(input.economics ?? [], "economics").filter((e) => e.country === undefined || /^ind?(ia)?$/i.test(e.country)), latest = (name) => eco.filter((e) => e.indicator === name && Number.isFinite(e.value)).sort((a, b) => String(a.at ?? a.period).localeCompare(String(b.at ?? b.period))).at(-1) ?? null, rate = latest("Policy rate"), stored = POLICY[0].from <= settlement ? inForce(POLICY, settlement) : null, inflation = latest("CPI"), policyPct = rate?.value ?? stored?.repo ?? null;
  const ten = points.length > 1 && points.at(-1).years >= 9 ? curveAt(points, 10) : null, one = points.length > 1 && points[0].years <= 1.1 ? curveAt(points, 1) : null, held = records.filter((r) => r.value > 0), value = sum(held, (r) => r.value), w = (f) => (value ? sum(held, (r) => r.value * f(r)) / value : null), calendar = new Map();
  for (const r of held) for (const x of r.flows) { const c = calendar.get(x.date) ?? calendar.set(x.date, { date: x.date, interest: 0, principal: 0, from: [] }).get(x.date); c.interest += (x.interest * r.face) / 100; c.principal += (x.principal * r.face) / 100; c.from.push(r.name); }
  return { summary: { settlement, bonds: records.length, policyPct, policyFrom: rate ? "economics" : stored ? stored.from : null, tenYearPct: ten, slopeBp: ten !== null && one !== null ? 100 * (ten - one) : null, inflationPct: inflation && /%|percent/i.test(inflation.unit ?? "%") ? inflation.value : null, value, yieldPct: w((r) => r.annualYieldPct), modified: w((r) => r.modified), pv01: sum(held, (r) => (r.pv01 * r.face) / 100) }, records: records.sort((a, b) => a.maturity.localeCompare(b.maturity)), curve: points, calendar: [...calendar.values()].sort((a, b) => a.date.localeCompare(b.date)), notes };
}
