/** How each company moved around past jumps and falls of crude oil. */
import { formatPercent } from "../shared/bloom-core.js";
import { change, clear, h, table } from "../shared/ui.js";
import { EXPOSURES } from "../functions/24/rules.js";
import * as data from "./data.js";
import { mode, prefs } from "./prefs.js";
import { box, companyLink, dayText, nameOf, symbolOf } from "./screens.js";
import { median, shocks, summary } from "./shock-math.js";

const raw = { translate: "no" }, move = (v) => (v === null || v === undefined ? "–" : change(v, formatPercent(Math.abs(v), { plus: false, decimals: 1 })));
let oil = null; const brent = async () => (oil ??= (async () => {
  const all = new Map((await (await fetch(new URL("../functions/24/data/market.json", import.meta.url))).json()).brent); for (const r of await data.records("01")) if (r.instrument === "FX:XBRUSD") all.set(r.at.slice(0, 10), r.price); return [...all].sort((a, b) => (a[0] < b[0] ? -1 : 1));
})().catch((e) => { oil = null; throw e; }));
const LEAST = 3;
export function shockScreen({ leave }) {
  if (mode === "sample") return [h("h1", {}, "Crude oil shock test"), h("p", { class: "muted" }, "Invented companies have no real link to crude oil, so this works only with real companies."), h("p", {}, h("a", { href: "#/settings" }, "Settings"))];
  const s = { group: "NIFTY BANK", size: 8, up: true, ...prefs.get("live.shock", {}) }, groups = [...data.companies.groups.filter((g) => ["NIFTY BANK", "NIFTY 50", "SENSEX", "BANKS"].includes(g.id)).map((g) => [g.id, g.name ?? g.id, g.members]), ["oil", "Oil-linked companies", EXPOSURES.filter((g) => g.id !== "banks").flatMap((g) => g.companies.map((c) => c.id))]];
  const seg = (label, list, key) => { const el = h("div", { class: "t-seg", role: "group", "aria-label": label }); el.draw = () => clear(el, list.map(([v, t]) => h("button", { type: "button", "aria-pressed": String(s[key] === v), onclick: () => { s[key] = v; prefs.set("live.shock", s); again(); } }, t))); return el; };
  const which = seg("Companies", groups.map(([id, name]) => [id, name]), "group"), way = seg("Direction", [[true, "Crude jumped"], [false, "Crude fell"]], "up"), size = seg("Size", [5, 8, 10, 15].map((v) => [v, `${v}% or more`]), "size");
  let ready = null;
  const load = () => (ready ??= (async () => {
    const list = shocks(await brent(), s.up ? s.size : -s.size), members = groups.find(([id]) => id === s.group)?.[2] ?? [], by = new Map();
    for (const r of await data.prices({ instruments: members, long: true })) { if (!by.has(r.instrument)) by.set(r.instrument, new Map()); const m = by.get(r.instrument), d = r.at.slice(0, 10); if (!m.has(d)) m.set(d, r.price); }
    const jumps = new Set((await data.suspects()).map((x) => x.instrument)), rows = [...by].map(([k, m]) => ({ k, from: [...m.keys()].sort()[0], odd: jumps.has(k), ...summary([...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)), list) }));
    return { list, rows: rows.filter((r) => r.events >= LEAST && !r.odd).sort((a, b) => a.during - b.during), odd: rows.filter((r) => r.odd).length, loaded: by.size, from: rows.map((r) => r.from).sort()[0] ?? null };
  })());
  const answer = box("What happened", async () => {
    const { list, rows, from, loaded } = await load();
    if (!rows.length) return h("div", { class: "empty" }, h("p", {}, loaded ? `Your prices start on ${dayText(from)}. Too few moves of this size happened since then. Choose a smaller size, or add a longer price history.` : "This compares past crude moves with share prices, so it needs many months of prices."), h("p", {}, "The quickest way is to download several years through your own broker account."), h("a", { class: "button", href: "#/settings" }, "Connect a broker"), h("p", { class: "small muted" }, "Price files added on the home screen count too."));
    const mid = median(rows.map((r) => r.during)), after = median(rows.map((r) => r.next20).filter((x) => x !== null)), usual = median(rows.map((r) => r.usual).filter((x) => x !== null)), hit = rows[0], held = rows.at(-1);
    return h("div", { class: "body stack" }, h("dl", { class: "t-eco" }, ...[["During the move", mid], ["20 trading days after", after], ["Any ordinary week", usual]].map(([t, v]) => h("div", {}, h("dt", {}, t), h("dd", {}, move(v))))),
      h("p", {}, "Weakest: ", h("b", raw, symbolOf(hit.k)), " ", move(hit.during), ". ", "Strongest: ", h("b", raw, symbolOf(held.k)), " ", move(held.during), "."),
      h("p", { class: "small muted" }, `Middle values of ${rows.length} companies over ${Math.max(...rows.map((r) => r.events))} moves of crude. War, interest rates and results also moved these shares on the same days, so crude is not the only cause.`));
  });
  const each = box("Company by company", async () => {
    const { rows, odd } = await load(); if (!rows.length) return h("p", { class: "empty" }, "No company has enough prices yet.");
    return [table({ caption: "Company by company", step: 60, rows, columns: [{ label: "Company", sort: (r) => symbolOf(r.k), cell: (r) => h("a", { href: companyLink(r.k), title: nameOf(r.k), ...raw }, symbolOf(r.k)) }, { label: "During the move", right: true, sort: (r) => r.during, cell: (r) => move(r.during) }, { label: "Times it fell", right: true, sort: (r) => r.fell / r.events, cell: (r) => `${r.fell} of ${r.events}` }, { label: "Worst", right: true, sort: (r) => r.worst, cell: (r) => move(r.worst) }, { label: "Best", right: true, sort: (r) => r.best, cell: (r) => move(r.best) }, { label: "Next 5 days", right: true, sort: (r) => r.next5, cell: (r) => move(r.next5) }, { label: "Next 20 days", right: true, sort: (r) => r.next20, cell: (r) => move(r.next20) }] }),
      h("p", { class: "small muted t-foot" }, "During: from the close before crude began to move to the first close after it. Next days: from that close on. Each figure is the middle one of all moves. Dividends are not counted.", odd ? " Companies with a possible split or bonus are left out until you answer on their page." : null)];
  });
  const when = box("The moves of crude", async () => { const { list, from } = await load(), rows = list.filter((x) => !from || x.date >= from).toReversed(); return table({ caption: "The moves of crude", step: 12, rows, empty: "None since your prices begin.", columns: [{ label: "Reached on", cell: (x) => h("span", { class: "t-nowrap" }, dayText(x.date)) }, { label: "Brent before", right: true, cell: (x) => h("span", raw, `$${x.from.toFixed(2)}`) }, { label: "Brent then", right: true, cell: (x) => h("span", raw, `$${x.to.toFixed(2)}`) }, { label: "Move", right: true, cell: (x) => move(x.move) }] }); });
  const boxes = [answer, each, when], again = () => { ready = null; for (const x of [which, way, size]) x.draw(); for (const b of boxes) b.reload(); };
  for (const x of [which, way, size]) x.draw(); leave(data.onChange((id) => { if (id === "01") again(); }));
  return [h("h1", {}, "Crude oil shock test"), h("p", { class: "muted about" }, "When Brent crude moved this much within five trading days, what did each share do? This describes the past. It does not predict the next move."), which, h("div", { class: "row" }, way, size), h("div", { class: "t-cols" }, h("div", { class: "col" }, answer), h("div", { class: "col" }, when)), each, h("p", { class: "small muted" }, "Brent: US Energy Information Administration, daily since December 2006. ", h("a", { href: "#/f/24" }, "War and crude oil"))];
}
