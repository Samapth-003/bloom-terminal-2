/* Bloom 06, company valuation. Pure rules: no network, no storage, no clock. Amounts are plain rupees. */
import { need, rows, num, positive, text, dailyBars, median, solve } from "../../shared/lib.js";
import { statementIndex, fundamentals } from "../../shared/fundamentals.js";

const ratio = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b > 0 ? a / b : null);

/* What the market pays today. Losses, gaps and negative equity leave a ratio blank. */
export function multiples({ price, shares, book }) {
  const { ttm, balance, lender } = book, cap = price * shares, net = balance && balance.cash !== null ? balance.debt - balance.cash : null, ev = lender || net === null ? null : cap + net;
  return { marketCap: cap, enterpriseValue: ev, netDebt: lender ? null : net, eps: ttm ? ttm.profit / shares : null, bookValue: balance ? balance.equity / shares : null,
    pe: ttm?.profit > 0 ? cap / ttm.profit : null, pb: ratio(cap, balance?.equity), ps: ratio(cap, ttm?.revenue), evEbitda: ratio(ev, ttm?.ebitda), roePct: balance && ttm && balance.equity > 0 ? (100 * ttm.profit) / balance.equity : null,
    freeCashFlow: ttm && ttm.operatingCashFlow !== null && ttm.capex !== null ? ttm.operatingCashFlow - ttm.capex : null };
}
export function costOfEquity({ riskFreePct, beta, premiumPct }) { return num(riskFreePct, "Risk-free rate", -5, 50) + num(beta, "Beta", 0, 5) * num(premiumPct, "Equity premium", 0, 30); }
export function wacc({ equityPct, debtPct, taxPct, equity, debt }) { const v = positive(equity, "Equity value") + num(debt, "Debt", 0); return (equityPct * equity + debtPct * (1 - taxPct / 100) * debt) / v; }

/* Two stages: growth holds for `hold` years, then falls in a straight line to the long-run rate by the last year.
   Cash flow is after-tax operating profit less the investment next year's growth needs, growth / return on new capital. */
export function dcf(a) {
  num(a.revenue, "Revenue", Number.MIN_VALUE); num(a.marginPct, "Operating margin", -100, 100); num(a.growthPct, "Growth", -50, 100); num(a.longGrowthPct, "Long-run growth", -5, 15); num(a.discountPct, "Discount rate", 0.1, 60); num(a.taxPct, "Tax rate", 0, 60); num(a.returnPct, "Return on new capital", 0.1, 200); num(a.years ?? 10, "Years", 2, 30); num(a.hold ?? 5, "Years of steady growth", 0, a.years ?? 10); positive(a.shares, "Number of shares"); num(a.netDebt ?? 0, "Net debt");
  need(a.discountPct - a.longGrowthPct >= 1, "The discount rate must be at least 1 point above long-run growth. Closer than that, the answer is meaningless");
  need(a.longGrowthPct < a.returnPct, "The return on new capital must be above long-run growth");
  const years = a.years ?? 10, hold = a.hold ?? 5, flows = []; let revenue = a.revenue, factor = 1, present = 0;
  const target = a.targetMarginPct ?? a.marginPct, pace = (y) => (y <= hold ? a.growthPct : y >= years ? a.longGrowthPct : a.growthPct + ((a.longGrowthPct - a.growthPct) * (y - hold)) / (years - hold));
  for (let y = 1; y <= years; y++) {
    const growth = pace(y), ahead = y === years ? a.longGrowthPct : pace(y + 1), margin = a.marginPct + ((target - a.marginPct) * y) / years;
    revenue *= 1 + growth / 100; factor /= 1 + a.discountPct / 100;
    const ebit = (revenue * margin) / 100, profit = ebit - Math.max(ebit, 0) * (a.taxPct / 100), cash = profit - Math.max(profit, 0) * (ahead / a.returnPct); // this year pays for next year's growth
    present += cash * factor; flows.push({ year: y, growthPct: growth, revenue, marginPct: margin, profit, cash, present: cash * factor });
  }
  const g = a.longGrowthPct / 100, next = flows.at(-1).profit * (1 + g), terminal = (next * (1 - a.longGrowthPct / a.returnPct)) / (a.discountPct / 100 - g), terminalPresent = terminal * factor;
  const firm = present + terminalPresent, equity = firm - (a.netDebt ?? 0);
  return { flows, explicit: present, terminal, terminalPresent, terminalSharePct: firm > 0 ? (100 * terminalPresent) / firm : null, firm, equity, perShare: equity / a.shares };
}
/* For banks and finance companies: book value plus the profit above what shareholders require. */
export function excessReturn(a) {
  positive(a.equity, "Equity"); num(a.roePct, "ROE", -50, 100); num(a.longRoePct, "Long-run ROE", -50, 100); num(a.discountPct, "Cost of equity", 0.1, 60); num(a.payoutPct, "Dividend payout", 0, 100); num(a.longGrowthPct, "Long-run growth", -5, 15); positive(a.shares, "Number of shares"); num(a.years ?? 10, "Years", 1, 30);
  need(a.discountPct - a.longGrowthPct >= 1, "The cost of equity must be at least 1 point above long-run growth");
  const years = a.years ?? 10, flows = []; let book = a.equity, factor = 1, sum = 0;
  for (let y = 1; y <= years; y++) {
    const roe = a.roePct + ((a.longRoePct - a.roePct) * (y - 1)) / Math.max(1, years - 1), profit = (book * roe) / 100, excess = profit - (book * a.discountPct) / 100; factor /= 1 + a.discountPct / 100; sum += excess * factor;
    flows.push({ year: y, book, roePct: roe, profit, excess, present: excess * factor }); book += profit - Math.max(profit, 0) * (a.payoutPct / 100);
  }
  const terminal = (book * (a.longRoePct - a.discountPct)) / (a.discountPct - a.longGrowthPct), terminalPresent = terminal * factor, equity = a.equity + sum + terminalPresent;
  return { flows, explicit: sum, terminalPresent, terminalSharePct: null, equity, perShare: equity / a.shares };
}
/* The steady growth the current price already assumes. Null when no rate in range explains it. */
export function impliedGrowth(a, price) { positive(price, "Price"); return solve((g) => dcf({ ...a, growthPct: g }).perShare - price, -30, 60, 1e-9); }
export function impliedRoe(a, price) { positive(price, "Price"); return solve((r) => excessReturn({ ...a, roePct: r, longRoePct: r }).perShare - price, -20, 60, 1e-9); }
export function grid(f, a, rowKey, rowSteps, colKey, colSteps) {
  return rowSteps.map((dr) => ({ row: a[rowKey] + dr, cells: colSteps.map((dc) => { try { return { col: a[colKey] + dc, value: f({ ...a, [rowKey]: a[rowKey] + dr, [colKey]: a[colKey] + dc }).perShare }; } catch { return { col: a[colKey] + dc, value: null }; } }) }));
}
/* Values the company at the middle ratio of others, leaving itself out. */
export function peers(list, id, sector) {
  const me = list.find((x) => x.instrument === id), pool = list.filter((x) => x.instrument !== id && (!sector || x.sector === sector));
  return [["P/E", "pe", (m) => (me.eps > 0 ? m * me.eps : null)], ["P/B", "pb", (m) => (me.bookValue > 0 ? m * me.bookValue : null)], ["EV/EBITDA", "evEbitda", (m) => (me.ebitda > 0 && me.netDebt !== null ? (m * me.ebitda - me.netDebt) / me.shares : null)]].map(([name, k, value]) => {
    const v = pool.map((x) => x[k]).filter((x) => x !== null), mid = v.length ? median(v) : null, each = mid === null ? null : value(mid); return { name, own: me[k], middle: mid, companies: v.length, perShare: each !== null && each > 0 ? each : null };
  });
}

/** input: { quotes, statements, instrument, shares?, basis?, assumptions? }. records are the quarters used, newest first. */
export function run(input) {
  need(input && typeof input === "object" && !Array.isArray(input), "Send an input object");
  const bars = dailyBars(input.quotes), books = statementIndex(input.statements), id = text(input.instrument ?? [...bars.keys()].find((k) => books.has(k)) ?? "", "Company"), last = bars.get(id)?.at(-1);
  need(last, `There is no price for ${id}`);
  const book = fundamentals(books.get(id), last.date, input.basis); need(book, `There are no results for ${id} published by ${last.date}`);
  const shares = input.shares ?? book.shares; need(shares, "Enter the number of shares. The results do not include it"); positive(shares, "Number of shares");
  const m = multiples({ price: last.close, shares, book }), notes = [];
  if (!book.ttm) notes.push("Four quarters in a row are needed for yearly earnings. Ratios that use earnings are blank.");
  if (!book.balance) notes.push("No recent balance sheet. Indian companies publish one with the September and March quarters. Ratios that use debt or equity are blank.");
  if (book.lender) notes.push("This is a lender. It is valued on book value and return on equity, because debt is its raw material.");
  const all = [...bars].flatMap(([k, s]) => { const b = fundamentals(books.get(k), s.at(-1).date, input.basis), n = k === id ? shares : b?.shares; if (!b || !n) return []; const x = multiples({ price: s.at(-1).close, shares: n, book: b }); return [{ instrument: k, sector: rows(input.companies ?? [], "companies").find((c) => c.key === k)?.sector ?? null, lender: b.lender, shares: n, ebitda: b.lender ? null : b.ttm?.ebitda ?? null, ...x }]; });
  let model = null;
  if (input.assumptions) { const a = { shares, netDebt: m.netDebt ?? 0, revenue: book.ttm?.revenue, equity: book.balance?.equity, ...input.assumptions }; model = book.lender ? excessReturn(a) : dcf(a); }
  const graham = m.eps > 0 && m.bookValue > 0 ? Math.sqrt(22.5 * m.eps * m.bookValue) : null;
  return { summary: { instrument: id, asOf: last.date, price: last.close, shares, basis: book.basis, lender: book.lender, balancePeriod: book.balance?.period ?? null, ...m, graham, modelPerShare: model?.perShare ?? null }, records: book.quarters.map(({ t, ...q }) => q), book: { ttm: book.ttm, priorTtm: book.priorTtm, balance: book.balance }, peers: all, model, notes };
}
