/* Bloom 05, stock screening. Pure rules: no network, no storage, no clock. */
import { need, rows, num, text, dailyBars, mean, median } from "../../shared/lib.js";
import { statementIndex, fundamentals } from "../../shared/fundamentals.js";
import { SIZE_CUTOFFS } from "./rules.js";

/* unit: inr (rupees), price, pct, x (times), text */
export const METRICS = {
  price: ["Price", "price"], marketCap: ["Market cap", "inr"], size: ["Size", "text"], sector: ["Sector", "text"],
  pe: ["P/E", "x"], pb: ["P/B", "x"], ps: ["Price to sales", "x"], evEbitda: ["EV/EBITDA", "x"], earningsYield: ["Earnings yield", "pct"],
  revenue: ["Revenue, 4 quarters", "inr"], profit: ["Profit, 4 quarters", "inr"], quarterRevenue: ["Revenue, latest quarter", "inr"], quarterProfit: ["Profit, latest quarter", "inr"],
  roe: ["ROE", "pct"], roce: ["ROCE", "pct"], operatingMargin: ["Operating margin", "pct"], netMargin: ["Net margin", "pct"],
  salesGrowth: ["Sales growth, yearly", "pct"], profitGrowth: ["Profit growth, yearly", "pct"], quarterSalesGrowth: ["Quarter sales growth, yearly", "pct"], quarterProfitGrowth: ["Quarter profit growth, yearly", "pct"],
  debtToEquity: ["Debt to equity", "x"], interestCover: ["Interest cover", "x"],
  return1m: ["1-month return", "pct"], return3m: ["3-month return", "pct"], return1y: ["1-year return", "pct"], fromHigh: ["Below 52-week high", "pct"], above200: ["Above 200-day average", "pct"], turnover: ["Daily turnover", "inr"],
  promoters: ["Promoter holding", "pct"], pledged: ["Promoter shares pledged", "pct"], fpi: ["Foreign holding", "pct"], dii: ["Domestic fund holding", "pct"], fpiChange: ["Foreign holding change", "pct"],
};
const ratio = (a, b, k = 1) => (Number.isFinite(a) && Number.isFinite(b) && b > 0 ? (k * a) / b : null);
const growth = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b > 0 ? 100 * (a / b - 1) : null); // no percentage from a loss or zero

export function measure({ quotes, statements = [], ownership = [], companies = [], metrics = [] }) {
  const bars = dailyBars(quotes ?? []), books = statementIndex(statements), owners = new Map(), info = new Map(), extra = new Map();
  for (const o of rows(ownership, "ownership")) { const id = text(o.instrument, "Ownership company"); owners.set(id, [...(owners.get(id) ?? []), o]); }
  for (const c of rows(companies, "companies")) info.set(text(c.key ?? c.instrument, "Company symbol"), c);
  for (const m of rows(metrics, "metrics")) extra.set(text(m.instrument, "Company symbol"), m);
  const ids = [...new Set([...info.keys(), ...bars.keys(), ...extra.keys()])].filter((id) => info.size === 0 || info.has(id) || extra.has(id));
  return ids.map((id) => {
    const s = bars.get(id) ?? [], last = s.at(-1), c = info.get(id), out = Object.fromEntries(Object.keys(METRICS).map((k) => [k, null]));
    Object.assign(out, { instrument: id, name: c?.name ?? extra.get(id)?.name ?? id.replace(/^[A-Z]+:/, ""), sector: c?.sector ?? null, asOf: last?.date ?? null, basis: null, period: null, lender: false });
    if (last) {
      out.price = last.close;
      const on = (days) => { const d = new Date(Date.parse(last.date) - days * 864e5).toISOString().slice(0, 10), p = s.filter((b) => b.date <= d).at(-1); return p && Date.parse(d) - Date.parse(p.date) <= 10 * 864e5 ? growth(last.close, p.close) : null; };
      out.return1m = on(30); out.return3m = on(91); out.return1y = on(365);
      const year = s.filter((b) => Date.parse(b.date) > Date.parse(last.date) - 365 * 864e5), full = Date.parse(last.date) - Date.parse(s[0].date) >= 358 * 864e5;
      if (full) out.fromHigh = Math.max(0, 100 * (1 - last.close / Math.max(...year.map((b) => b.high))));
      if (s.length >= 200) out.above200 = growth(last.close, mean(s.slice(-200).map((b) => b.close)));
      const v = s.slice(-20); if (v.length === 20 && v.every((b) => b.volume !== null)) out.turnover = mean(v.map((b) => b.volume * b.close));
    }
    const f = fundamentals(books.get(id), last?.date);
    if (f) {
      const { ttm: t, priorTtm: p, balance: b, latest: q, yearAgo: y } = f;
      out.basis = f.basis; out.period = q.period; out.lender = f.lender; out.quarterRevenue = q.revenue; out.quarterProfit = q.profit;
      out.quarterSalesGrowth = growth(q.revenue, y?.revenue); out.quarterProfitGrowth = growth(q.profit, y?.profit);
      const cap = (out.marketCap = last && f.shares ? last.close * f.shares : null);
      if (t) {
        out.revenue = t.revenue; out.profit = t.profit; out.netMargin = ratio(t.profit, t.revenue, 100); out.salesGrowth = growth(t.revenue, p?.revenue); out.profitGrowth = growth(t.profit, p?.profit);
        out.pe = t.profit > 0 ? ratio(cap, t.profit) : null; out.ps = ratio(cap, t.revenue); out.earningsYield = ratio(t.profit, cap, 100);
        if (b) out.roe = ratio(t.profit, b.equity, 100);
        // These do not describe a bank or finance company, whose debt is its raw material.
        if (!f.lender) { out.operatingMargin = ratio(t.operatingProfit, t.revenue, 100); out.interestCover = ratio(t.operatingProfit, t.interest); if (b) { out.roce = ratio(t.operatingProfit, b.equity + b.debt, 100); out.evEbitda = cap === null || b.cash === null ? null : ratio(cap + b.debt - b.cash, t.ebitda); } }
      }
      if (b) { out.pb = ratio(cap, b.equity); if (!f.lender) out.debtToEquity = ratio(b.debt, b.equity); }
    }
    const own = (owners.get(id) ?? []).filter((o) => !last || o.at === undefined || Date.parse(o.at) <= last.t + 864e5).sort((a, b) => String(b.period).localeCompare(String(a.period)));
    if (own[0]) { for (const k of ["promoters", "pledged", "fpi", "dii"]) out[k] = Number.isFinite(own[0][k]) ? own[0][k] : null; if (own[1] && Number.isFinite(own[1].fpi)) out.fpiChange = out.fpi === null ? null : Number((out.fpi - own[1].fpi).toFixed(4)); }
    for (const [k, v] of Object.entries(extra.get(id) ?? {})) if (k in METRICS && v !== null && v !== undefined) { if (METRICS[k][1] !== "text") num(v, `${METRICS[k][0]} for ${id}`); out[k] = v; }
    const cut = SIZE_CUTOFFS.filter((x) => !out.asOf || x.from <= out.asOf).at(-1) ?? null;
    if (cut && out.marketCap !== null && out.size === null) out.size = out.marketCap >= cut.large ? "Large" : out.marketCap >= cut.mid ? "Mid" : "Small";
    return out;
  });
}

/* ---- the filter language: roe > 15 and (pe < 20 or sector = "Energy") and marketCap >= 5000 cr ---- */
const ALIAS = { mcap: "marketCap", marketcapitalisation: "marketCap", marketcapitalization: "marketCap", sales: "revenue", netprofit: "profit", pat: "profit", opm: "operatingMargin", npm: "netMargin", de: "debtToEquity", dtoe: "debtToEquity", fii: "fpi", promoter: "promoters", promoterholding: "promoters", pledge: "pledged", cmp: "price", debtequity: "debtToEquity", pricetoearning: "pe", pricetobook: "pb", industry: "sector" };
const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const NAMES = new Map([...Object.keys(METRICS).flatMap((k) => [[plain(k), k], [plain(METRICS[k][0]), k]]), ...Object.entries(ALIAS)]);
export function parseQuery(source) {
  const src = text(source, "The filter"), tokens = [], re = /\s*(?:(>=|<=|!=|<>|==|[<>=()])|"([^"]*)"|'([^']*)'|((?:\d[\d,]*\.?\d*|\.\d+))\s*(crores?|cr|lakhs?|lacs?|%|x)?(?![a-z0-9])|(-)|((?:and|or|not)\b|[a-z][a-z0-9_/]*(?:\s+(?!(?:and|or|not)\b)[a-z0-9_/]+)*))/iy;
  while (re.lastIndex < src.trimEnd().length) {
    const at = re.lastIndex, m = re.exec(src);
    need(m, `The filter can't be read near "${src.slice(at, at + 20).trim()}"`);
    if (m[1]) tokens.push({ t: m[1] === "(" || m[1] === ")" ? m[1] : "op", v: { "==": "=", "<>": "!=" }[m[1]] ?? m[1] });
    else if (m[2] !== undefined || m[3] !== undefined) tokens.push({ t: "text", v: m[2] ?? m[3] });
    else if (m[4]) tokens.push({ t: "number", v: Number(m[4].replace(/,/g, "")) * (/^c/i.test(m[5] ?? "") ? 1e7 : /^l/i.test(m[5] ?? "") ? 1e5 : 1) });
    else if (m[6]) tokens.push({ t: "minus" });
    else if (/^(and|or|not)$/i.test(m[7])) tokens.push({ t: m[7].toLowerCase() });
    else tokens.push({ t: "word", v: m[7] });
  }
  let i = 0; const peek = (t) => tokens[i]?.t === t, take = (t) => (peek(t) ? tokens[i++] : null);
  function side() {
    if (take("minus")) { const n = take("number"); need(n, "A minus sign must be followed by a number"); return { value: -n.v }; }
    const k = tokens[i++]; need(k && ["number", "text", "word"].includes(k.t), "The filter stops where a measure or value was expected");
    if (k.t !== "word") return { value: k.v };
    const key = NAMES.get(plain(k.v)); return key ? { metric: key } : { value: k.v, loose: true };
  }
  function test() {
    if (take("(")) { const e = either(); need(take(")"), "A bracket is not closed"); return e; }
    if (take("not")) return { not: test() };
    const a = side(), op = take("op"), b = op && side();
    need(op, `Add a comparison such as > 15 after "${a.metric ? METRICS[a.metric][0] : a.value}"`);
    need(a.metric || b.metric, `"${a.value}" is not a measure this tool knows`);
    for (const [x, y] of [[a, b], [b, a]]) if (!x.metric) { const words = METRICS[y.metric][1] === "text"; need(words === (typeof x.value === "string"), x.loose ? `"${x.value}" is not a measure this tool knows` : words ? `${METRICS[y.metric][0]} is compared with words in quotes` : `${METRICS[y.metric][0]} is compared with a number`); if (words) need(["=", "!="].includes(op.v), `Use = or != with ${METRICS[y.metric][0]}`); }
    return { a, b, op: op.v };
  }
  function both() { let l = test(); while (take("and")) l = { and: [l, test()] }; return l; }
  function either() { let l = both(); while (take("or")) l = { or: [l, both()] }; return l; }
  const tree = either(); need(i === tokens.length, `The filter has something extra near "${tokens[i]?.v ?? tokens[i]?.t}". Join conditions with and, or`);
  return tree;
}
/* true, false, or null when a needed value is missing. Missing data never counts as a match. */
export function check(tree, row) {
  if (tree.not) { const v = check(tree.not, row); return v === null ? null : !v; }
  if (tree.and) { const [a, b] = tree.and.map((t) => check(t, row)); return a === false || b === false ? false : a === null || b === null ? null : true; }
  if (tree.or) { const [a, b] = tree.or.map((t) => check(t, row)); return a || b ? true : a === null || b === null ? null : false; }
  let [x, y] = [tree.a, tree.b].map((s) => (s.metric ? row[s.metric] : s.value));
  if (x === null || y === null || x === undefined || y === undefined) return null;
  if (typeof x === "string") { x = x.trim().toLowerCase(); y = String(y).trim().toLowerCase(); }
  return { ">": x > y, "<": x < y, ">=": x >= y, "<=": x <= y, "=": x === y, "!=": x !== y }[tree.op];
}
const clauses = (t) => (t.and ? t.and.flatMap(clauses) : [t]);
const shown = (s) => (s.metric ? METRICS[s.metric][0] : typeof s.value === "number" && s.value >= 1e7 ? `${s.value / 1e7} crore` : String(s.value));
export const describe = (t) => (t.not ? `not (${describe(t.not)})` : t.and ? t.and.map(describe).join(" and ") : t.or ? `(${t.or.map(describe).join(" or ")})` : `${shown(t.a)} ${t.op} ${shown(t.b)}`);

export const PRESETS = [
  { name: "Quality", query: "roe > 15 and roce > 15 and debtToEquity < 0.5" }, { name: "Value", query: "pe < 15 and pb < 2 and profit > 0" }, { name: "Growth", query: "salesGrowth > 12 and profitGrowth > 12" },
  { name: "Near 52-week high", query: "fromHigh < 10 and above200 > 0" }, { name: "Foreign funds adding", query: "fpiChange > 0 and fpi > 5" }, { name: "Pledged promoters", query: "pledged > 10" }, { name: "Low debt", query: "debtToEquity < 0.3 and interestCover > 5" },
];

/** input: { quotes, statements, ownership?, companies?, metrics?, query?, sector?, minRevenue?, sort?, descending? } */
export function run(input) {
  need(input && typeof input === "object" && !Array.isArray(input), "Send an input object");
  rows(input.quotes ?? (input.metrics ? [] : undefined), "quotes");
  const all = measure(input), parts = [];
  if (input.query?.trim?.()) parts.push(parseQuery(input.query));
  if (input.sector) parts.push({ a: { metric: "sector" }, op: "=", b: { value: text(input.sector, "Sector") } });
  if (input.minRevenue) parts.push({ a: { metric: "quarterRevenue" }, op: ">=", b: { value: num(input.minRevenue, "Minimum revenue", 0) } });
  const tree = parts.length ? parts.reduce((a, b) => ({ and: [a, b] })) : null, verdict = all.map((r) => (tree ? check(tree, r) : true));
  const sort = input.sort ?? "marketCap"; need(sort in METRICS || sort === "name", `Can't sort by ${sort}`);
  const dir = input.descending === false ? 1 : -1, records = all.filter((_, i) => verdict[i] === true).sort((a, b) => (a[sort] === null || b[sort] === null ? (a[sort] === null) - (b[sort] === null) : typeof a[sort] === "string" ? dir * -1 * b[sort].localeCompare(a[sort]) : dir * (a[sort] - b[sort])) || a.name.localeCompare(b.name));
  const sectors = [...new Set(all.map((r) => r.sector).filter(Boolean))].sort().map((sector) => { const g = all.filter((r) => r.sector === sector), mid = (k) => median(g.map((r) => r[k]).filter((v) => v !== null)); return { sector, companies: g.length, matches: records.filter((r) => r.sector === sector).length, pe: mid("pe"), pb: mid("pb"), roe: mid("roe"), salesGrowth: mid("salesGrowth") }; });
  return {
    summary: { companies: all.length, matches: records.length, missing: verdict.filter((v) => v === null).length, filter: tree ? describe(tree) : null, asOf: all.map((r) => r.asOf).filter(Boolean).sort().at(-1) ?? null },
    records, sectors, missing: all.filter((_, i) => verdict[i] === null).map((r) => ({ instrument: r.instrument, name: r.name })),
    conditions: tree ? clauses(tree).map((t) => { const v = all.map((r) => check(t, r)); return { condition: describe(t), pass: v.filter((x) => x === true).length, fail: v.filter((x) => x === false).length, missing: v.filter((x) => x === null).length }; }) : [], notes: [],
  };
}
