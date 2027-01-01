/** Checks a buy and sell rule against past prices. Nothing is bought, and there is no play money. */
import { formatINR, formatPercent } from "../shared/bloom-core.js";
import { change, clear, h, notice, table } from "../shared/ui.js";
import * as data from "./data.js";
import { history } from "./extra.js";
import { chosen } from "./host.js";
import { mode, prefs } from "./prefs.js";
import { box, companyLink, dayText, groupName, nameOf, symbolOf } from "./screens.js";
import { ENTRIES, testRule } from "./tester-math.js";

const raw = { translate: "no" }, move = (v) => (v === null || v === undefined ? "–" : change(v, formatPercent(Math.abs(v), { plus: false }))), fresh = (type) => Object.fromEntries(ENTRIES[type].fields.map(([k, , v]) => [k, v]));
const WHY = { stop: "Stop", target: "Target", average: "Below average", time: "Time ran out" };
const VERDICT = {
  few: ["Too few trades to judge.", "Under 30 trades, luck decides. Test a whole group, or add a longer price history."],
  none: ["No sign of an advantage.", "Buying on any ordinary day, with the same exits, did as well or better."],
  luck: ["A small lead that could be luck.", "It beat buying on any day, but not clearly enough, or not in both halves of the period."],
  better: ["It beat buying on any day, in both halves.", "That is a good sign, not proof. Rules that worked often stop working, and the more rules you try, the more likely one looks good by chance."],
};
export function testerScreen({ leave }) {
  const key = `${mode}.tester`, saved = prefs.get(key, {}), s = { who: mode === "live" ? "NIFTY BANK" : "all", entry: { type: "above", ...fresh("above") }, stop: 5, target: 10, days: 20, average: null, cost: 0.35, files: false, ...saved };
  if (!ENTRIES[s.entry?.type]) s.entry = { type: "above", ...fresh("above") };
  const company = chosen(), choices = [...(company ? [["one", null]] : []), ...data.companies.groups.filter((g) => g.id !== "BANKS").map((g) => [g.id, groupName(g.id)]), ...(mode === "live" ? [["watch", "Watchlist"]] : [["all", "All sample companies"]])]; if (!choices.some(([v]) => v === s.who)) s.who = choices[0][0];
  const wrong = h("p", { class: "down small", role: "alert", hidden: true }), fields = h("div", { class: "form-grid" }); let result = null;
  const number = (label, value, set, { min = 0, max = 1000, step = "any", optional = false } = {}) => h("label", {}, label, h("input", { type: "number", inputmode: "decimal", min, max, step, value: value ?? "", placeholder: optional ? "None" : null, oninput: (e) => { const v = e.target.value.trim(); set(v === "" ? (optional ? null : NaN) : Number(v)); } }));
  const draw = () => clear(fields, ENTRIES[s.entry.type].fields.map(([k, label, , min, max]) => number(label, s.entry[k], (v) => { s.entry[k] = v; }, { min, max, step: k === "n" ? 1 : "any" })));
  const check = () => { for (const [k, label, , min, max] of ENTRIES[s.entry.type].fields) if (!(s.entry[k] >= min && s.entry[k] <= max && (k !== "n" || Number.isInteger(s.entry[k])))) return [label, min, max]; for (const [v, label, min, max, whole, optional] of [[s.stop, "Stop, percent below", 0.5, 50, false, true], [s.target, "Target, percent above", 0.5, 200, false, true], [s.days, "Longest stay, trading days", 1, 250, true, false], [s.average, "Sell on a close below the average of days", 2, 250, true, true], [s.cost, "Costs of buying and selling, percent", 0, 5, false, false]]) if (!(optional && v === null) && !(v >= min && v <= max && (!whole || Number.isInteger(v)))) return [label, min, max]; return null; };
  async function bars() {
    const keys = s.who === "one" ? [company] : s.who === "watch" ? prefs.get(`${mode}.watchlist`, []) : data.companies.groups.find((g) => g.id === s.who)?.members ?? null; let rows;
    if (mode === "sample") rows = (await (await fetch(new URL("../functions/20/sample.json", import.meta.url))).json()).quotes.filter((r) => !keys || keys.includes(r.instrument));
    else { rows = await data.prices({ instruments: keys, long: true }); if (!s.files) rows = rows.filter((r) => !/bhavcopy/i.test(r.source.name)); rows = rows.filter((r) => r.quality !== "live"); }
    const by = new Map(); for (const r of rows) { if (!by.has(r.instrument)) by.set(r.instrument, new Map()); const m = by.get(r.instrument), d = r.at.slice(0, 10); if (!m.has(d)) m.set(d, { date: d, open: r.open ?? r.price, high: r.high ?? r.price, low: r.low ?? r.price, close: r.price, volume: r.volume ?? null }); }
    const odd = mode === "live" ? new Set((await data.suspects()).map((x) => x.instrument)) : new Set(); return { all: new Map([...by].filter(([k]) => !odd.has(k)).map(([k, m]) => [k, [...m.values()].sort((a, b) => (a.date < b.date ? -1 : 1))])), odd: [...by.keys()].filter((k) => odd.has(k)).length };
  }
  const outcome = h("div", { class: "stack" });
  async function run() {
    const bad = check(); wrong.hidden = !bad; if (bad) { clear(wrong, h("span", {}, bad[0]), ": ", `use a number from ${bad[1]} to ${bad[2]}.`); return; }
    prefs.set(key, s); clear(outcome, h("p", { class: "muted", role: "status" }, "Testing…")); await new Promise((done) => setTimeout(done, 20));
    const { all, odd } = await bars(), longest = Math.max(0, ...[...all.values()].map((b) => b.length));
    if (longest < 60) { clear(outcome, h("section", { class: "panel" }, h("div", { class: "empty" }, h("p", {}, mode === "live" && !s.files ? "There is no price history from a broker yet. Connect one in Settings and download several years, or tick the box to use your exchange files." : "At least 60 trading days of prices are needed, and several years are better."), h("a", { class: "button", href: "#/settings" }, "Settings")))); return; }
    const r = (result = testRule(all, { entry: s.entry, exit: { stop: s.stop, target: s.target, days: s.days, average: s.average }, cost: s.cost })), [title, text] = VERDICT[r.verdict], f = (t, v) => h("div", {}, h("dt", {}, t), h("dd", {}, v)), w = r.whole;
    clear(outcome, h("section", { class: "panel" }, h("header", {}, h("h2", {}, "Result")), h("div", { class: "body stack" }, notice([h("b", {}, title), " ", text], r.verdict === "better" ? "" : "warn"),
      h("dl", { class: "t-eco" }, f("Trades", String(w.trades)), f("Made money", w.trades ? formatPercent((100 * w.won) / w.trades, { plus: false, decimals: 0 }) : "–"), f("Average trade", move(w.average)), f("Buying on any day", move(w.any)), f("Worst trade", move(w.worst)), f("Best trade", move(w.best))),
      h("p", { class: "small muted" }, `${all.size === 1 ? "1 company" : `${all.size} companies`}, ${dayText(r.from)} to ${dayText(r.to)}. All figures are after costs. Simply holding gave ${formatPercent(r.held)} on average over the whole period.`, odd ? " Companies with a possible split or bonus are left out until you answer on their page." : null))),
      w.trades ? h("div", { class: "t-cols" }, h("section", { class: "panel" }, h("header", {}, h("h2", {}, "Earlier and later half")), table({ caption: "Earlier and later half", rows: [["Earlier", r.early], ["Later", r.late]], columns: [{ label: "Half", cell: (x) => x[0] }, { label: "Trades", right: true, cell: (x) => String(x[1].trades) }, { label: "Average trade", right: true, cell: (x) => move(x[1].average) }, { label: "Any day", right: true, cell: (x) => move(x[1].any) }] }), h("p", { class: "small muted t-foot" }, "A rule worth trusting does well in both.")),
        h("section", { class: "panel" }, h("header", {}, h("h2", {}, "How trades ended")), h("ul", { class: "t-lines" }, Object.entries(r.ends).filter(([, n]) => n).map(([k, n]) => h("li", {}, h("span", {}, WHY[k]), h("span"), h("b", {}, String(n))))))) : null,
      w.trades ? h("section", { class: "panel" }, h("header", {}, h("h2", {}, "Every trade")), table({ caption: "Every trade", step: 25, rows: r.trades, columns: [{ label: "Company", sort: (t) => symbolOf(t.instrument), cell: (t) => h("a", { href: companyLink(t.instrument), title: nameOf(t.instrument), ...raw }, symbolOf(t.instrument)) }, { label: "Bought", sort: (t) => t.bought, cell: (t) => h("span", { class: "t-nowrap" }, dayText(t.bought)) }, { label: "At", right: true, cell: (t) => formatINR(t.paid) }, { label: "Sold", sort: (t) => t.sold, cell: (t) => h("span", { class: "t-nowrap" }, dayText(t.sold)) }, { label: "Why", cell: (t) => WHY[t.why] }, { label: "Result", right: true, sort: (t) => t.net, cell: (t) => move(t.net) }] })) : null);
  }
  const go = () => run().catch((e) => { console.error(e); clear(outcome, notice("The test could not be finished. Try fewer companies.", "error")); });
  draw();
  const select = h("select", { onchange: (e) => { s.entry = { type: e.target.value, ...fresh(e.target.value) }; draw(); } }, Object.entries(ENTRIES).map(([k, v]) => h("option", { value: k, selected: k === s.entry.type }, v.label)));
  const who = h("select", { onchange: (e) => { s.who = e.target.value; } }, choices.map(([v, t]) => h("option", { value: v, selected: v === s.who, ...(t ? {} : raw) }, t ?? symbolOf(company))));
  const files = mode === "live" ? [h("label", { class: "check" }, h("input", { type: "checkbox", checked: s.files, onchange: (e) => { s.files = e.target.checked; } }), "Also use price files from the exchange"), h("p", { class: "small muted" }, "NSE's website terms do not allow its data to be used for virtual trading or simulation, and a test like this may count as one. Prices from your own broker account avoid that question, so they are used unless you tick this.")] : [h("p", { class: "small muted" }, "Invented companies and prices, to learn how the tester works.")];
  return [h("h1", {}, "Strategy tester"), h("p", { class: "muted about" }, "Write a rule and see how it would have done on past prices, after costs. Nothing is bought or sold."),
    h("section", { class: "panel" }, h("form", { class: "body stack", novalidate: true, onsubmit: (e) => { e.preventDefault(); go(); } }, h("div", { class: "form-grid" }, h("label", {}, "Test on", who), h("label", {}, "Buy the next morning when a share", select)), fields, h("div", { class: "form-grid" }, number("Stop, percent below", s.stop, (v) => { s.stop = v; }, { optional: true }), number("Target, percent above", s.target, (v) => { s.target = v; }, { optional: true }), number("Longest stay, trading days", s.days, (v) => { s.days = v; }, { step: 1 }), number("Sell on a close below the average of days", s.average, (v) => { s.average = v; }, { optional: true, step: 1 }), number("Costs of buying and selling, percent", s.cost, (v) => { s.cost = v; })), files, wrong, h("div", {}, h("button", { class: "primary", type: "submit" }, "Test this rule")))), outcome,
    h("p", { class: "small muted" }, "The signal is read at the close and the purchase is at the next opening price. If a day touches both the stop and the target, the stop is counted. Today's index companies are used for past years too, which makes results look a little better than they were. For study only. This is not investment advice.")];
}
