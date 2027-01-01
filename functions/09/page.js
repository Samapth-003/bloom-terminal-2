import { formatDate, formatINRCompact, formatNumber, formatPercent, istDate } from "../../shared/bloom-core.js";
import { change, clear, h, lineChart, notice, table } from "./ui.js";
import { choose, panel, sourceLine, startPage } from "./kit.js";
import * as rules from "./index.js";

const pick = { country: "IN", key: null };
const month = (p) => formatDate(`${p}-01`).slice(2);
const idOf = (s) => JSON.stringify([s.indicator, s.unit, s.base, s.frequency]);
const value = (v, s) => (v === null ? "–" : s.unit === "%" ? formatPercent(v, { plus: false }) : s.unit === "INR" ? formatINRCompact(v) : `${formatNumber(v, 2)}${s.unit === "index" ? "" : ` ${s.unit}`}`);
const delta = (v, unit) => (v === null ? null : unit === "pp" ? `${v > 0 ? "+" : ""}${formatNumber(v, 2)} percentage points` : formatPercent(v));
const when = (s, p) => (s.frequency === "quarter" ? `Quarter to ${month(p)}` : s.frequency === "decision" ? `Decision of ${month(p)}` : month(p));

startPage({
  rules, places: { official: "src/official.json" },
  draw(ws) {
    const countries = [...new Set(ws.records.map((r) => r.country))].sort();
    if (!countries.length) return notice("There are no figures yet. Import a file or add one below.");
    if (!countries.includes(pick.country)) pick.country = countries[0];
    const body = h("div", { class: "stack", style: { gap: "20px" } });
    const draw = () => {
      const all = rules.series(ws.records).filter((s) => s.country === pick.country);
      const rank = ["Retail inflation", "Policy rate", "Real GDP growth", "Industrial production", "Wholesale inflation", "CPI", "Food inflation", "WPI"];
      const order = (s) => (rank.indexOf(s.indicator) + 1 || 99);
      all.sort((a, b) => order(a) - order(b));
      if (!all.some((s) => idOf(s) === pick.key)) pick.key = idOf(all[0]);
      const s = all.find((x) => idOf(x) === pick.key), last = s.points.at(-1), before = s.points.at(-2), record = ws.records.find((r) => r.at === last.at && r.indicator === s.indicator && r.period === last.period);
      clear(body, countries.length > 1 ? choose("Country", countries, pick.country, (v) => { pick.country = v; draw(); }) : null,
        h("div", { class: "tiles" }, all.map((x) => { const l = x.points.at(-1), b = x.points.at(-2); return h("button", { type: "button", class: "tile", "aria-pressed": String(idOf(x) === pick.key), onclick: () => { pick.key = idOf(x); draw(); } },
          h("span", { class: "name" }, x.indicator), h("b", {}, value(l.value, x)), h("span", { class: "small muted" }, `${when(x, l.period)}${l.status === "provisional" ? ", provisional" : ""}`),
          b ? h("span", { class: "small" }, x.unit === "%" ? (l.value === b.value ? "No change" : `${l.value > b.value ? "Up" : "Down"} from ${value(b.value, x)}`) : l.yearChange === null ? `From ${value(b.value, x)}` : `${delta(l.yearChange, l.yearChangeUnit)} on a year ago`) : null); })),
        panel(s.indicator, h("div", { class: "stack" },
          h("p", {}, `${when(s, last.period)}: ${value(last.value, s)}. `, before ? `${when(s, before.period)}: ${value(before.value, s)}. ` : "", last.yearChange !== null ? `Against a year earlier: ${delta(last.yearChange, last.yearChangeUnit)}.` : ""),
          lineChart({ label: s.indicator, x: s.points.map((p) => p.period), series: [{ name: s.indicator, values: s.points.map((p) => p.value) }], format: (v) => value(v, s), formatX: month }),
          s.base ? h("p", { class: "small muted" }, `Base: ${s.base}. Figures on another base are kept as a separate series.`) : null, record ? sourceLine(record) : null)),
        panel("History", table({ caption: `${s.indicator} history`, rows: [...s.points].reverse(), step: 24, columns: [{ label: "Period", cell: (p) => when(s, p.period) }, { label: "Value", right: true, sort: (p) => p.value, cell: (p) => value(p.value, s) }, ...(s.points.some((p) => p.yearChange !== null) ? [{ label: "On a year ago", right: true, sort: (p) => p.yearChange, cell: (p) => (p.yearChange === null ? "–" : change(p.yearChange, delta(p.yearChange, p.yearChangeUnit).replace(" percentage points", " pp"))) }] : []),
          { label: "Status", cell: (p) => [p.status === "provisional" ? "Provisional" : p.status === "final" ? "Final" : "–", p.revisedFrom !== null ? `, revised from ${value(p.revisedFrom, s)}` : ""].join("") }, { label: "Published or first seen", cell: (p) => formatDate(istDate(p.at)) }] }), { flush: true }));
    };
    draw();
    return body;
  },
  form: { title: "Add a figure by hand", fields: { country: { label: "Country code", keep: true }, indicator: { label: "Indicator", example: "CPI", keep: true }, unit: { label: "Unit: %, index or INR", example: "index", keep: true }, period: { label: "Month", example: "2026-12" }, value: "Value", frequency: { label: "How often it is published", names: { month: "Monthly", quarter: "Quarterly", decision: "On decision days" }, keep: true }, base: { label: "Index base", example: "2024=100", keep: true }, status: { label: "Status", names: { provisional: "Provisional", final: "Final" } }, at: { label: "Published, time in India", required: false }, sourceName: { label: "Publisher", required: true }, sourceUrl: { label: "Link", required: false } }, defaults: { country: "IN" } },
  about: h("div", { class: "stack" }, h("p", {}, "The bundled figures were read from official releases on 1 January 2027. Each one names its release. A live service can fetch later figures from the statistics ministry. In the browser alone, import a CSV or type them in."),
    h("p", {}, "The statistics ministry offers free downloads and a free API at ", h("a", { href: "https://esankhyiki.mospi.gov.in/", target: "_blank", rel: "noopener noreferrer" }, "eSankhyiki"), ".")),
});
