/* Bloom 15, commodity monitoring. Pure rules: no network, no storage, no clock. Prices are rupees for the unit each exchange quotes. */
import { need, rows, num, positive, date, dailyBars, stdev, daysBetween, inForce } from "../../shared/lib.js";
import { CONTRACTS, COSTS, DUTY, JEWELLERY_GST, HALLMARK, MSP } from "./rules.js";

export const OUNCE = 31.1034768;
export const codeOf = (id) => { const s = String(id ?? "").split(":"); return ["MCX", "NCDEX", "SAMPLE"].includes(s[0]) ? s[1].replace(/(\d{2}[A-Z]{3}(FUT)?|FUT)$/, "") : null; };
const back = (b, n) => (b.length > n ? 100 * (b.at(-1).close / b.at(-1 - n).close - 1) : null);
export const quotedIn = (code) => { const c = CONTRACTS[code]; return c ? `${c.per === 1 ? "" : c.per + " "}${c.measure}` : null; };

/** input: { quotes, extra? }. extra adds contracts of your own: { CODE: { name, group, measure, lot, per, tick } } */
export function run(input) {
  need(input && typeof input === "object" && !Array.isArray(input), "Send an input object"); const notes = [], history = {}, known = { ...CONTRACTS, ...(input.extra ?? {}) }, records = [], skipped = [];
  for (const [id, b] of dailyBars(input.quotes)) { const code = codeOf(id); if (!code) continue; const c = known[code] ?? null; if (!c && id.startsWith("SAMPLE:")) continue; if (!c) skipped.push(code); const last = b.at(-1), y = b.slice(-252), r = b.slice(-21).map((x, i, a) => (i ? Math.log(x.close / a[i - 1].close) : 0)).slice(1), hi = Math.max(...y.map((x) => x.high)), lo = Math.min(...y.map((x) => x.low)), value = c ? (last.close * c.lot) / c.per : null, vol = r.length >= 10 ? stdev(r) : null; history[code] = b.map((x) => ({ date: x.date, price: x.close }));
    records.push({ instrument: id, code, name: c?.name ?? code, group: c?.group ?? "Other", quotedFor: c ? `${c.per === 1 ? "" : c.per + " "}${c.measure}` : null, price: last.close, date: last.date, changePct: back(b, 1), weekPct: back(b, 5), monthPct: back(b, 21), yearPct: back(b, 250), high: hi, low: lo, volatilityPct: vol === null ? null : 100 * vol * Math.sqrt(252), lotValue: value, tickValue: c ? (c.tick * c.lot) / c.per : null, usualDay: value && vol !== null ? value * vol : null }); }
  need(records.length, "There are no commodity prices. Use names such as MCX:GOLD"); if (skipped.length) notes.push(`No contract size is stored for ${skipped.join(", ")}, so the value of a lot is blank.`);
  const gold = records.find((r) => ["GOLD", "GOLDM", "GOLDTEN"].includes(r.code)), silver = records.find((r) => ["SILVER", "SILVERM", "SILVERMIC"].includes(r.code)), g = gold && silver ? { ratio: ratio(gold.price, silver.price), history: [] } : null; if (g) { const s = new Map(history[silver.code].map((x) => [x.date, x.price])); g.history = history[gold.code].filter((x) => s.has(x.date)).map((x) => ({ date: x.date, ratio: ratio(x.price, s.get(x.date)) })); }
  return { summary: { asOf: records.map((r) => r.date).sort().at(-1), commodities: records.length, goldSilver: g?.ratio ?? null }, records, history, goldSilver: g, notes };
}
/* Grams of silver that one gram of gold buys. Gold per 10 g, silver per kg. */
export const ratio = (gold10g, silverKg) => positive(gold10g, "Gold price") / 10 / (positive(silverKg, "Silver price") / 1000);

/* Profit on a futures trade after Indian taxes and fees. */
export function trade({ code, side, buy, sell, lots, brokerage = 0, farm = false }) {
  const c = CONTRACTS[code]; need(c, `${code} is not a contract on record`); need(side === "long" || side === "short", "Choose long or short"); positive(buy, "Buy price"); positive(sell, "Sell price"); positive(lots, "Lots"); num(brokerage, "Brokerage", 0); const q = (lots * c.lot) / c.per, B = q * buy, S = q * sell, k = COSTS, ctt = farm ? 0 : (S * k.ctt) / 100, exchange = ((B + S) * k.exchange) / 100, sebi = ((B + S) * k.sebi) / 100, stamp = (B * k.stamp) / 100, fees = 2 * brokerage, gst = ((fees + exchange + sebi) * k.gst) / 100, total = ctt + exchange + sebi + stamp + fees + gst;
  return { quantity: lots * c.lot, measure: c.measure, entryValue: side === "long" ? B : S, gross: S - B, ctt, exchange, sebi, stamp, brokerage: fees, gst, charges: total, net: S - B - total, perTick: (c.tick * lots * c.lot) / c.per, ticksToCover: total / ((c.tick * lots * c.lot) / c.per) };
}
/* What the world price works out to in India, in MCX terms, before GST. */
export function importPrice({ metal, usd, usdinr, date: d, dutyPct = null, premium = 0 }) { positive(usd, "World price"); positive(usdinr, "Dollar rate"); num(premium, "Premium", -1e6); const duty = metal === "gold" || metal === "silver" ? dutyPct ?? inForce(DUTY, date(d), "import duty").pct : dutyPct ?? 0; num(duty, "Import duty", 0, 100); const unit = { gold: 10 / OUNCE, silver: 1000 / OUNCE, crude: 1, gas: 1 }[metal]; need(unit, "Choose gold, silver, crude oil or natural gas"); const before = (usd + premium) * unit * usdinr; return { before, duty: (before * duty) / 100, price: before * (1 + duty / 100), dutyPct: duty }; }
/* A jeweller's bill. rate is for 10 g of pure gold, or 1 kg of pure silver. making: percent of metal value, or rupees a gram. */
export function jewellery({ metal = "gold", rate, grams, purity, makingType = "percent", making = 0, stones = 0, pieces = 1, oldGrams = 0, oldPurity = 916, oldCutPct = 0 }) {
  positive(rate, "Metal rate"); positive(grams, "Weight"); num(purity, "Purity", 1, 1000); num(making, "Making charge", 0); num(stones, "Stones", 0); num(pieces, "Pieces", 0, 1000); num(oldGrams, "Old weight", 0); num(oldCutPct, "Deduction", 0, 100); const gram = rate / (metal === "gold" ? 10 : 1000), pure = metal === "gold" && purity === 999 ? 1 : purity / 1000, metalValue = gram * pure * grams, work = makingType === "percent" ? (metalValue * making) / 100 : making * grams, hallmark = HALLMARK[metal] * pieces, hallmarkGst = (hallmark * HALLMARK.gst) / 100, taxable = metalValue + work + stones, gst = (taxable * JEWELLERY_GST) / 100, old = gram * (oldPurity / 1000) * oldGrams * (1 - oldCutPct / 100), total = taxable + gst + hallmark + hallmarkGst;
  return { ratePerGram: gram * pure, metalValue, making: work, stones, gst, hallmark, hallmarkGst, total, old, toPay: total - old, abovePct: 100 * (total / metalValue - 1), sellBack: metalValue };
}
/* Two months of the same contract. */
export function spread({ near, far, days }) { positive(near, "Near price"); positive(far, "Far price"); positive(days, "Days between"); return { gap: far - near, yearlyPct: 100 * (far / near - 1) * (365 / days) }; }
export const cropList = MSP.flatMap((s) => Object.entries(s.crops).map(([crop, price]) => ({ crop, season: s.season, price })));
/* Selling a crop: mandi price against the support price, and what is left after costs. */
export function crop({ crop: name, mandi, quintals, cost = 0, feesPct = 0 }) { const m = cropList.find((c) => c.crop === name); need(m, `${name} has no support price on record`); positive(mandi, "Mandi price"); positive(quintals, "Quantity"); num(cost, "Cost", 0); num(feesPct, "Mandi charges", 0, 100); const gross = mandi * quintals, fees = (gross * feesPct) / 100; return { msp: m.price, season: m.season, gapPct: 100 * (mandi / m.price - 1), gross, fees, net: gross - fees - cost, atMsp: m.price * quintals - cost, lost: Math.max(0, (m.price - mandi) * quintals + fees) }; }
