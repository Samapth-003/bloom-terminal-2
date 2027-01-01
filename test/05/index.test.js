import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { run, parseQuery, check, measure, PRESETS, METRICS } from "../../functions/05/index.js";
import { fundamentals, statementIndex, readStatements } from "../../shared/fundamentals.js";
const sample = JSON.parse(readFileSync(new URL("../../functions/05/sample.json", import.meta.url)));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`), bad = (f, re) => assert.throws(f, (e) => e.code === "INVALID_INPUT" && (!re || re.test(e.message)));
const Q = (period, o = {}) => ({ instrument: "SAMPLE:A", period, at: "2026-11-01T18:00:00+05:30", revenue: 100, profit: 10, ...o });
const quote = { instrument: "SAMPLE:A", at: "2026-12-30T15:30:00+05:30", price: 50 };
const four = ["FY2027-Q2", "FY2027-Q1", "FY2026-Q4", "FY2026-Q3"].map((p) => Q(p));

test("ratios from four quarters", () => {
  const [r] = measure({ quotes: [quote], statements: [{ ...four[0], equity: 200, debt: 50, cash: 10, shares: 12, operatingProfit: 15, ebitda: 20, interest: 3 }, ...four.slice(1).map((q) => ({ ...q, operatingProfit: 15, ebitda: 20, interest: 3 }))] });
  near(r.marketCap, 600); near(r.pe, 15); near(r.pb, 3); near(r.roe, 20); near(r.roce, 24); near(r.evEbitda, 8); near(r.debtToEquity, 0.25); near(r.interestCover, 5);
});
test("gaps, losses and missing balance sheets stay blank", () => {
  const gap = measure({ quotes: [quote], statements: [four[0], four[1], four[3], Q("FY2026-Q2")] })[0]; assert.equal(gap.pe, null); assert.equal(gap.revenue, null); assert.equal(gap.quarterRevenue, 100);
  const loss = measure({ quotes: [quote], statements: four.map((q) => ({ ...q, profit: -5, shares: 1, equity: -10, debt: 1 })) })[0]; assert.equal(loss.pe, null); assert.equal(loss.pb, null); assert.equal(loss.roe, null);
});
test("the two bases are never mixed and later filings are not used early", () => {
  const s = [...four.slice(0, 2).map((q) => ({ ...q, basis: "consolidated" })), ...four.map((q) => ({ ...q, basis: "standalone", profit: 1 }))];
  const f = fundamentals(statementIndex(s).get("SAMPLE:A")); assert.equal(f.basis, "consolidated"); assert.equal(f.ttm, null);
  assert.equal(measure({ quotes: [quote], statements: [{ ...four[0], at: "2027-01-10T18:00:00+05:30" }] })[0].quarterRevenue, null);
});
test("a corrected filing replaces the first one", () => assert.equal(measure({ quotes: [quote], statements: [four[0], { ...four[0], revenue: 120, at: "2026-11-20T18:00:00+05:30" }] })[0].quarterRevenue, 120));
test("lenders do not get debt ratios", () => { const r = run(sample).records.find((x) => x.name === "Vedin Finance"); assert.equal(r.debtToEquity, null); assert.equal(r.roce, null); assert.ok(r.roe > 0); assert.ok(r.pb > 0); });
test("filters: thresholds, units, brackets and words", () => {
  const row = { roe: 15, pe: 20, marketCap: 5000e7, sector: "Energy", pledged: null, salesGrowth: -3 }, t = (q) => check(parseQuery(q), row);
  assert.equal(t("roe >= 15"), true); assert.equal(t("roe > 15"), false); assert.equal(t("market cap >= 5,000 cr"), true); assert.equal(t("marketCap > 5000 crore"), false); assert.equal(t("sector = 'energy'"), true); assert.equal(t("salesGrowth > -5"), true);
  assert.equal(t("roe > 20 or pe < 25 and sector = \"Energy\""), true); assert.equal(t("(roe > 20 or pe < 25) and sector != \"Energy\""), false); assert.equal(t("15 <= roe"), true); assert.equal(t("not roe > 15"), true); assert.equal(t("P/E <= 20x"), true);
});
test("missing values are unknown, not failures and not matches", () => {
  const row = { pledged: null, roe: 10 }, t = (q) => check(parseQuery(q), row);
  assert.equal(t("pledged < 5"), null); assert.equal(t("pledged < 5 and roe > 20"), false); assert.equal(t("pledged < 5 or roe > 5"), true); assert.equal(t("not pledged < 5"), null);
});
test("mistakes in a filter are explained", () => {
  bad(() => parseQuery("roe >"), /stops/); bad(() => parseQuery("banana > 3"), /banana/); bad(() => parseQuery("roe > 3 pe < 2"), /measure|extra|number/); bad(() => parseQuery("(roe > 3"), /bracket/); bad(() => parseQuery("roe"), /comparison/); bad(() => parseQuery("sector > 3"), /words/); bad(() => parseQuery("roe > high"), /high/); bad(() => parseQuery("roe > 3; drop"), /near/); bad(() => parseQuery("  "));
});
test("every preset runs and every label can be typed", () => { for (const p of PRESETS) run({ ...sample, query: p.query }); for (const [k, [label, unit]] of Object.entries(METRICS)) if (/^[a-z][a-z0-9 /]*$/i.test(label)) assert.equal(parseQuery(`${label} = ${unit === "text" ? '"a"' : 1}`).a.metric, k); });
test("sector, minimum revenue at the exact amount, and no matches", () => {
  const all = run(sample).records, one = all.find((r) => r.sector === "Technology");
  assert.equal(run({ ...sample, sector: "Technology", minRevenue: one.quarterRevenue }).summary.matches, 1); assert.equal(run({ ...sample, sector: "Technology", minRevenue: one.quarterRevenue + 1 }).summary.matches, 0);
});
test("a ready-made table can be screened", () => { const r = run({ metrics: [{ instrument: "NSE:AAA", pe: 12, roe: 20 }, { instrument: "NSE:BBB", pe: 30 }], query: "pe < 15" }); assert.deepEqual(r.records.map((x) => x.name), ["AAA"]); });
test("statement files need a unit and accept both quarter styles", () => {
  const [r] = readStatements([{ Symbol: "INFY", Quarter: "Q3 FY27", "Amounts in": "crore", Revenue: "1,000.5", "Net profit": "(20)" }]); assert.equal(r.revenue, 10005000000); assert.equal(r.profit, -200000000); assert.equal(r.period, "FY2027-Q3"); assert.equal(r.at.slice(0, 10), "2026-12-31");
  bad(() => readStatements([{ Symbol: "INFY", Quarter: "Q3 FY27", Revenue: "1", "Net profit": "1" }]), /Amounts in/); bad(() => readStatements([{ Symbol: "INFY", Quarter: "2026-Q3", "Amounts in": "crore", Revenue: "1", "Net profit": "1" }]), /quarter/);
});
test("sample data: repeatable, unchanged and finite", () => { const c = structuredClone(sample), a = run(sample); assert.deepEqual(run(sample), a); assert.deepEqual(sample, c); assert.equal(a.summary.matches, 6); JSON.stringify(a, (k, v) => { if (typeof v === "number") assert.ok(Number.isFinite(v), k); return v; }); });
test("bad input is refused", () => { bad(() => run(null)); bad(() => run({})); bad(() => run({ quotes: [quote], statements: [Q("2026-Q3")] })); });
