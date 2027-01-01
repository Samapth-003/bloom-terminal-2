import { formatNumber, formatPercent, formatQuarter } from "../../shared/bloom-core.js";
import { change, h, lineChart, notice, table } from "./ui.js";
import { choose, facts, instrumentsOf, panel, sourceLine, startPage, symbol } from "./kit.js";
import * as rules from "./index.js";

const pick = { instrument: null };
const NAMES = { promoters: "Promoters", fpi: "Foreign investors (FPI)", dii: "Domestic institutions (DII)", other: "Public and others" };
const pct = (v) => formatPercent(v, { plus: false });
const points = (v) => (v === null ? "–" : change(v, `${v > 0 ? "+" : ""}${formatNumber(v, 2)} pp`));

/** One whole in four parts. The list below carries every value, so colour is never needed to read it. */
const split = (r) => h("div", { class: "split", role: "img", "aria-label": rules.GROUPS.map((k) => `${NAMES[k]} ${pct(r[k])}`).join(", ") },
  rules.GROUPS.map((k, i) => (r[k] > 0 ? h("span", { style: { "flex-grow": String(r[k]), background: `var(--series-${i + 1})` } }) : null)));

startPage({
  rules,
  draw(ws, context) {
    const summary = rules.summarize(ws.records), all = instrumentsOf(ws.records);
    if (!all.length) return notice("There are no shareholding patterns yet. Import a file or add a quarter below.");
    if (summary[context.instrument]) pick.instrument = context.instrument;
    if (!summary[pick.instrument]) pick.instrument = all[0];
    const body = h("div", { class: "stack", style: { gap: "20px" } });
    const draw = () => {
      const s = summary[pick.instrument], list = rules.history(ws.records, pick.instrument), record = ws.records.find((r) => r.instrument === pick.instrument && r.uid === s.uid);
      body.replaceChildren(h("div", { class: "form-grid" }, choose("Company", all.map((k) => [k, symbol(k)]), pick.instrument, (v) => { pick.instrument = v; draw(); })),
        h("div", { class: "cols two" }, panel(`Who owns ${symbol(pick.instrument)}`, h("div", { class: "stack" }, split(s),
          h("ul", { class: "plain-list owners" }, rules.GROUPS.map((k, i) => h("li", {}, h("i", { style: { background: `var(--series-${i + 1})` }, "aria-hidden": "true" }), h("span", {}, NAMES[k]), h("b", { class: "num" }, pct(s[k])), h("span", { class: "right" }, points(s.changes[k]))))),
          h("p", { class: "small muted" }, "pp means percentage points, against the quarter before."),
          facts([["All institutions", pct(s.institutions)], s.mutualFunds !== null && ["Mutual funds", pct(s.mutualFunds)], s.insurance !== null && ["Insurance companies", pct(s.insurance)], s.pledged !== null && ["Promoter shares pledged", pct(s.pledged)], s.shareholders !== null && ["Shareholders", formatNumber(s.shareholders)]]), sourceLine(record)), { side: h("span", { class: "small muted" }, formatQuarter(s.period)) }),
        h("div", { class: "stack", style: { gap: "20px" } }, panel("Institutions over time", lineChart({ label: "Institutional holding in percent", x: list.map((r) => formatQuarter(r.period)), series: [{ name: "Foreign investors", values: list.map((r) => r.fpi) }, { name: "Domestic institutions", values: list.map((r) => r.dii) }], format: pct })),
          s.observations.length ? panel("Worth checking", h("ul", { class: "plain-list" }, s.observations.map((o) => h("li", {}, o.text)))) : null)),
        panel("All quarters", table({ caption: "Shareholding by quarter", rows: [...list].reverse(), columns: [{ label: "Quarter", cell: (r) => formatQuarter(r.period) }, ...rules.GROUPS.map((k) => ({ label: NAMES[k], right: true, cell: (r) => pct(r[k]) })), { label: "Pledged", right: true, cell: (r) => pct(r.pledged) }] }), { flush: true }),
        panel("Compare companies", table({ caption: "Latest shareholding of each company", rows: all.map((k) => ({ k, ...summary[k] })), columns: [{ label: "Company", sort: (r) => r.k, cell: (r) => symbol(r.k) }, { label: "Quarter", sort: (r) => r.period, cell: (r) => formatQuarter(r.period) }, { label: "Promoters", right: true, sort: (r) => r.promoters, cell: (r) => pct(r.promoters) }, { label: "Institutions", right: true, sort: (r) => r.institutions, cell: (r) => pct(r.institutions) }, { label: "Change", right: true, sort: (r) => r.changes.institutions, cell: (r) => points(r.changes.institutions) }, { label: "Pledged", right: true, sort: (r) => r.pledged, cell: (r) => pct(r.pledged) }] }), { flush: true }));
    };
    draw();
    return body;
  },
  form: { title: "Add a quarter by hand", fields: { instrument: { label: "Company", example: "RELIANCE", keep: true }, period: { label: "Quarter", example: "Q3 FY27" }, promoters: "Promoters (%)", fpi: "Foreign investors, FPI (%)", dii: "Domestic institutions, DII (%)", other: "Public and others (%)", mutualFunds: "Mutual funds, part of DII (%)", insurance: "Insurance, part of DII (%)", pledged: "Promoter shares pledged (%)", shareholders: "Number of shareholders", at: { label: "Published, time in India", required: false }, sourceUrl: { label: "Link to the filing", required: false } } },
  about: h("p", {}, "Every listed company files its shareholding pattern within 21 days of the quarter's end. Open the filing on the NSE, BSE or company website and copy the totals, or import a CSV."),
});
