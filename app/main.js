/** The frame around every screen: search bar, menu, two panes, clock, colours and language. */
import { formatIST, formatNumber, formatPercent } from "../shared/bloom-core.js";
import { change, clear, h, mark, notice } from "../shared/ui.js";
import { NAME, SHORT } from "./brand.js";
import { FUNCTIONS, GROUPS, SCREENS as EXTRA, byId } from "./catalog.js";
import { startLocal } from "./local.js";
import { optionsScreen } from "./options.js";
import { shockScreen } from "./shock.js";
import { yearsScreen } from "./years.js";
import { testerScreen } from "./tester.js";
import * as data from "./data.js";
import { choose, chosen, hide, keepRunning, show, startHost } from "./host.js";
import { getLang, say, setLang, startLanguage } from "./i18n.js";
import { groupBy, quoteOf } from "./market-math.js";
import { mode, prefs, setTheme, theme } from "./prefs.js";
import { banksScreen } from "./banks.js";
import { companiesScreen, companyLink, companyScreen, functionsScreen, homeScreen, isOpen, nameOf, phaseText, settingsScreen, symbolOf, watchlist } from "./screens.js";

const PATHS = { bank: "M3 9l9-5 9 5zM5 9v8M10 9v8M14 9v8M19 9v8M3 20h18", home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z", companies: "M4 20V6l7-2v16M11 9l9 2v9M7 9h1M7 13h1M15 14h1M15 17h1M3 20h18", functions: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z", alerts: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4", settings: "M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6", search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5", moon: "M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10z", sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v3M12 20v3M1 12h3M20 12h3M4 4l2 2M18 18l2 2M4 20l2-2M18 6l2-2", beside: "M4 5h16v14H4zM13 5v14", close: "M6 6l12 12M18 6L6 18" };
const icon = (name) => h("svg", { class: "t-icon", viewBox: "0 0 24 24", "aria-hidden": "true" }, h("path", { d: PATHS[name] }));
const raw = { translate: "no" };
const MENU = [["#/", "home", "Home"], ["#/companies", "companies", "Companies"], ["#/functions", "functions", "All functions"], ["#/f/21", "alerts", "Alerts"], ["#/settings", "settings", "Settings"]];
const SCREENS = { "": homeScreen, banks: banksScreen, options: optionsScreen, shock: shockScreen, years: yearsScreen, tester: testerScreen, companies: companiesScreen, c: companyScreen, functions: functionsScreen, settings: settingsScreen };
const CODES = new Map([...FUNCTIONS.map((f) => [f.code, `#/f/${f.id}`]), ["HOME", "#/"], ...EXTRA.map((x) => [x.code, x.href]), ["ALL", "#/companies"], ["MENU", "#/functions"], ["SET", "#/settings"]]);
const wide = matchMedia("(min-width: 1280px)");

/* ---- search bar: a company, a code, or both ---- */
function searchBar() {
  const list = h("ul", { class: "t-options", role: "listbox", id: "t-options", hidden: true, "aria-label": "Results" });
  const input = h("input", { type: "text", role: "combobox", "aria-expanded": "false", "aria-controls": "t-options", "aria-autocomplete": "list", "aria-label": "Search companies and functions", placeholder: "Company or code, such as SBIN TA", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", enterkeyhint: "go" });
  let rows = [], at = 0;
  const go = (r) => { if (!r) return; if (r.key) choose(r.key); close(); input.value = ""; input.blur(); location.hash = r.href; };
  const find = (text) => {
    const words = text.trim().split(/\s+/).filter(Boolean); if (!words.length) return [...watchlist.get().slice(0, 4).map(company), ...recent().map(fnRow)].filter(Boolean);
    const out = [], last = words.at(-1).toUpperCase(), code = words.length > 1 ? FUNCTIONS.find((f) => f.code === last) : null;
    if (code) for (const c of data.companies.directory.search(words.slice(0, -1).join(" "), 5)) out.push({ key: c.key, href: `#/f/${code.id}`, code: symbolOf(c.key), title: [h("span", raw, c.name), ": ", code.title] });
    const whole = text.trim().toUpperCase(), low = text.trim().toLowerCase();
    const named = FUNCTIONS.map((f) => [f, f.code === whole ? 0 : f.code.startsWith(whole) ? 2 : f.title.toLowerCase().startsWith(low) || say(f.title).startsWith(low) ? 1 : f.title.toLowerCase().includes(low) || f.words.split(" ").some((w) => w.startsWith(low)) ? 3 : 9]).filter(([, n]) => n < 9).sort((a, b) => a[1] - b[1]);
    const extra = [], firm = data.companies.directory.search(text.trim(), 8).map(company), exact = named.filter(([, n]) => n === 0).map(([f]) => fnRow(f));
    for (const x of EXTRA) if (x.code === whole || (low.length > 2 && (x.title.toLowerCase().includes(low) || say(x.title).includes(low) || x.words.includes(low)))) (x.code === whole || x.code === "BANK" ? exact : extra).unshift({ href: x.href, code: x.code, title: x.title });
    return [...out, ...exact, ...extra, ...firm, ...named.filter(([, n]) => n > 0).slice(0, 6).map(([f]) => fnRow(f))];
  };
  const company = (c) => { c = typeof c === "string" ? data.companies.directory.resolve(c) : c; return c && { key: c.key, href: companyLink(c.key), code: symbolOf(c.key), title: h("span", raw, c.name), company: true }; };
  const fnRow = (f) => f && { href: `#/f/${f.id}`, code: f.code, title: f.title };
  const paint = () => { [...list.children].forEach((li, n) => li.setAttribute("aria-selected", String(n === at))); input.setAttribute("aria-activedescendant", rows.length ? `t-o${at}` : ""); list.children[at]?.scrollIntoView({ block: "nearest" }); };
  const open = () => { rows = find(input.value); at = 0; clear(list, rows.length ? rows.map((r, n) => h("li", { role: "option", id: `t-o${n}`, onpointerdown: (e) => e.preventDefault(), onclick: () => go(r) }, h("kbd", raw, r.code), h("span", {}, r.title), h("span", { class: "small muted" }, r.company ? "Company" : r.key ? null : "Function"))) : h("li", { class: "none" }, "Nothing matches. Try a symbol such as INFY.")); list.hidden = false; input.setAttribute("aria-expanded", "true"); paint(); };
  const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); };
  input.addEventListener("input", open); input.addEventListener("focus", open); input.addEventListener("blur", close);
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (list.hidden) return open(); at = (at + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % (rows.length || 1); paint(); }
    else if (e.key === "Enter") { e.preventDefault(); const code = CODES.get(input.value.trim().toUpperCase()); go(code && at === 0 ? { href: code } : rows[at]); }
    else if (e.key === "Escape") { if (input.value) { input.value = ""; open(); } else input.blur(); }
  });
  addEventListener("keydown", (e) => { const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName); if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey)) { e.preventDefault(); input.focus(); input.select(); } });
  return h("div", { class: "t-search", role: "search" }, icon("search"), input, h("kbd", { class: "hint", "aria-hidden": "true" }, "/"), list);
}
const recent = () => prefs.get("recent", ["04", "05", "09"]).map(byId).filter(Boolean).slice(0, 5);
const remember = (id) => prefs.set("recent", [id, ...prefs.get("recent", []).filter((x) => x !== id)].slice(0, 6));

/* ---- panes ---- */
const main = { el: h("main", { class: "t-view", id: "main", tabindex: "-1" }), fns: [], id: null }, side = { el: h("aside", { class: "t-view t-side", "aria-label": "Second screen", hidden: true }), fns: [], id: null };
const parse = (hash) => { const [, name = "", part = "", tab = ""] = hash.replace(/^#/, "").split("/"); let p = part; try { p = decodeURIComponent(part); } catch { /* keep as written */ } return { name, part: p, tab }; };
function picker() { // the company a function looks at, changed in place
  const c = chosen(); if (!c) return null;
  return h("a", { class: "t-company", href: companyLink(c) }, h("kbd", raw, symbolOf(c)), h("span", raw, nameOf(c)));
}
const USES_COMPANY = new Set(["01", "02", "03", "04", "06", "10", "11", "13", "16", "17", "19", "20", "23"]);
function draw(pane, hash) {
  for (const f of pane.fns) f(); pane.fns = []; if (pane.id) hide(pane.id); pane.id = null;
  const { name, part, tab } = parse(hash), leave = (f) => pane.fns.push(f);
  let title;
  if (name === "f" && byId(part)) {
    const f = byId(part); title = f.title; pane.id = part; remember(part);
    const at = h("span", {}), company = () => clear(at, USES_COMPANY.has(part) ? picker() : null); company();
    addEventListener("bloom:company", company); leave(() => removeEventListener("bloom:company", company));
    clear(pane.el, h("header", { class: "t-title" }, h("kbd", raw, f.code), h("h1", {}, f.title), at, paneButton(pane, hash)), show(part, tab));
  } else {
    const screen = SCREENS[name];
    try { clear(pane.el, screen ? [...screen({ part, leave })] : [h("h1", {}, "Page not found"), h("p", {}, h("a", { href: "#/" }, "Home"))]); } catch (e) { console.error(e); clear(pane.el, notice("This screen could not be shown.", "error")); }
    title = pane.el.querySelector("h1")?.textContent;
    if (pane === side) pane.el.prepend(h("div", { class: "t-title" }, paneButton(pane, hash)));
  }
  return title;
}
function paneButton(pane, hash) {
  if (pane === side) return h("button", { type: "button", class: "plain t-push t-wide", onclick: () => beside(null) }, icon("close"), "Close");
  return h("button", { type: "button", class: "plain t-push t-wide", onclick: () => { beside(hash); location.hash = "#/"; } }, icon("beside"), "Keep beside");
}
let pinned = null;
function beside(hash) { pinned = hash; prefs.set("beside", hash); layout(); }
function layout() {
  const now = location.hash || "#/", on = wide.matches && pinned && parse(pinned).part !== (parse(now).name === "f" ? parse(now).part : null);
  side.el.hidden = !on; document.body.classList.toggle("t-split", Boolean(on));
  if (on) { if (side.at !== pinned) { draw(side, pinned); side.at = pinned; } } else if (side.at) { for (const f of side.fns) f(); side.fns = []; if (side.id) hide(side.id); side.id = null; side.at = null; clear(side.el); }
}
side.el.addEventListener("click", (e) => { const a = e.target.closest?.('a[href^="#/"]'); if (a && !e.ctrlKey && !e.metaKey) { e.preventDefault(); location.hash = a.getAttribute("href"); } });
const scrolls = new Map(); let before = null;
function route(event) {
  const now = location.hash || "#/"; if (before) scrolls.set(before, scrollY);
  // A function can be in one pane only, so it moves to the main one.
  if (side.id && parse(now).name === "f" && parse(now).part === side.id) { side.at = null; for (const f of side.fns) f(); side.fns = []; side.id = null; side.el.hidden = true; clear(side.el); }
  const title = draw(main, now); layout();
  const t = main.el.querySelector("h1")?.textContent ?? title; document.title = `${unread ? `(${unread}) ` : ""}${t ? `${t} · ` : ""}${SHORT}`;
  for (const a of document.querySelectorAll(".t-menu a, .t-rail a")) { const h1 = a.getAttribute("href"); if (h1 === now.split("/").slice(0, h1.split("/").length).join("/") && (h1 !== "#/" || now === "#/")) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
  if (event) { main.el.focus({ preventScroll: true }); scrollTo(0, before && scrolls.get(now) && byId(parse(now).part) ? scrolls.get(now) : 0); }
  before = now;
}

/* ---- menu, tape, switches ---- */
let unread = 0;
function rail() {
  const el = h("nav", { class: "t-rail", "aria-label": "Functions" });
  el.append(...[...MENU.slice(0, 2), ["#/banks", "bank", mode === "live" ? "Bank Nifty" : "Groups"]].map(([href, i, t]) => h("a", { href }, icon(i), t)), ...GROUPS.flatMap(([g, title]) => { const l = [...FUNCTIONS, ...EXTRA.filter((x) => x.code !== "BANK")].filter((f) => f.group === g); return l.length ? [h("h2", {}, title), ...l.map((f) => h("a", { href: f.href ?? `#/f/${f.id}` }, h("kbd", raw, f.code), h("span", {}, f.title), f.id === "21" ? h("b", { class: "t-count", hidden: true }) : null))] : []; }), h("a", { href: "#/settings", class: "last" }, icon("settings"), "Settings"));
  return el;
}
function tape() {
  const el = h("div", { class: "t-tape", role: "region", "aria-label": "Latest prices", tabindex: "0", hidden: true });
  const fill = async () => {
    const indexes = data.companies.list.filter((c) => c.kind === "index").map((c) => c.key), keys = [...new Set([...indexes, ...watchlist.get()])].slice(0, 30);
    const m = groupBy(await data.prices({ instruments: keys })), rows = keys.map((k) => [k, quoteOf(m.get(k) ?? [])]).filter(([, q]) => q);
    el.hidden = !rows.length; document.body.classList.toggle("t-taped", rows.length > 0);
    clear(el, rows.map(([k, q]) => h("a", { href: companyLink(k), ...raw }, h("b", {}, symbolOf(k)), h("span", { class: "num" }, formatNumber(q.price, 2)), q.percent === null ? null : change(q.percent, formatPercent(Math.abs(q.percent), { plus: false })))));
  };
  const again = () => fill().catch((e) => console.error(e)); again();
  data.onChange((id) => (id === "01" || id === "live") && again()); addEventListener("bloom:watch", again);
  return el;
}
function shell() {
  const colours = h("button", { type: "button", class: "plain icon" }), lang = h("div", { class: "t-lang", role: "group", "aria-label": "Language" });
  const drawTheme = () => { clear(colours, icon(theme() === "dark" ? "sun" : "moon")); const t = theme() === "dark" ? "Switch to light colours" : "Switch to dark colours"; colours.setAttribute("aria-label", t); colours.title = t; };
  colours.onclick = () => { setTheme(theme() === "dark" ? "light" : "dark"); drawTheme(); }; addEventListener("bloom:theme", drawTheme); drawTheme();
  const drawLang = () => clear(lang, [["en", "EN", "English"], ["hi", "हिं", "हिन्दी"]].map(([k, short, long]) => h("button", { type: "button", lang: k, "aria-label": long, "aria-pressed": String(getLang() === k), ...raw, onclick: () => setLang(k) }, short)));
  addEventListener("bloom:lang", () => { drawLang(); if ((location.hash || "#/") === "#/settings") route(); else document.title = `${main.el.querySelector("h1")?.textContent ?? ""} · ${SHORT}`; }); drawLang();
  const clock = h("a", { class: "t-clock", href: "#/" }); const tick = () => clear(clock, h("i", { class: isOpen() ? "on" : "" }), h("b", { class: "num" }, formatIST(Date.now(), "time")), h("span", { class: "muted" }, phaseText())); tick(); setInterval(tick, 10000);
  const menu = h("nav", { class: "t-menu", "aria-label": "Main menu" }, MENU.map(([href, i, t]) => h("a", { href }, h("span", { class: "pic" }, icon(i), i === "alerts" ? h("b", { class: "t-count", hidden: true }) : null), t === "All functions" ? "Functions" : t)));
  const sample = mode === "sample" ? h("a", { class: "t-sample", href: "#/settings" }, "Sample data") : null;
  clear(document.getElementById("app"), h("a", { class: "t-skip", href: "#main", onclick: (e) => { e.preventDefault(); main.el.focus(); } }, "Skip to content"),
    h("header", { class: "t-top" }, h("a", { class: "brand", href: "#/", "aria-label": NAME, ...raw }, mark(), h("span", {}, NAME)), searchBar(), sample, clock, lang, colours), tape(), rail(), h("div", { class: "t-panes" }, main.el, side.el), menu);
}
addEventListener("bloom:unread", (e) => { unread = e.detail; for (const b of document.querySelectorAll(".t-count")) { b.hidden = !unread; b.textContent = unread > 99 ? "99+" : String(unread); } document.title = document.title.replace(/^\(\d+\) /, "") && `${unread ? `(${unread}) ` : ""}${document.title.replace(/^\(\d+\) /, "")}`; });

async function start() {
  await Promise.all([startLanguage(), data.startData()]);
  startHost(); startLocal().catch((e) => console.error(e)); pinned = prefs.get("beside"); shell(); route();
  addEventListener("hashchange", route); wide.addEventListener("change", layout);
  // Alerts watch in the background while any screen is open.
  (globalThis.requestIdleCallback ?? setTimeout)(() => keepRunning("21").then(() => { if (main.id === "21") show("21"); }).catch((e) => console.error(e)));
  if ("serviceWorker" in navigator && isSecureContext) {
    const begun = Date.now(), had = navigator.serviceWorker.controller; let again = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !again) { again = true; location.reload(); } });
    // A new version waiting from last time takes over now, before any work has started.
    navigator.serviceWorker.register("sw.js").then((reg) => { if (reg.waiting && Date.now() - begun < 5000) reg.waiting.postMessage("update"); }).catch(() => { /* only offline use is lost */ });
  }
}
start().catch((e) => { console.error(e); clear(document.getElementById("app"), h("div", { class: "t-boot" }, h("p", {}, "The terminal could not start. Check the connection and try again."), h("button", { type: "button", onclick: () => location.reload() }, "Try again"))); });
