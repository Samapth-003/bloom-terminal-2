import { round, toUTC } from "../../shared/bloom-core.js";
import { makeId } from "../../shared/import.js";
import { series, shiftMonth } from "./index.js";

const API = "https://api.mospi.gov.in/api/", SITE = "https://esankhyiki.mospi.gov.in/";
const PUBLISHER = "Ministry of Statistics and Programme Implementation";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const QUARTER_END = { Q1: "06", Q2: "09", Q3: "12", Q4: "03" };

/** The rows of an answer. An empty list is allowed only where the caller expects one. */
function rowsOf(text, { empty = false } = {}) {
  let answer = null;
  try { answer = JSON.parse(text); } catch { /* reported below */ }
  if (answer?.statusCode !== true || !Array.isArray(answer.data)) throw new Error("The ministry's data service sent an answer this version does not understand");
  // A new index base would leave the old address empty, so an empty answer must not look like "nothing new".
  if (!answer.data.length && !empty) throw new Error("The ministry's data service returned no figures. The index base may have changed");
  return answer.data;
}
const number = (v) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "")) && Number.isFinite(Number(v)) ? Number(v) : null;
const month = (r) => { const m = MONTHS.indexOf(r.month) + 1; return m && /^\d{4}$/.test(r.year) ? `${r.year}-${String(m).padStart(2, "0")}` : null; };

/** Retail prices, all India, rural and urban together. `food` holds rows of the Food group. */
export function readCpi(general, food = []) {
  const common = { frequency: "month", base: "2024=100" }, out = [];
  const india = (r) => r.base_year === "2024" && r.state === "All India" && r.sector === "Combined" && !r.class && !r.item;
  for (const r of general) if (india(r) && r.division === "CPI (General)") {
    out.push({ indicator: "CPI", unit: "index", period: month(r), value: number(r.index), ...common });
    out.push({ indicator: "Retail inflation", unit: "%", period: month(r), value: number(r.inflation), ...common });
  }
  for (const r of food) if (india(r) && r.group === "Food") out.push({ indicator: "Food inflation", unit: "%", period: month(r), value: number(r.inflation), ...common });
  return out.filter((r) => r.period && r.value !== null);
}
export const readIip = (rows) => rows.filter((r) => r.base_year === "2022-23" && r.type === "General" && r.category === "General")
  .map((r) => ({ indicator: "Industrial production", unit: "index", period: month(r), value: number(r.index), frequency: "month", base: "2022-23=100" })).filter((r) => r.period && r.value !== null);

/** The service gives amounts at constant prices. Growth compares a quarter with the same quarter a year before. */
export function readGdp(rows) {
  const amounts = new Map();
  for (const r of rows) {
    const end = QUARTER_END[r.quarter], start = /^(\d{4})-\d{2}$/.exec(r.year)?.[1], value = number(r.constant_price);
    if (r.base_year === "2022-23" && r.indicator === "Gross Domestic Product" && end && start && value > 0) amounts.set(`${+start + (r.quarter === "Q4" ? 1 : 0)}-${end}`, value);
  }
  return [...amounts].filter(([period]) => amounts.has(shiftMonth(period, -12)))
    .map(([period, value]) => ({ indicator: "Real GDP growth", unit: "%", period, value: round((value / amounts.get(shiftMonth(period, -12)) - 1) * 100, 1), frequency: "quarter", base: "2022-23 prices" }));
}

/** Only figures that are new, or differ from the latest saved one. The service gives no release dates, so `at` is when a figure was first seen. */
export function newFigures(found, saved, now) {
  const key = (r, period) => JSON.stringify([r.indicator, r.unit, r.base, r.frequency, period]), known = new Map();
  for (const s of series(saved.filter((r) => r.country === "IN"))) for (const p of s.points) known.set(key(s, p.period), p.value);
  const at = toUTC(now);
  return found.filter((r) => known.get(key(r, r.period)) !== r.value)
    .map((r) => ({ uid: makeId([r.indicator, r.base, r.period, r.value, at]), country: "IN", at, source: { name: PUBLISHER, url: SITE }, quality: "reported", ...r }));
}

const terms = "Official figures, free and without an account. Name the ministry as the source.";
const source = (id, name, read) => ({ id, name, terms, minMinutes: 60, fetch: async ({ get, now, records }) => newFigures(await read((path, options) => get(`${API}${path}&Format=JSON`).then((text) => rowsOf(text, options)), now), records, now) });
const CPI = "cpi/getCPIData?base_year=2024&series=Current&state_code=1&sector_code=3";

export const SOURCES = [
  source("cpi", "Retail prices and inflation", async (rows, now) => {
    const food = [];
    // The Food group comes first in each month. Asking month by month keeps the answers small.
    for (let back = 1; back <= 4; back += 1) {
      const [year, m] = shiftMonth(now.slice(0, 7), -back).split("-");
      food.push(...await rows(`${CPI}&group_code=1&year=${year}&month_code=${+m}&limit=10`, { empty: true }));
    }
    return readCpi(await rows(`${CPI}&division_code=0&limit=100`), food);
  }),
  source("iip", "Industrial production", async (rows) => readIip(await rows("iip/getIIPMonthly?base_year=2022-23&type=General&limit=100"))),
  source("gdp", "Real GDP growth", async (rows) => readGdp(await rows("nas/getNASData?base_year=2022-23&series=Current&frequency_code=Quarterly&indicator_code=5&limit=100"))),
];
