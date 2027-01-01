/* Reads quarterly statements (function 03 records). One basis at a time, and only what was public by the cutoff day. */
import { need, rows, num, text, istDay, time, mapColumns, toInstrument, parseDate } from "./lib.js";
import { isQuarter, shiftQuarter, quarterRange, formatQuarter } from "./bloom-core.js";

const FLOWS = ["revenue", "profit", "operatingProfit", "ebitda", "interest", "depreciation", "operatingCashFlow", "capex"];
const total = (list, k) => (list.every((q) => Number.isFinite(q?.[k])) ? list.reduce((s, q) => s + q[k], 0) : null);

export function statementIndex(statements) {
  const all = new Map();
  rows(statements, "statements").forEach((r, i) => {
    const id = text(r.instrument, "Statement company"), where = `Statement ${i + 1}, ${id}`;
    need(isQuarter(r.period), `${where}: use a financial quarter such as FY2027-Q3`);
    num(r.revenue, `${where}: revenue`); num(r.profit, `${where}: profit`);
    for (const k of [...FLOWS, "debt", "equity", "cash", "shares"]) if (r[k] !== undefined && r[k] !== null) num(r[k], `${where}: ${k}`);
    if (!all.has(id)) all.set(id, []);
    all.get(id).push({ ...r, basis: r.basis ?? "standalone", t: time(r.at, `${where}: publication time`) });
  });
  return all;
}
/* prefer: "consolidated" (default) or "standalone". Falls back to the other basis, never mixes them. */
export function fundamentals(list = [], cutoff = "9999-12-31", prefer = "consolidated") {
  const seen = list.filter((r) => istDay(r.t) <= cutoff), basis = seen.some((r) => r.basis === prefer) ? prefer : seen[0]?.basis ?? null;
  const byPeriod = new Map();
  for (const r of seen) if (r.basis === basis && (!byPeriod.has(r.period) || byPeriod.get(r.period).t <= r.t)) byPeriod.set(r.period, r);
  const quarters = [...byPeriod.values()].sort((a, b) => b.period.localeCompare(a.period));
  if (!quarters.length) return null;
  const latest = quarters[0], run = (from) => [0, 1, 2, 3].map((i) => byPeriod.get(shiftQuarter(from, -i))), year = run(latest.period), before = run(shiftQuarter(latest.period, -4));
  const sums = (q) => (q.every(Boolean) ? Object.fromEntries(FLOWS.map((k) => [k, total(q, k)])) : null);
  // A balance sheet older than three quarters says little about today.
  const sheet = quarters.find((q) => Number.isFinite(q.equity) && Number.isFinite(q.debt)), recent = sheet && sheet.period >= shiftQuarter(latest.period, -3) ? sheet : null;
  return { basis, latest, quarters, ttm: sums(year), priorTtm: sums(before), yearAgo: byPeriod.get(shiftQuarter(latest.period, -4)) ?? null, balance: recent && { period: recent.period, equity: recent.equity, debt: recent.debt, cash: Number.isFinite(recent.cash) ? recent.cash : null }, shares: quarters.find((q) => q.shares > 0)?.shares ?? null, lender: seen.some((q) => q.lender === true) };
}
/* Spreadsheet rows to records. Results are published in crore or lakh, so the unit must be stated. */
export function readStatements(records) {
  const n = { type: "number" };
  return mapColumns(records, {
    instrument: { names: ["Symbol", "Company"], required: true }, period: { names: ["Quarter", "Period"], required: true }, unit: { names: ["Amounts in", "Unit"], required: true }, at: { names: ["Published", "Result date", "Date"], type: "text" }, basis: { names: ["Basis"] },
    revenue: { names: ["Revenue", "Sales"], required: true, ...n }, profit: { names: ["Net profit", "PAT", "Profit"], required: true, ...n }, operatingProfit: { names: ["Operating profit", "EBIT"], ...n }, ebitda: { names: ["EBITDA"], ...n }, interest: { names: ["Interest", "Finance cost"], ...n }, depreciation: { names: ["Depreciation"], ...n },
    equity: { names: ["Equity", "Net worth"], ...n }, debt: { names: ["Debt", "Borrowings"], ...n }, cash: { names: ["Cash"], ...n }, shares: { names: ["Shares", "Number of shares"], ...n }, operatingCashFlow: { names: ["Operating cash flow"], ...n }, capex: { names: ["Capex"], ...n }, lender: { names: ["Lender"] },
  }).map((r, i) => {
    const u = r.unit.toLowerCase().replace(/[^a-z]/g, ""), k = /^(cr|crore|crores)$/.test(u) ? 1e7 : /^(lakh|lakhs|lac|lacs)$/.test(u) ? 1e5 : /^(rs|inr|rupee|rupees)$/.test(u) ? 1 : null;
    need(k, `Line ${i + 2}: "Amounts in" must be rupees, lakh or crore`);
    const p = quarter(r.period); need(p, `Line ${i + 2}: write the quarter as Q3 FY27 or FY2027-Q3`);
    const day = r.at ? parseDate(r.at) : quarterRange(p).end; need(day, `Line ${i + 2}: the published date can't be read`);
    const o = { instrument: toInstrument(r.instrument), period: p, basis: /^cons/i.test(r.basis ?? "") ? "consolidated" : "standalone", at: day + "T18:00:00+05:30" };
    for (const f of [...FLOWS, "equity", "debt", "cash"]) if (r[f] !== undefined) o[f] = r[f] * k;
    if (r.shares !== undefined) o.shares = r.shares;
    if (/^(y|yes|true|1)$/i.test(r.lender ?? "")) o.lender = true;
    return o;
  });
}
export function quarter(s) {
  const t = String(s).trim().toUpperCase(), a = t.match(/^FY\s?(\d{4}|\d{2})[\s-]*Q([1-4])$/), b = t.match(/^Q([1-4])[\s-]*FY\s?(\d{4}|\d{2})$/);
  if (!a && !b) return null;
  const y = a ? a[1] : b[2], q = a ? a[2] : b[1];
  return `FY${y.length === 2 ? "20" + y : y}-Q${q}`;
}
export const STATEMENT_COLUMNS = { Symbol: "NSE:INFY", Quarter: "Q3 FY27", Basis: "Consolidated", "Amounts in": "crore", Published: "2027-01-15", Revenue: "", "Net profit": "", "Operating profit": "", EBITDA: "", Interest: "", Depreciation: "", Equity: "", Debt: "", Cash: "", Shares: "", "Operating cash flow": "", Capex: "", Lender: "" };
export const STATEMENT_HELP = "One line per company per quarter. Say whether amounts are in rupees, lakh or crore in the Amounts in column. Shares is the plain number of shares. Put yes under Lender for banks and finance companies.";
export { formatQuarter };
