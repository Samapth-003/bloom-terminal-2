/**
 * Gives each function its own place in the terminal: a box to draw in, its saved settings, and the lists it reads.
 * A function starts when it is first opened and then stays ready, so coming back to it is instant and nothing typed is lost.
 */
import { BloomError, formatIST } from "../shared/bloom-core.js";
import { clear, errorText, h, notice } from "../shared/ui.js";
import * as data from "./data.js";
import { mode, prefs } from "./prefs.js";
import { byId, sourceOf } from "./catalog.js";
import { correct } from "./splits.js";
import { collectedInput, origin } from "./auto-data.js";
import { optionDays } from "./extra.js";
import { unpack } from "./options-math.js";

const places = new Map();
const shelf = (id) => `${mode}.${id}.`;
const small = () => matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 700;
const ROOM = () => (small() ? 150000 : 750000); // a phone runs out of memory long before a computer does
const common = { chosen: null };
export const chosen = () => common.chosen;
/** The company every screen looks at. */
export function choose(key) { if (!key || key === common.chosen) return; common.chosen = key; prefs.set(`${mode}.chosen`, key); for (const p of places.values()) later(p); dispatchEvent(new Event("bloom:company")); }

const results = (id) => prefs.get(shelf(`${id}-out`) + "all", {});
/** What a function's own code receives in place of a page of its own. */
export function placeOf(id) {
  const p = place(id);
  return {
    mountPage({ description }) {
      p.main = h("main", { class: "page", role: "presentation" }, h("p", { class: "muted about" }, description));
      clear(p.root, p.main);
      return Object.assign(p.main, { setSample() {} });
    },
    connectFrame(callback) { const before = p.callback; p.callback = before ? (m) => { before(m); callback(m); } : callback; p.ready(); return true; },
    storage: { get: (k, fallback = null) => prefs.get(shelf(id) + k, fallback), set: (k, v) => prefs.set(shelf(id) + k, v), remove: (k) => prefs.remove(shelf(id) + k) },
    shareResult(name, records) {
      const all = results(id); if (JSON.stringify(all[name] ?? null) === JSON.stringify(records)) return;
      prefs.set(shelf(`${id}-out`) + "all", { ...all, [name]: records });
      for (const other of places.values()) if (other.id !== id && byId(other.id)?.inputs.some(([, from]) => from === id)) later(other);
    },
    async saveThroughDashboard(rows) { const r = await data.add(id, rows); return r.savedForLive ? (prefs.set("mode", "live"), setTimeout(() => location.reload(), 1500), { ...r, nowLive: true }) : r; },
    company(key) { if (data.companies.directory.resolve(key)?.key === key) choose(key); },
    removeMine: () => data.removeMine(id),
    unreadAlerts(count) { dispatchEvent(new CustomEvent("bloom:unread", { detail: count })); },
    /** The address where the list behind an input is added, or null when the tool keeps it itself. */
    feeds(input) { if (id === "13" && input === "contracts" && mode === "live") return "#/options"; const from = sourceOf(id, input); return from && byId(from)?.kind === "data" ? `#/f/${from}` : null; },
    tabs: { initial: () => p.tab ?? prefs.get(shelf(id) + "tab", ""), changed(tab) { p.tab = tab; prefs.set(shelf(id) + "tab", tab); }, listen(fn) { p.openTab = fn; } },
  };
}
function place(id) {
  if (!places.has(id)) {
    const p = { id, root: h("div", { class: `place fn-${id} ${byId(id)?.kind === "data" ? "kit-data" : "kit-analysis"}` }), old: true, callback: null, run: 0, shown: false, timer: null };
    p.connected = new Promise((done) => { p.ready = done; });
    places.set(id, p);
  }
  return places.get(id);
}

/** These need the price that really traded: valuation compares it with past earnings, the portfolio with what was paid, and exports show the source. */
const AS_TRADED = new Set(["06", "07", "22"]);
/** Lists of records for one function, each no longer than this device can hold. */
async function gather(f) {
  const input = {}, spare = {}, missing = [];
  if (f.kind === "data") {
    const list = (await data.records(f.id)).filter((r) => f.id !== "01" || !r.instrument.startsWith("FX:")); // the dollar and Brent have their own screens
    return { input: { records: list.length > ROOM() ? list.slice(0, ROOM()) : list }, missing };
  }
  const list = data.companies.list, held = () => {
    const own = [...(results(f.id).positions ?? []), ...f.inputs.filter(([, from]) => byId(from)?.kind === "analysis").flatMap(([, from]) => results(from).positions ?? [])].map((x) => x?.instrument);
    return [...new Set([...own, ...list.filter((c) => c.kind === "index").map((c) => c.key), common.chosen].filter((k) => k && data.companies.directory.resolve(k)))];
  };
  // The index companies, the person's own list and the one on screen: enough to compare, and quick on a phone.
  const watched = () => [...new Set([common.chosen, ...prefs.get(`${mode}.watchlist`, []), ...data.companies.groups.filter((g) => g.id !== "BANKS").flatMap((g) => g.members), ...held()].filter((k) => k && data.companies.directory.resolve(k)))];
  await Promise.all(f.inputs.map(async ([name, from]) => {
    if (from === "00") { input[name] = list; return; }
    if (from === "auto") { if (mode === "live") (prefs.get(shelf(f.id) + "own", {})?.[name]?.length ? spare : input)[name] = await collectedInput(f.id, name); return; } // a list the person loaded takes its place
    if (byId(from)?.kind === "analysis") { const made = results(from); if (made[name]?.length) Object.assign(input, Object.fromEntries(Object.entries(made).filter(([, v]) => v?.length))); else missing.push(name); return; }
    if (mode === "sample" && f.ownSample) return; // currencies, commodities and contracts come with their own invented prices
    const asTraded = AS_TRADED.has(f.id), scope = f.scope?.[from], most = f.scope?.most ?? ROOM();
    let rows;
    if (from === "01" && scope) {
      const names = typeof scope === "function" ? [...(await scope()), ...list.filter((c) => c.kind === "index").map((c) => c.key)] : scope === "watched" ? watched() : scope === "company" ? [common.chosen].filter(Boolean) : scope === "holdings" ? held() : [];
      const wide = f.scope.narrow ? [] : await data.prices({ days: scope === "recent" ? 25 : 1, asTraded }), deep = names.length ? await data.prices({ instruments: names, asTraded }) : [], whole = new Set(names);
      rows = [...deep, ...wide.filter((r) => !whole.has(r.instrument))];
    } else { rows = await data.records(from); if (from === "01" && !asTraded) rows = correct(rows); }
    if (mode === "live") rows = await collectedInput(f.id, name, rows);
    if (rows.length > most) rows = rows.slice(0, most);
    input[name] = rows; if (!rows.length) missing.push(name);
  }));
  if (f.id === "13" && mode === "live") { const day = optionDays()[0]; if (day) input.contracts = Object.entries(day.all).flatMap(([k, rows]) => unpack(k, day.at, rows)); else missing.push("contracts"); }
  return { input, missing, spare };
}
/** Where the figures on a screen come from, and how new they are. */
async function credit(p) {
  const list = mode === "live" ? await origin(p.id) : []; if (!p.main) return;
  const line = h("p", { class: "small muted t-origin" }, "Collected automatically. ", list.map((s) => [s.name, s.newest && p.id !== "17" ? [", newest ", day(s.newest)] : null, ". "]), h("a", { href: "#/years" }, "Year by year"));
  if (p.credit) p.credit.remove(); p.credit = list.length ? line : null; if (p.credit) p.main.querySelector(".about")?.after(line);
}
/** Says why an empty screen could not fill itself, and what fills it. */
const EXCHANGE = { "03": "Company results are published on the exchanges' websites, which do not allow automatic collection. Import a file or add a quarter to fill this.", "10": "Shareholding is published on the exchanges' websites, which do not allow automatic collection. Import a file or add a quarter to fill this.", "16": "No public list of supply links was found to collect. Links you add are kept here." };
function explain(p, f, input, missing) {
  p.why?.remove(); p.why = null; if (mode !== "live" || !p.main) return;
  const prices = f.inputs.some(([name, from]) => from === "01" && missing.includes(name)) || (f.id === "13" && missing.includes("contracts"));
  const text = prices ? "The exchanges do not allow their prices to be collected automatically. Your own broker can fill this screen, or a daily price file." : f.kind === "data" && !input.records?.length ? EXCHANGE[f.id] : null;
  if (text) p.main.querySelector(".about")?.after(p.why = h("p", { class: "small t-origin" }, text, prices ? [" ", h("a", { href: "#/settings" }, "Connect your broker")] : null));
}
const day = (d) => formatIST(`${d}T12:00:00+05:30`).split(",")[0];
async function feed(p) {
  const f = byId(p.id), mine = ++p.run; p.old = false; credit(p).catch((e) => console.error(e));
  const { input, missing, spare } = await gather(f);
  if (mine !== p.run || !p.callback) return;
  explain(p, f, input, missing);
  const hasMine = f.kind === "data" && (await data.mine(f.id)) > 0;
  p.callback({ input, context: { instrument: common.chosen, theme: document.documentElement.dataset.theme, lang: document.documentElement.lang, mode, canSave: true, missing, spare, hasMine, place: mode === "sample" ? "sample" : hasMine ? "device" : input.records?.length ? "official" : "empty" } });
}
function later(p) { p.old = true; if (!p.callback || !(p.shown || p.always)) return; p.timer ??= setTimeout(() => { p.timer = null; feed(p).catch((e) => console.error(e)); }, 300); }
data.onChange((id) => { for (const p of places.values()) { const f = byId(p.id);
  // Prices that move every few seconds must not redraw a form someone is filling in. Only the alerts follow them; the rest take them when next opened.
  if (id === "live") { if (f?.inputs.some(([, from]) => from === "01")) { if (p.id === "21") later(p); else p.old = true; } continue; }
  if (id === "options") { if (p.id === "13") later(p); continue; } if (p.id === id || f?.inputs.some(([, from]) => from === id || (from === "00" && id === "01"))) later(p); } });

function style(id) {
  return new Promise((done) => {
    const link = h("link", { rel: "stylesheet", href: new URL(`../functions/${id}/page.css`, import.meta.url).href });
    link.onload = link.onerror = done; document.head.append(link); setTimeout(done, 3000);
  });
}
/** Starts a function if needed and returns its box. The box is also right while it loads, and when loading fails. */
export function show(id, tab) {
  const p = place(id); p.shown = true;
  if (tab && tab !== p.tab) { p.tab = tab; p.openTab?.(tab); }
  const start = async () => {
    try {
      if (!p.started) {
        clear(p.root, h("p", { class: "muted wait" }, "Loading…"));
        p.started = Promise.all([byId(id).kind === "data" || ["21", "22", "23", "24"].includes(id) ? style(id) : null, import(`../functions/${id}/page.js`)]).then(() => p.connected);
      }
      await p.started;
      if (p.old) await feed(p);
    } catch (e) {
      p.old = true; if (!(e instanceof BloomError)) console.error(e);
      if (!p.callback) p.started = null;
      clear(p.callback ? (p.trouble ??= h("div")) : p.root, notice(e instanceof BloomError ? errorText(e) : "This function could not be opened. Check the connection and try again.", "error"), h("button", { type: "button", onclick: () => location.reload() }, "Try again"));
    }
  };
  p.done = start();
  return p.root;
}
export function hide(id) { const p = places.get(id); if (p) p.shown = false; }
/** Keeps a function working while another screen is open. Alerts needs this. */
export async function keepRunning(id) { const p = place(id); p.always = true; show(id); await p.done; p.shown = false; }
export function startHost() {
  const saved = prefs.get(`${mode}.chosen`), d = data.companies.directory;
  common.chosen = (saved && d.resolve(saved)?.key) ?? data.companies.groups[0]?.members.find((k) => d.resolve(k)) ?? data.companies.list.find((c) => c.kind !== "index")?.key ?? null;
}
