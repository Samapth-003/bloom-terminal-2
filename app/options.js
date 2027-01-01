/** Futures and options: where contracts are open, for Bank Nifty first. Reads the exchange's own daily file, or a broker while the market is open. */
import { formatIST, formatNumber, formatPercent, BloomError } from "../shared/bloom-core.js";
import { change, clear, errorText, h, notice, table } from "../shared/ui.js";
import { columns } from "../shared/analysis-kit.js";
import { chain, clean } from "../functions/13/index.js";
import * as data from "./data.js";
import { optionDays } from "./extra.js";
import { ask, local, onLocal } from "./local.js";
import { digest, INDEX_KEYS, shifts, unpack } from "./options-math.js";
import { mode, prefs } from "./prefs.js";
import { address, box, companyLink, dayText, fileButton, money, nameOf, symbolOf } from "./screens.js";

const raw = { translate: "no" }, NAMES = { "NSE:BANKNIFTY": "Bank Nifty", "NSE:NIFTY": "Nifty 50", "NSE:FINNIFTY": "Fin Nifty", "NSE:MIDCPNIFTY": "Midcap Nifty", "NSE:NIFTYNXT50": "Nifty Next 50", "BSE:SENSEX": "Sensex", "BSE:BANKEX": "Bankex", "SAMPLE:MARKET": "Sample market" };
const n0 = (v) => (v === null || v === undefined ? "–" : formatNumber(v, v % 1 ? 2 : 0)), part = (v) => (v === null || v === undefined ? "–" : formatNumber(v, 2)), signed = (v) => (v ? change(v, formatNumber(Math.abs(v), 0)) : "–");
const fact = (t, v, note = null) => h("div", {}, h("dt", {}, t), h("dd", {}, v), note ? h("p", { class: "small muted" }, note) : null);
let sample = null;
async function days() {
  if (mode === "live") return optionDays();
  if (!sample) { const list = (await (await fetch(new URL("../functions/13/sample.json", import.meta.url))).json()).contracts, by = new Map(); for (const c of list) (by.get(c.at.slice(0, 10)) ?? by.set(c.at.slice(0, 10), []).get(c.at.slice(0, 10))).push(c); sample = [...by.values()].map((l) => digest(l)).filter((d) => Object.values(d.indices).some((x) => x.length)).sort((a, b) => (a.date < b.date ? 1 : -1)); }
  return sample;
}
export function optionsScreen({ leave }) {
  let index = prefs.get(`${mode}.options`) ?? "NSE:BANKNIFTY", expiry = null, now = null, trouble = null; // `now`: a day built from live prices
  const tabs = h("div", { class: "t-seg", role: "group", "aria-label": "Index" }), pick = h("select", { onchange: () => { expiry = pick.value; now = null; for (const b of boxes) b.reload(); live(); } }), choose = h("label", { class: "pick", hidden: true }, "Expiry", pick), state = h("p", { class: "small muted", role: "status" });
  const need = () => h("div", { class: "empty" }, h("p", {}, "Each evening NSE publishes a free file with every futures and options contract. Download it and open it here. Add more days to see how positions change."), address("www.nseindia.com/all-reports-derivatives"), h("p", { class: "small muted" }, "Choose “F&O-UDiFF Common Bhavcopy Final (zip)”."), fileButton("Open the file here", true));
  async function current() {
    const all = await days(), names = [...new Set([...INDEX_KEYS, ...Object.keys(all[0]?.indices ?? {})])].filter((k) => now?.indices[k] || all.some((d) => d.indices[k]?.length)); if (names.length && !names.includes(index)) index = names[0];
    const list = all.filter((d) => d.indices[index]?.length), day = now?.indices[index]?.length ? now : list[0] ?? null;
    clear(tabs, names.map((k) => h("button", { type: "button", "aria-pressed": String(k === index), onclick: () => { index = k; prefs.set(`${mode}.options`, k); expiry = null; now = null; again(); live(); } }, NAMES[k] ?? symbolOf(k))));
    if (!day) { choose.hidden = true; clear(state, null); return null; }
    const rows = unpack(index, day.at, day.all[index] ?? []), dates = now?.expiries ?? [...new Set(rows.filter((c) => c.kind !== "future" && c.expiry >= day.date).map((c) => c.expiry))].sort(); if (!dates.includes(expiry)) expiry = day.indices[index][0].expiry;
    clear(pick, dates.map((d) => h("option", { value: d, selected: d === expiry }, dayText(d)))); choose.hidden = false;
    clear(state, trouble ?? (day === now ? `Live from your broker, ${formatIST(now.at, "time")}` : `Closing figures of ${dayText(day.date)}`));
    return { day, list, c: chain(clean(rows), { underlying: index, expiry }) };
  }
  const top = box("At a glance", async () => {
    const x = await current(); if (!x) return need(); const { c, day, list } = x, before = list.find((d) => d.date < day.date)?.indices[index]?.find((e) => e.expiry === expiry);
    return h("div", { class: "body stack" }, h("dl", { class: "t-eco" },
      fact("Price", part(c.spot ?? c.forward), c.daysLeft === null ? null : c.daysLeft === 1 ? "1 day to expiry" : `${c.daysLeft} days to expiry`), fact("Expected move", c.straddle === null ? "–" : `± ${part(c.straddle)}`, c.straddlePct === null ? null : `${formatPercent(c.straddlePct, { plus: false })} by expiry`),
      fact("Puts for each call", part(c.putCallOi), before ? `${part(before.putCall)} the day before` : null), fact("Most calls at", n0(c.topCall), before ? `${n0(before.topCall)} the day before` : null), fact("Most puts at", n0(c.topPut), before ? `${n0(before.topPut)} the day before` : null), fact("Least paid to buyers at", n0(c.maxPain), "Also called max pain")),
      h("p", { class: "small" }, "Many traders read the strike with most calls as a ceiling and the one with most puts as a floor. These are habits, not rules, and prices often pass through them. Every contract has a buyer and a seller, so open contracts alone do not say who is right."));
  });
  const map = box("Open contracts by strike", async () => {
    const x = await current(); if (!x) return h("p", { class: "empty" }, "Shown once an options file is added."); const { c } = x, near = Math.max(0, c.rows.findIndex((r) => r.strike === c.atm)), phone = matchMedia("(max-width: 599px)").matches ? 6 : 14, shown = c.rows.slice(Math.max(0, near - phone), near + phone + 1), at = { x: shown.map((r) => n0(r.strike)), format: (v) => formatNumber(v, 0) }, series = (f) => [{ name: "Calls", values: shown.map((r) => r.call?.[f] ?? 0), color: "var(--series-2)" }, { name: "Puts", values: shown.map((r) => r.put?.[f] ?? 0), color: "var(--series-3)" }], moved = shown.some((r) => r.call?.openInterestChange || r.put?.openInterestChange);
    return h("div", { class: "body place kit-analysis" }, columns({ title: "Open at the end of the day", sub: "Contracts nobody has closed yet", ...at, series: series("openInterest") }), moved ? columns({ title: "Added and closed that day", sub: "Above the line: new contracts. Below: closed", ...at, series: series("openInterestChange") }) : null);
  });
  const shift = box("Biggest changes", async () => {
    const x = await current(); if (!x) return h("p", { class: "empty" }, "Shown once an options file is added."); const s = shifts(x.c.rows), list = (title, rows) => h("div", {}, h("h3", { class: "t-sub" }, title), rows.length ? h("ul", { class: "t-lines" }, rows.map((r) => h("li", {}, h("b", raw, n0(r.strike)), h("span", {}, r.side === "call" ? "Calls" : "Puts"), signed(r.change)))) : h("p", { class: "body small muted" }, "None."));
    return s.added.length || s.closed.length ? h("div", { class: "t-two" }, list("Most added", s.added), list("Most closed", s.closed)) : h("p", { class: "empty" }, "This source does not say how contracts changed since the day before.");
  });
  const past = box("Day by day", async () => {
    const x = await current(); if (!x?.list.length) return h("p", { class: "empty" }, "Shown once an options file is added.");
    return table({ caption: "Day by day", step: 15, rows: x.list, columns: [{ label: "Day", cell: (d) => h("span", { class: "t-nowrap" }, dayText(d.date)) }, ...[["Price", "spot", part], ["Puts for each call", "putCall", part], ["Most calls at", "topCall", n0], ["Most puts at", "topPut", n0], ["Max pain", "maxPain", n0], ["Expected move", "straddle", part]].map(([label, f, show]) => ({ label, right: true, cell: (d) => show(d.indices[index][0][f]) }))] });
  });
  const banks = mode === "live" ? box("Bank shares in futures and options", async () => {
    const d = optionDays()[0]; if (!d) return h("p", { class: "empty" }, "Shown once an options file is added."); const members = data.companies.groups.find((g) => g.id === "NIFTY BANK")?.members ?? [], rows = members.map((k) => ({ k, s: d.stocks[k] ?? d.stocks[`NSE:${symbolOf(k)}`] })).filter((r) => r.s);
    return [table({ caption: "Bank shares", rows, empty: "This file has no bank shares.", columns: [{ label: "Bank", sort: (r) => symbolOf(r.k), cell: (r) => h("a", { href: companyLink(r.k), title: nameOf(r.k), ...raw }, symbolOf(r.k)) }, { label: "Price", right: true, sort: (r) => r.s.spot, cell: (r) => money(r.k, r.s.spot) }, { label: "Future, day", right: true, sort: (r) => r.s.changePct, cell: (r) => (r.s.changePct === null ? "–" : change(r.s.changePct, formatPercent(Math.abs(r.s.changePct), { plus: false }))) }, { label: "Open futures, day", right: true, sort: (r) => r.s.oiChangePct, cell: (r) => (r.s.oiChangePct === null ? "–" : change(r.s.oiChangePct, formatPercent(Math.abs(r.s.oiChangePct), { plus: false }))) }, { label: "Looks like", cell: (r) => r.s.build ?? "–" }, { label: "Puts for each call", right: true, sort: (r) => r.s.putCall, cell: (r) => part(r.s.putCall) }] }),
      h("p", { class: "small muted t-foot" }, "New buying: price and open futures both rose. New selling: price fell while open futures rose. Short covering: price rose as futures were closed. Buyers leaving: price fell as futures were closed. ", `Figures of ${dayText(d.date)}.`)];
  }) : null;
  const more = mode === "live" ? h("div", { class: "row" }, fileButton("Add another day"), h("a", { href: "#/f/13" }, "Option chain and position builder")) : h("p", {}, h("a", { href: "#/f/13" }, "Option chain and position builder"));
  const boxes = [top, map, shift, past, ...(banks ? [banks] : [])], again = () => { for (const b of boxes) b.reload(); };
  let gone = false, running = false;
  async function live() {
    if (gone || running || mode !== "live" || !local?.broker.ready || !local.broker.open || document.hidden || !["NSE:BANKNIFTY", "NSE:NIFTY", "BSE:SENSEX"].includes(index)) return; running = true; const mine = index;
    try { const r = await ask("chain", { index, expiry }); if (r.contracts.length && mine === index && !gone) { now = { ...digest(r.contracts), at: r.at, expiries: r.expiries ?? null }; expiry = r.contracts[0].expiry; trouble = null; again(); } } catch (e) { trouble = errorText(e); } finally { running = false; }
  }
  const timer = setInterval(live, 60000), stop = [data.onChange((id) => id === "options" && again()), onLocal(live)]; leave(() => { gone = true; clearInterval(timer); for (const f of stop) f(); }); live();
  return [h("h1", {}, "Options activity"), h("div", { class: "row end" }, tabs, choose), state, h("div", { class: "t-cols" }, h("div", { class: "col" }, top, shift), h("div", { class: "col" }, map)), past, banks, more];
}
