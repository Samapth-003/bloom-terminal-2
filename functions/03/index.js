import { BloomError, defineRecord, f, percentChange, round, shiftQuarter, sumINR } from "../../shared/bloom-core.js";

/** One quarter's statement in plain rupees. Indian companies publish a balance sheet only with Q2 and Q4, so those fields are optional. */
export const record = defineRecord({
  period: f.quarter(),
  basis: f.oneOf("consolidated", "standalone"),
  revenue: f.number(0),
  profit: f.number(),
  operatingProfit: f.optional(f.number()),
  interest: f.optional(f.number(0)),
  eps: f.optional(f.number(-1e7, 1e7)),
  debt: f.optional(f.number(0)),
  equity: f.optional(f.number()),
  ebitda: f.optional(f.number()),
  depreciation: f.optional(f.number(0)),
  cash: f.optional(f.number(0)),
  shares: f.optional(f.integer(1)),
  operatingCashFlow: f.optional(f.number()),
  capex: f.optional(f.number(0)),
  lender: f.optional(f.boolean()),
  audited: f.optional(f.boolean()),
}, {
  refine(r) {
    if ((r.debt === undefined) !== (r.equity === undefined)) throw new BloomError("INVALID_INPUT", "Give debt and equity together, or leave both out", { field: "debt" });
  },
});
export const identity = (r) => [r.period, r.basis, r.at];

const ratio = (a, b, digits = 2) => (a !== undefined && b > 0 ? round((100 * a) / b, digits) : null);

/** Latest published version of each quarter, oldest quarter first. */
export function quarters(records, instrument, basis) {
  const chosen = new Map();
  const versions = new Map();
  for (const r of records) {
    if (r.instrument !== instrument || r.basis !== basis) continue;
    versions.set(r.period, (versions.get(r.period) ?? 0) + 1);
    const old = chosen.get(r.period);
    if (!old || Date.parse(r.at) > Date.parse(old.at) || (r.at === old.at && r.uid > old.uid)) chosen.set(r.period, r);
  }
  const at = (period) => chosen.get(period);
  return [...chosen.values()].sort((a, b) => (a.period < b.period ? -1 : 1)).map((r) => {
    const before = at(shiftQuarter(r.period, -1));
    const lastYear = at(shiftQuarter(r.period, -4));
    const four = [0, -1, -2, -3].map((n) => at(shiftQuarter(r.period, n)));
    const full = four.every(Boolean);
    const ttmProfit = full ? sumINR(four.map((x) => x.profit)) : null;
    return {
      period: r.period, at: r.at, uid: r.uid, source: r.source, quality: r.quality, versions: versions.get(r.period),
      revenue: r.revenue, profit: r.profit, operatingProfit: r.operatingProfit ?? null, eps: r.eps ?? null, debt: r.debt ?? null, equity: r.equity ?? null,
      netMargin: ratio(r.profit, r.revenue), operatingMargin: ratio(r.operatingProfit, r.revenue),
      interestCover: !r.lender && r.operatingProfit !== undefined && r.interest > 0 ? round(r.operatingProfit / r.interest, 2) : null,
      debtToEquity: !r.lender && r.debt !== undefined && r.equity > 0 ? round(r.debt / r.equity, 3) : null,
      revenueQoQ: before ? percentChange(r.revenue, before.revenue) : null,
      revenueYoY: lastYear ? percentChange(r.revenue, lastYear.revenue) : null,
      profitYoY: lastYear ? percentChange(r.profit, lastYear.profit) : null,
      ttmRevenue: full ? sumINR(four.map((x) => x.revenue)) : null, ttmProfit,
      returnOnEquity: full && r.equity > 0 ? round((100 * ttmProfit) / r.equity, 2) : null,
    };
  });
}

/** Latest quarter of each company. Consolidated figures are used when the company publishes them. The two are never mixed. */
export function summarize(records) {
  const out = {};
  for (const instrument of [...new Set(records.map((r) => r.instrument))].sort()) {
    const mine = records.filter((r) => r.instrument === instrument);
    const basis = mine.some((r) => r.basis === "consolidated") ? "consolidated" : "standalone";
    const history = quarters(mine, instrument, basis);
    const last = history.at(-1);
    const balance = history.findLast((q) => q.equity !== null);
    out[instrument] = { basis, ...last, balancePeriod: balance?.period ?? null, debtToEquity: balance?.debtToEquity ?? null, returnOnEquity: balance?.returnOnEquity ?? null, quarters: history.length };
  }
  return out;
}
