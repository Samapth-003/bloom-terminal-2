import { formatINR, formatINRCompact, formatNumber, formatPercent, formatQuarter } from "../../shared/bloom-core.js";
import { change, h, lineChart, notice, table } from "./ui.js";
import { choose, facts, instrumentsOf, panel, sourceLine, startPage, symbol } from "./kit.js";
import * as rules from "./index.js";

const pick = { instrument: null, basis: null };
const money = (v) => formatINRCompact(v);
const times = (v) => (v === null ? "–" : `${formatNumber(v, 2)}×`);
const grow = (v) => (v === null ? "–" : change(v, formatPercent(v)));

startPage({
  rules,
  draw(ws, context) {
    const summary = rules.summarize(ws.records), all = instrumentsOf(ws.records);
    if (!all.length) return notice("There are no statements yet. Import a file or add a quarter below.");
    if (summary[context.instrument]) pick.instrument = context.instrument;
    if (!summary[pick.instrument]) pick.instrument = all[0];
    const body = h("div", { class: "stack", style: { gap: "20px" } });
    const draw = () => {
      const s = summary[pick.instrument], available = ["consolidated", "standalone"].filter((b) => ws.records.some((r) => r.instrument === pick.instrument && r.basis === b));
      const basis = available.includes(pick.basis) ? pick.basis : s.basis;
      const list = rules.quarters(ws.records, pick.instrument, basis), q = list.at(-1), balance = list.findLast((x) => x.equity !== null), x = list.map((r) => formatQuarter(r.period));
      const record = ws.records.find((r) => r.uid === q.uid && r.instrument === pick.instrument);
      body.replaceChildren(
        h("div", { class: "form-grid" }, choose("Company", all.map((k) => [k, symbol(k)]), pick.instrument, (v) => { pick.instrument = v; draw(); }),
          available.length > 1 ? choose("Statement", [["consolidated", "Consolidated, with subsidiaries"], ["standalone", "Standalone, the company alone"]], basis, (v) => { pick.basis = v; draw(); }) : null),
        panel(`${symbol(pick.instrument)}, ${formatQuarter(q.period)}`, h("div", { class: "stack" },
          facts([["Revenue", money(q.revenue)], ["Against last year", grow(q.revenueYoY)], ["Profit after tax", money(q.profit)], ["Against last year", grow(q.profitYoY)], ["Net margin", formatPercent(q.netMargin, { plus: false })], q.operatingMargin !== null && ["Operating margin", formatPercent(q.operatingMargin, { plus: false })],
            q.interestCover !== null && ["Operating profit to interest", times(q.interestCover)], q.eps !== null && ["Earnings per share", formatINR(q.eps)], q.ttmRevenue !== null && ["Revenue, last four quarters", money(q.ttmRevenue)], q.ttmProfit !== null && ["Profit, last four quarters", money(q.ttmProfit)]]),
          balance ? h("div", { class: "stack" }, h("h3", {}, `Balance sheet at the end of ${formatQuarter(balance.period)}`), facts([["Shareholders' equity", money(balance.equity)], ["Debt", money(balance.debt)], balance.debtToEquity !== null && ["Debt to equity", times(balance.debtToEquity)], balance.returnOnEquity !== null && ["Return on equity, four quarters", formatPercent(balance.returnOnEquity, { plus: false })]]))
            : h("p", { class: "muted" }, "No balance sheet yet. Companies publish one with the September and March quarters."),
          q.versions > 1 ? notice(`The company published this quarter ${q.versions} times. The latest version is shown.`) : null, sourceLine(record)), { side: h("span", { class: "small muted" }, basis === "consolidated" ? "Consolidated" : "Standalone") }),
        h("div", { class: "cols two" }, panel("Revenue", lineChart({ label: "Revenue by quarter, ₹ crore", x, series: [{ name: "Revenue", values: list.map((r) => r.revenue / 1e7) }], format: (v) => money(v * 1e7) }), { side: h("span", { class: "small muted" }, "₹ crore") }),
          panel("Profit after tax", lineChart({ label: "Profit by quarter, ₹ crore", x, series: [{ name: "Profit", values: list.map((r) => r.profit / 1e7) }], format: (v) => money(v * 1e7) }), { side: h("span", { class: "small muted" }, "₹ crore") })),
        panel("All quarters", table({ caption: "Quarterly statements", rows: [...list].reverse(), columns: [{ label: "Quarter", cell: (r) => formatQuarter(r.period) }, { label: "Revenue", right: true, cell: (r) => money(r.revenue) }, { label: "On quarter", right: true, cell: (r) => grow(r.revenueQoQ) }, { label: "On year", right: true, cell: (r) => grow(r.revenueYoY) }, { label: "Profit", right: true, cell: (r) => money(r.profit) }, { label: "Net margin", right: true, cell: (r) => formatPercent(r.netMargin, { plus: false }) }] }), { flush: true }),
        panel("Compare companies", table({ caption: "Latest quarter of each company", rows: all.map((k) => ({ k, ...summary[k] })), columns: [{ label: "Company", sort: (r) => r.k, cell: (r) => symbol(r.k) }, { label: "Quarter", sort: (r) => r.period, cell: (r) => formatQuarter(r.period) }, { label: "Revenue", right: true, sort: (r) => r.revenue, cell: (r) => money(r.revenue) }, { label: "On year", right: true, sort: (r) => r.revenueYoY, cell: (r) => grow(r.revenueYoY) }, { label: "Net margin", right: true, sort: (r) => r.netMargin, cell: (r) => formatPercent(r.netMargin, { plus: false }) }, { label: "Debt to equity", right: true, sort: (r) => r.debtToEquity, cell: (r) => times(r.debtToEquity) }, { label: "Return on equity", right: true, sort: (r) => r.returnOnEquity, cell: (r) => formatPercent(r.returnOnEquity, { plus: false }) }] }), { flush: true }));
    };
    draw();
    return body;
  },
  form: { title: "Add a quarter by hand", fields: { instrument: { label: "Company", example: "RELIANCE", keep: true }, period: { label: "Quarter", example: "Q3 FY27" }, basis: { label: "Statement", names: { consolidated: "Consolidated", standalone: "Standalone" }, keep: true }, revenue: { label: "Revenue (₹ crore)", crore: true }, profit: { label: "Profit after tax (₹ crore)", crore: true }, operatingProfit: { label: "Operating profit (₹ crore)", crore: true }, interest: { label: "Interest (₹ crore)", crore: true }, debt: { label: "Debt (₹ crore)", crore: true }, equity: { label: "Equity (₹ crore)", crore: true }, eps: { label: "Earnings per share (₹)" }, at: { label: "Published, time in India", required: false }, sourceUrl: { label: "Link to the filing", required: false } } },
  about: h("p", {}, "Companies publish results on their own websites and through NSE and BSE. Copy the figures from the filing, or import a CSV. A column named “revenue (crore)” is converted to rupees for you."),
});
