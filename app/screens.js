/** The terminal's own screens: market home, companies, one company, all functions, settings. */
import { BloomError, FRESHNESS, HOLIDAYS, formatINR, formatINRCompact, formatIST, formatNumber, formatPercent, formatQuarter, freshness, istDate, marketStatus, nextTradingDay, safeUrl, sessionFor } from "../shared/bloom-core.js";
import { badge, change, clear, download, errorText, h, lineChart, notice, readFile, sparkline, table, toast } from "../shared/ui.js";
import * as data from "./data.js";
import { FUNCTIONS, GROUPS } from "./catalog.js";
import { choose, chosen } from "./host.js";
import { getLang, setLang } from "./i18n.js";
import { dailyCloses, groupBy, intraday, quarterly, quoteOf, upcoming } from "./market-math.js";
import { NAME, VERSION } from "./brand.js";
import { mode, prefs, setTheme, theme } from "./prefs.js";
import { dayPlan } from "./days.js";
import { likelySplits, splits } from "./splits.js";

/** The symbol in use today. A renamed company keeps its first key, so saved records still fit. */
export const symbolOf = (key) => data.companies.renamed.get(key) ?? key.slice(key.indexOf(":") + 1);
export const nameOf = (key) => data.companies.directory.resolve(key)?.name ?? symbolOf(key);
export const companyLink = (key) => `#/c/${encodeURIComponent(key)}`;
const isIndex = (key) => data.companies.directory.resolve(key)?.kind === "index";
export const money = (key, v) => (v === null || v === undefined ? "–" : isIndex(key) ? formatNumber(v, 2) : formatINR(v));
const raw = { translate: "no" };
const clock = (ms) => formatIST(ms, "time");

/* ---- watchlist ---- */
export const watchlist = {
  get: () => prefs.get(`${mode}.watchlist`) ?? (mode === "sample" ? data.companies.list.filter((c) => c.kind !== "index").map((c) => c.key) : []),
  has: (k) => watchlist.get().includes(k),
  toggle(k) { const l = watchlist.get(), on = !l.includes(k); prefs.set(`${mode}.watchlist`, on ? [...l, k] : l.filter((x) => x !== k)); dispatchEvent(new Event("bloom:watch")); return on; },
};
export function star(key, words = false) {
  const b = h("button", { type: "button", class: words ? "" : "plain star" });
  const draw = () => { const on = watchlist.has(key); clear(b, h("span", { "aria-hidden": "true" }, on ? "★" : "☆"), words ? (on ? "In your watchlist" : "Add to watchlist") : null); b.setAttribute("aria-pressed", String(on)); if (!words) b.setAttribute("aria-label", on ? `Remove ${symbolOf(key)} from watchlist` : `Add ${symbolOf(key)} to watchlist`); };
  b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); watchlist.toggle(key); draw(); };
  draw(); return b;
}

/* ---- pieces ---- */
const panel = (title, body, { side = null, flush = true, cls = "" } = {}) => h("section", { class: `panel ${cls}` }, h("header", {}, h("h2", {}, title), side), flush ? body : h("div", { class: "body" }, body));
/** A box that fills itself and keeps its own errors. */
export function box(title, load, options = {}) {
  const body = h("div", {}, h("p", { class: "empty" }, "Loading…")); let run = 0;
  const el = panel(title, body, options);
  el.reload = async () => { const mine = ++run; try { const made = await load(); if (mine === run) clear(body, made); } catch (e) { if (!(e instanceof BloomError)) console.error(e); if (mine === run) clear(body, h("div", { class: "empty" }, notice(errorText(e), "error"), h("button", { type: "button", onclick: el.reload }, "Try again"))); } };
  el.reload(); return el;
}
const more = (href, text) => h("a", { href, class: "small" }, text);
const items = (rows, draw, empty) => (rows.length ? h("ul", { class: "t-items" }, rows.map(draw)) : h("p", { class: "empty" }, empty));
const byLine = (r, withCompany) => [withCompany && r.instrument ? [h("a", { href: companyLink(r.instrument), ...raw }, nameOf(r.instrument)), ", "] : null, h("span", raw, r.source.name), ", ", formatIST(r.at, "short")];
const newsItem = (withCompany) => (r) => { const url = safeUrl(r.source.url); return h("li", {}, h("h3", raw, url ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, r.title) : r.title), r.body ? h("p", { class: "small", ...raw }, r.body.length > 220 ? r.body.slice(0, 217) + "…" : r.body) : null, h("p", { class: "small muted" }, byLine(r, withCompany))); };
const eventItem = (withCompany) => (r) => h("li", { class: "t-date" }, h("b", {}, formatIST(r.eventAt, "short").split(",")[0]), h("div", {}, h("h3", raw, r.title), h("p", { class: "small muted" }, withCompany ? [h("a", { href: companyLink(r.instrument), ...raw }, nameOf(r.instrument)), ", "] : null, r.kind)));

/* ---- the trading day ---- */
const PHASE = { "pre-open": "Pre-open session", open: "Market open", "closing-auction": "Closing auction", "post-close": "Post-close session", closed: "Market closed", unannounced: "Special session today", unknown: "Market hours not known" };
export const phaseText = () => PHASE[marketStatus(Date.now(), "equity").phase];
export const isOpen = () => ["open", "pre-open", "closing-auction"].includes(marketStatus(Date.now(), "equity").phase);
function tradingDay() {
  const el = h("section", { class: "t-day", "aria-label": "Trading day" });
  el.draw = () => {
    const now = Date.now(), s = marketStatus(now, "equity"), today = istDate(now); let session = null, date = today;
    try { session = sessionFor(today); if (!session.phases?.length || session.phases.at(-1).to <= now) { date = nextTradingDay(today); session = sessionFor(date); } } catch { session = null; }
    const P = session?.phases ?? [], a = P[0]?.from, b = P.at(-1)?.to;
    const line = s.phase === "closed" ? [s.reason && s.reason !== "Weekend" ? s.reason : HOLIDAYS[today], s.nextOpen ? `Opens ${formatIST(s.nextOpen)}` : null].filter(Boolean).join(". ") : s.until ? `Until ${clock(s.until)}` : "";
    clear(el, h("div", { class: "t-state" }, h("h1", {}, PHASE[s.phase]), h("p", { class: "muted" }, line)),
      P.length ? h("div", { class: "t-ribbon", "aria-hidden": "true" }, P.map((p, i) => [i && p.from > P[i - 1].to ? h("span", { class: "gap", style: { flex: `${p.from - P[i - 1].to} 0 0` } }) : null, h("span", { class: `${p.phase} ${p.from <= now && now < p.to ? "active" : ""}`, style: { flex: `${p.to - p.from} 0 0` } }, p.phase === "open" ? `${clock(p.from)}–${clock(p.to)}` : null)]), now >= a && now < b ? h("i", { style: { left: `${((now - a) / (b - a)) * 100}%` } }) : null) : null);
  };
  el.draw(); return el;
}

/* ---- adding prices ---- */
/** NSE asks for permission before a site links to it, so its addresses are shown as text with a button to copy them. */
export const address = (text) => h("span", { class: "t-address" }, h("code", raw, text), h("button", { type: "button", class: "plain", onclick: async () => { try { await navigator.clipboard.writeText(`https://${text}`); toast("Copied. Paste it in a new tab"); } catch { toast("Select the address and copy it"); } } }, "Copy address"));
function importer(result) {
  const take = async (files) => {
    if (!files.length) return;
    clear(result, h("p", {}, "Reading the file…"));
    try {
      if (!data.market) throw new BloomError("UNAVAILABLE", "The price store could not be opened. Reload the page and try again");
      const r = await data.market.importFiles([...files]), dates = data.market.dates(), trouble = (kind) => r.problems.map((x) => notice([h("b", raw, x.file), ": ", x.message], kind));
      if (!r.loaded.length && !r.flows) { clear(result, trouble("error")); return; }
      clear(result, notice(r.loaded.length ? `Done. The terminal now has ${formatNumber(dates.length)} trading ${dates.length === 1 ? "day" : "days"} of prices, the newest from ${dayText([...dates].sort().at(-1))}.` : "Done."), trouble("warn"));
      toast(r.saved ? "File added" : "This browser could not keep the file. It lasts until you close the page");
    } catch (e) { if (!(e instanceof BloomError)) console.error(e); clear(result, notice(errorText(e), "error")); }
  };
  const input = h("input", { type: "file", multiple: true, accept: ".csv,.zip,text/csv,application/zip", tabindex: "-1", "aria-hidden": "true", class: "sr", onchange: () => { take(input.files).finally(() => { input.value = ""; }); } });
  return { take, input };
}
export function fileButton(text, primary = false) { const result = h("div", { "aria-live": "polite" }), { input } = importer(result); return h("div", {}, h("button", { class: primary ? "primary" : null, type: "button", onclick: () => input.click() }, text), input, result); }
function priceStep() {
  const result = h("div", { "aria-live": "polite" }), { take, input } = importer(result);
  const el = h("section", { class: "panel t-step", ondragover: (e) => { e.preventDefault(); el.classList.add("over"); }, ondragleave: () => el.classList.remove("over"), ondrop: (e) => { e.preventDefault(); el.classList.remove("over"); take(e.dataTransfer.files); } },
    h("div", { class: "body stack" }, h("div", {}, h("h2", {}, "Add real prices, free"), h("p", { class: "muted" }, "Each evening NSE and BSE publish a file with every share's closing price, called the bhavcopy. Download it, then open it here. It stays on this device. You can choose many days at once.")),
      h("ol", { class: "t-steps" },
        h("li", {}, h("b", {}, "NSE, every listed share"), address("www.nseindia.com/all-reports"), h("span", { class: "small muted" }, "Choose “CM-UDiFF Common Bhavcopy Final (zip)”.")),
        h("li", {}, h("b", {}, "BSE, only for companies not on NSE"), h("a", { href: "https://www.bseindia.com/markets/MarketInfo/BhavCopy.aspx", target: "_blank", rel: "noopener noreferrer" }, "Open the BSE page"))),
      h("div", { class: "row" }, h("button", { class: "primary", type: "button", onclick: () => input.click() }, "Open the file here"), input), result));
  return el;
}

/* ---- home ---- */
export async function latestQuotes() {
  const m = groupBy(await data.prices({ days: 2 })), out = new Map([...m].map(([k, r]) => [k, quoteOf(r)]));
  // Half the price after a bonus is not a fall, so no change is shown until the person says what happened.
  for (const s of await data.suspects()) { const q = out.get(s.instrument); if (q && !s.known && istDate(q.at) === s.date) { q.percent = null; q.change = null; } }
  return out;
}
export function heat(members, quotes) {
  const rows = members.map((k) => ({ k, q: quotes.get(k) })).sort((a, b) => (b.q?.percent ?? -999) - (a.q?.percent ?? -999));
  return h("ul", { class: "t-heat" }, rows.map(({ k, q }) => { const p = q?.percent ?? null, level = p === null ? 0 : Math.min(3, Math.ceil(Math.abs(p))); return h("li", {}, h("a", { href: companyLink(k), class: p > 0 ? `up${level}` : p < 0 ? `down${level}` : "", title: nameOf(k), ...raw }, h("b", {}, symbolOf(k)), h("span", {}, p === null ? "–" : formatPercent(p)))); }));
}
function indexPanel() {
  const ids = data.companies.groups.map((g) => g.id); let pick = ids.includes(prefs.get(`${mode}.group`)) ? prefs.get(`${mode}.group`) : ids.find((g) => g === "NIFTY BANK") ?? ids[0];
  const tabs = h("div", { class: "t-seg", role: "group", "aria-label": "Index" });
  const el = box("Index companies", async () => {
    clear(tabs, ids.map((g) => h("button", { type: "button", "aria-pressed": String(g === pick), onclick: () => { pick = g; prefs.set(`${mode}.group`, g); el.reload(); } }, groupName(g))));
    const group = data.companies.groups.find((g) => g.id === pick); if (!group) return h("p", { class: "empty" }, "The company list could not be loaded.");
    const quotes = await latestQuotes(), moves = group.members.map((k) => quotes.get(k)?.percent).filter((x) => Number.isFinite(x)), up = moves.filter((x) => x > 0).length, down = moves.filter((x) => x < 0).length;
    return h("div", { class: "body stack" }, h("p", { class: "small muted" }, `${moves.length ? `${up} rose, ${down} fell, ${moves.length - up - down} unchanged` : `${group.members.length} companies`}${group.asOf ? `. List as of ${formatIST(`${group.asOf}T12:00:00+05:30`).split(",")[0]}` : ""}`), heat(group.members, quotes), h("div", {}, more(`#/companies/${encodeURIComponent(pick)}`, "Open as a list"), /BANK/.test(pick) ? [" · ", more("#/banks", "Open the banks screen")] : null));
  }, { side: tabs });
  return el;
}
export const groupName = (id) => data.companies.groups.find((g) => g.id === id)?.name ?? id;
function watchPanel() {
  return box("Watchlist", async () => {
    const keys = watchlist.get(); if (!keys.length) return h("div", { class: "empty" }, "Your watchlist is empty. Press the star beside a company to add it.", more("#/companies", "Choose companies"), mode === "live" ? h("button", { type: "button", onclick: () => { prefs.set(`${mode}.watchlist`, data.companies.groups.find((g) => g.id === "NIFTY BANK")?.members ?? []); dispatchEvent(new Event("bloom:watch")); } }, "Start with the Bank Nifty banks") : null);
    const m = groupBy(await data.prices({ instruments: keys }));
    return h("ul", { class: "t-watch" }, keys.map((k) => { const r = m.get(k) ?? [], q = quoteOf(r), line = intraday(r); return h("li", {}, star(k), h("a", { href: companyLink(k) }, h("span", { class: "who", ...raw }, h("b", {}, symbolOf(k)), h("span", { class: "small muted" }, nameOf(k))), sparkline((line.length > 1 ? line : dailyCloses(r).slice(-22)).map((p) => p.price)), h("span", { class: "right" }, h("b", {}, q ? money(k, q.price) : "–"), q?.percent != null ? change(q.percent, formatPercent(Math.abs(q.percent), { plus: false })) : h("span", { class: "muted" }, "–")))); }));
  }, { side: more("#/companies", "Add companies") });
}
function moversPanel() {
  return box("Biggest moves", async () => {
    const quotes = [...(await latestQuotes())].filter(([k, q]) => q?.percent != null && !isIndex(k)).sort((a, b) => b[1].percent - a[1].percent);
    if (!quotes.length) return h("p", { class: "empty" }, "Shown once there are prices for two trading days.");
    const part = (title, rows) => h("div", {}, h("h3", { class: "t-sub" }, title), h("ul", { class: "t-lines" }, rows.map(([k, q]) => h("li", {}, h("a", { href: companyLink(k), ...raw }, symbolOf(k)), h("span", { class: "right" }, money(k, q.price)), change(q.percent, formatPercent(Math.abs(q.percent), { plus: false }))))));
    return h("div", { class: "t-two" }, part("Rose most", quotes.slice(0, 6).filter(([, q]) => q.percent > 0)), part("Fell most", quotes.slice(-6).reverse().filter(([, q]) => q.percent < 0)));
  }, { side: more("#/f/05", "Screener") });
}
const sharesText = (s) => `${s.old} old for ${s.new} new shares on ${dayText(s.date)}`;
/** Shown only when a price moved like a split or bonus. */
function splitPanel() {
  const body = h("div"), el = panel("Possible splits and bonuses", body); el.hidden = true;
  el.reload = async () => {
    const list = await data.suspects(); el.hidden = !list.length; if (!list.length) return;
    clear(body, h("p", { class: "body small muted" }, "These prices jumped overnight as they do after a split or bonus. Open each one and say what happened, so charts and predictions are right."),
      h("ul", { class: "t-lines" }, list.slice(0, 8).map((s) => h("li", {}, h("a", { href: companyLink(s.instrument), ...raw }, symbolOf(s.instrument)), h("span", { class: "muted" }, dayText(s.date)), h("span", { class: "num", ...raw }, `${formatNumber(s.before, 2)} → ${formatNumber(s.after, 2)}`)))), list.length > 8 ? h("p", { class: "body small muted" }, `And ${list.length - 8} more.`) : null);
  };
  el.reload().catch((e) => console.error(e)); return el;
}
/** On a company's page: asks about each jump, and lists the answers given. */
function splitNotes(key) {
  const el = h("div", { class: "stack" });
  el.reload = async () => {
    const open = data.unanswered(likelySplits((await data.prices({ instruments: [key], asTraded: true })))), done = splits.of(key);
    clear(el, open.map((s) => {
      const old = h("input", { type: "number", min: "1", step: "1", inputmode: "numeric", value: s.old ?? "", "aria-label": "Shares before" }), now = h("input", { type: "number", min: "1", step: "1", inputmode: "numeric", value: s.new ?? "", "aria-label": "Shares after" }), wrong = h("p", { class: "down small", role: "alert", hidden: true }, "Enter two different whole numbers.");
      return h("section", { class: "panel t-step" }, h("div", { class: "body stack" }, h("h2", {}, "Was this a split or bonus?"), h("p", {}, `On ${dayText(s.date)} the price went from ${formatINR(s.before)} to ${formatINR(s.after)} overnight. Check the company's announcement. If it was a split or bonus, older prices will be corrected here and in the charts, screener, risk and predictions.`),
        h("div", { class: "row t-became" }, h("span", {}, "Every"), old, h("span", {}, "old shares became"), now), wrong,
        h("div", { class: "row" }, h("button", { type: "button", class: "primary", onclick: () => { const a = Number(old.value), b = Number(now.value); if (!(Number.isInteger(a) && Number.isInteger(b) && a > 0 && b > 0 && a !== b)) { wrong.hidden = false; return; } data.answerSplit(key, s.date, { old: a, new: b }); } }, "Correct older prices"), h("button", { type: "button", onclick: () => data.answerSplit(key, s.date, { old: 1, new: 1 }) }, "No, the move was real"))));
    }), done.map((s) => h("p", { class: "small muted row" }, h("span", {}, s.old === s.new ? `You marked the move on ${dayText(s.date)} as real.` : `Older prices are corrected: ${sharesText(s)}.`), h("button", { type: "button", class: "plain", onclick: () => data.answerSplit(key, s.date, null) }, "Undo"))));
  };
  el.reload().catch((e) => console.error(e)); return el;
}
/** How many days are loaded and which are missing. */
function daysPanel() {
  const el = h("section", { class: "panel" }); let all = false;
  el.draw = () => {
    const dates = data.market?.dates() ?? [], goal = dates.length < 30 ? 30 : 251, { missing, next, have } = dayPlan(dates, goal), list = [...missing, ...next], shown = all ? list : list.slice(0, 10); el.hidden = !have; if (!have) return;
    const day = (d) => h("span", { class: "t-tag" }, dayText(d)), old = el.querySelector("[aria-live]")?.textContent;
    clear(el, h("header", {}, h("h2", {}, "Price files"), h("span", { class: "small muted" }, have < goal ? `${formatNumber(have)} of ${goal} days` : `${formatNumber(have)} days`)), h("div", { class: "body stack" },
      h("progress", { max: goal, value: Math.min(have, goal), "aria-label": "Days loaded" }),
      h("p", { class: "small muted" }, have < 30 ? "30 days are enough for entry and exit prices. 251 also give them a score, and a 52-week high and low." : have < 251 ? "Entry and exit prices work now. 251 days also give them a score, and a 52-week high and low." : "You have enough days for every tool."),
      missing.length ? h("p", {}, missing.length === 1 ? "1 day is missing since your first file." : `${formatNumber(missing.length)} days are missing since your first file.`) : h("p", {}, "No day is missing since your first file."),
      list.length ? [h("h3", { class: "small" }, missing.length ? "Download these" : "Next days to download"), h("div", {}, shown.map(day)), list.length > shown.length ? h("div", {}, h("button", { type: "button", class: "plain", onclick: () => { all = true; el.draw(); } }, `Show all ${formatNumber(list.length)}`)) : null] : null,
      fileButton("Open price files"), h("p", { class: "small muted" }, "You can choose many files at once. On a computer, hold Ctrl and click each one, or press Ctrl and A for the whole folder."), old ? h("p", { class: "small", role: "status" }, old) : null));
  };
  el.draw(); return el;
}
function flowsPanel() {
  return box("Foreign and domestic funds", async () => {
    const all = data.market?.flows() ?? [], days = [...new Set(all.map((f) => f.date))].slice(0, 8), get = (d, who) => all.find((f) => f.date === d && f.who === who)?.net ?? null, cell = (v) => (v === null ? "–" : change(v, formatINRCompact(Math.abs(v), { short: true, decimals: 0 })));
    if (!days.length) return h("div", { class: "empty" }, "See each day whether foreign investors (FII) were buying or selling. Download the FII and DII file from NSE and open it here, the same way as prices.", address("www.nseindia.com/reports/fii-dii"), fileButton("Open the file here"));
    return table({ caption: "Net buying by day", rows: days, columns: [{ label: "Day", cell: (d) => dayText(d) }, { label: "Foreign (FII)", right: true, cell: (d) => cell(get(d, "FII")) }, { label: "Domestic (DII)", right: true, cell: (d) => cell(get(d, "DII")) }] });
  });
}
export const dayText = (d) => formatIST(`${d}T12:00:00+05:30`).split(",")[0];
const ECONOMY = [["CPI", "Retail inflation", "year"], ["Policy rate", "RBI repo rate", "value"], ["Industrial production", "Industrial growth", "year"], ["Real GDP growth", "GDP growth", "value"]];
function economyPanel() {
  return box("Indian economy", async () => {
    const all = await data.records("09"), cards = [];
    for (const [id, title, how] of ECONOMY) {
      const rows = all.filter((r) => r.indicator === id && r.country === "IN").sort((a, b) => (a.period < b.period ? 1 : -1)), r = rows[0]; if (!r) continue;
      let value = r.value;
      if (how === "year" && r.unit === "index") { const before = `${Number(r.period.slice(0, 4)) - 1}${r.period.slice(4)}`, old = rows.find((x) => x.period === before && x.base === r.base); if (!old) continue; value = (r.value / old.value - 1) * 100; }
      const p = /^(\d{4})-(\d\d)$/.exec(r.period);
      cards.push(h("div", {}, h("dt", {}, title), h("dd", {}, formatPercent(value, { plus: false })), h("p", { class: "small muted" }, p ? formatIST(`${r.period}-15T12:00:00+05:30`).split(",")[0].replace(/^\d+ /, "") : formatQuarter(r.period) === "–" ? r.period : formatQuarter(r.period))));
    }
    return cards.length ? h("dl", { class: "t-eco body" }, cards) : h("p", { class: "empty" }, "No figures yet.");
  }, { side: more("#/f/09", "All figures") });
}
/** Crude oil and the rupee, because both move Indian shares and banks. */
function crudePanel() {
  return box("War and crude oil", async () => {
    const all = await data.records("01"), cards = [];
    for (const [key, title, show] of [["FX:XBRUSD", "Brent crude, US dollars a barrel", (v) => `$${v.toFixed(2)}`], ["FX:USDINR", "Rupees for a dollar", (v) => `₹${v.toFixed(2)}`]]) {
      const rows = all.filter((r) => r.instrument === key).slice(0, 6), r = rows[0]; if (!r) continue;
      const move = rows[5] ? (r.price / rows[5].price - 1) * 100 : null;
      cards.push(h("div", {}, h("dt", {}, title), h("dd", {}, show(r.price)), h("p", { class: "small muted" }, dayText(r.at.slice(0, 10)), move === null ? null : [" · ", h("span", {}, `${formatPercent(move)} over five readings`)])));
    }
    return [cards.length ? h("dl", { class: "t-eco body" }, cards) : null, h("p", { class: "body small" }, "Costlier crude usually hurts India, which buys most of its oil abroad. It can lift inflation, weaken the rupee and lead foreign funds to sell bank shares.")];
  }, { side: more("#/f/24", "Crude and events") });
}
export function homeScreen({ leave }) {
  const day = tradingDay(), i = setInterval(() => document.hidden || day.draw(), 20000);
  const crude = mode === "live" ? crudePanel() : null, index = indexPanel(), watch = watchPanel(), moves = moversPanel(), eco = economyPanel(), flows = mode === "live" ? flowsPanel() : null, odd = splitPanel(), files = mode === "live" ? daysPanel() : null;
  const news = box("News", async () => items((await data.records("02")).slice(0, 7), newsItem(true), "No news has been added yet."), { side: more("#/f/02", "All news") });
  const events = box("Coming up", async () => items(upcoming(await data.records("17"), Date.now()).slice(0, 7), eventItem(true), "No company events have been added yet."), { side: more("#/f/17", "Calendar") });
  const step = h("div");
  const ask = async () => { if (mode === "live") { const has = await data.hasPrices(); clear(step, has ? null : priceStep()); step.hidden = has && !step.firstChild; } else step.hidden = true; }; ask();
  const stop = data.onChange((id) => { if (id === "01" || id === "00") { index.reload(); watch.reload(); moves.reload(); odd.reload(); files?.draw(); flows?.reload(); crude?.reload(); ask(); } if (id === "02") news.reload(); if (id === "17") events.reload(); if (id === "09") eco.reload(); });
  addEventListener("bloom:watch", watch.reload);
  leave(() => { clearInterval(i); stop(); removeEventListener("bloom:watch", watch.reload); });
  return [day, step, odd, h("div", { class: "t-home" }, h("div", { class: "col" }, index, moves, eco), h("div", { class: "col" }, crude, watch, files, flows), h("div", { class: "col" }, events, news))];
}

/* ---- companies ---- */
export function companiesScreen({ part, leave }) {
  const sectors = [...new Set(data.companies.list.map((c) => c.sector).filter(Boolean))].sort(), groups = data.companies.groups;
  const state = { q: "", group: groups.some((g) => g.id === part) ? part : "", sector: "" };
  const out = h("div"), count = h("p", { class: "small muted", role: "status" });
  const chips = h("div", { class: "t-seg", role: "group", "aria-label": "Index" }); let quotes = new Map();
  const draw = () => {
    clear(chips, [["", "All companies"], ...groups.map((g) => [g.id, g.name ?? g.id]), ["*", "Watchlist"]].map(([v, t]) => h("button", { type: "button", "aria-pressed": String(v === state.group), onclick: () => { state.group = v; draw(); } }, t)));
    const only = state.group === "*" ? new Set(watchlist.get()) : state.group ? new Set(groups.find((g) => g.id === state.group).members) : null, q = state.q.trim().toLowerCase();
    const rows = data.companies.list.filter((c) => c.kind !== "index" && (!only || only.has(c.key)) && (!state.sector || c.sector === state.sector) && (!q || c.name.toLowerCase().includes(q) || c.listings.some((l) => l.toLowerCase().includes(q)) || c.isin?.toLowerCase() === q || c.aliases?.some((a) => a.toLowerCase().includes(q))));
    count.textContent = `${formatNumber(rows.length)} ${rows.length === 1 ? "company" : "companies"}`;
    const anySector = sectors.length > 0;
    clear(out, table({ caption: "Companies", step: 100, rows, empty: state.group === "*" ? "Your watchlist is empty. Press the star beside a company to add it." : "No company matches.", columns: [
      { label: "Company", sort: (c) => c.name, cell: (c) => h("div", { class: "t-name" }, star(c.key), h("a", { href: companyLink(c.key), ...raw }, h("b", {}, c.name), h("span", { class: "small muted" }, c.listings.map((l) => l.replace(":", " ")).join(", ")))) },
      { label: "Price", right: true, sort: (c) => quotes.get(c.key)?.price, cell: (c) => money(c.key, quotes.get(c.key)?.price) },
      { label: "Change", right: true, sort: (c) => quotes.get(c.key)?.percent, cell: (c) => { const p = quotes.get(c.key)?.percent; return p == null ? "–" : change(p, formatPercent(Math.abs(p), { plus: false })); } },
      { label: "Volume", right: true, sort: (c) => quotes.get(c.key)?.volume, cell: (c) => { const v = quotes.get(c.key)?.volume; return v == null ? "–" : formatNumber(v); } },
      ...(anySector ? [{ label: "Sector", sort: (c) => c.sector, cell: (c) => c.sector ?? "–" }] : []),
      { label: "Index", cell: (c) => { const g = data.groupsOf(c.key); return g.length ? g.map((x) => h("span", { class: "t-tag" }, groupName(x))) : "–"; } }] }));
  };
  const reload = async () => { quotes = await latestQuotes(); draw(); };
  draw(); reload(); const stop = data.onChange((id) => (id === "01" || id === "00") && reload()); leave(stop);
  let wait; const search = h("input", { type: "search", autocomplete: "off", placeholder: "Name, symbol, BSE code or ISIN", oninput: () => { clearTimeout(wait); wait = setTimeout(() => { state.q = search.value; draw(); }, 120); } });
  const credit = data.companies.sources?.length ? h("p", { class: "small muted" }, "Company list from ", data.companies.sources.map((s, i) => [i ? ", " : "", h("a", { href: safeUrl(s.url) ?? "#", target: "_blank", rel: "noopener noreferrer", ...raw }, s.name)]), data.companies.asOf ? `, ${formatIST(`${data.companies.asOf}T12:00:00+05:30`).split(",")[0]}` : null, ".") : null;
  return [h("h1", {}, "Companies"), h("div", { class: "row end" }, h("label", { class: "grow" }, "Find a company", search), sectors.length ? h("label", { class: "pick" }, "Sector", h("select", { onchange: (e) => { state.sector = e.target.value; draw(); } }, h("option", { value: "" }, "Every sector"), sectors.map((s) => h("option", { value: s }, s)))) : null), chips, count, h("section", { class: "panel" }, out), credit];
}

/* ---- one company ---- */
const LINKS = ["20", "04", "06", "03", "10", "13", "17", "16", "02", "23", "19", "21"];
export function companyScreen({ part, leave }) {
  const c = data.companies.directory.resolve(part); if (!c) return [h("h1", {}, "No company matches"), h("p", { class: "muted", ...raw }, part), h("p", {}, h("a", { href: "#/companies" }, "All companies"))];
  choose(c.key); const key = c.key, isIdx = c.kind === "index";
  const quote = box("Price", async () => {
    const rows = await data.prices({ instruments: [key] }), q = quoteOf(rows); if (!q) return h("div", { class: "empty" }, "There is no price for this company yet.", mode === "live" ? h("a", { class: "button", href: "#/f/01" }, "Add prices") : null);
    const day = intraday(rows), closes = dailyCloses(rows), ranges = [["1 day", day], ["1 month", closes.slice(-22)], ["3 months", closes.slice(-64)], ["1 year", closes.slice(-250)], ["All", closes]].filter(([, p], n) => p.length > 1 && (n < 2 || p.length > [0, 0, 22, 64, 250][n]));
    const plot = h("div"), seg = h("div", { class: "t-seg", role: "group", "aria-label": "Period" });
    const pick = (name) => { const [now, points] = ranges.find(([n]) => n === name) ?? ranges.at(-1); prefs.set("range", now); clear(seg, ranges.map(([n]) => h("button", { type: "button", "aria-pressed": String(n === now), onclick: () => pick(n) }, n))); const daily = now !== "1 day", d = (v) => formatIST(v).split(",")[0]; clear(plot, lineChart({ x: points.map((p) => p.at), series: [{ name: "Price", values: points.map((p) => p.price) }], label: `${c.name}`, height: 280, format: (v) => money(key, v), formatX: daily ? d : (v) => formatIST(v, "short"), formatTick: daily ? (v) => d(v).replace(/ \d{4}$/, "") : clock })); };
    if (ranges.length) pick(prefs.get("range")); else clear(plot, h("p", { class: "muted small" }, "Add more trading days to see a chart."));
    const fact = (t, v) => h("div", {}, h("dt", {}, t), h("dd", { class: "num" }, v));
    return h("div", { class: "body stack" }, h("div", { class: "t-quote" }, h("div", {}, h("strong", { class: "t-price num" }, money(key, q.price)), h("div", { class: "row" }, q.percent === null ? null : change(q.change, `${formatNumber(Math.abs(q.change), 2)} (${formatPercent(Math.abs(q.percent), { plus: false })})`), badge(freshness(q.at, { quality: q.quality, segment: "equity" }), q.at))), seg), plot,
      h("dl", { class: "facts" }, fact("Previous close", money(key, q.previousClose)), fact("Open", money(key, q.open)), fact("High", money(key, q.high)), fact("Low", money(key, q.low)), fact("Volume", q.volume === null ? "–" : formatNumber(q.volume)), fact("Highest close", money(key, Math.max(...closes.slice(-250).map((x) => x.price)))), fact("Lowest close", money(key, Math.min(...closes.slice(-250).map((x) => x.price))))), h("p", { class: "small muted" }, "Source: ", h("span", raw, q.source.name), ". ", splits.of(key).some((s) => s.old !== s.new) ? "Prices before the split or bonus are corrected." : "Prices are as traded, not adjusted for splits or bonuses."));
  });
  const of = async (id) => (await data.records(id)).filter((r) => r.instrument === key);
  const none = (text, id) => h("div", { class: "empty" }, text, mode === "live" ? h("a", { href: `#/f/${id}`, class: "small" }, "Add data") : null);
  const jumps = isIdx ? null : splitNotes(key), boxes = { "01": quote };
  if (!isIdx) {
    boxes["03"] = box("Results", async () => { const { rows, basis } = quarterly(await of("03")); return rows.length ? [table({ caption: "Results", rows, columns: [{ label: "Quarter", cell: (r) => formatQuarter(r.period) }, { label: "Revenue", right: true, cell: (r) => formatINRCompact(r.revenue, { short: true, decimals: 0 }) }, { label: "Profit", right: true, cell: (r) => formatINRCompact(r.profit, { short: true, decimals: 0 }) }, { label: "Margin", right: true, cell: (r) => formatPercent(r.margin, { plus: false, decimals: 1 }) }, { label: "Revenue growth", right: true, cell: (r) => (r.growth === null ? "–" : formatPercent(r.growth, { decimals: 1 })) }] }), h("p", { class: "small muted t-foot" }, basis === "standalone" ? "Standalone" : "Consolidated", ". ", h("span", raw, rows[0].source.name))] : none("No results have been added for this company.", "03"); }, { side: more("#/f/03", "See more") });
    boxes["10"] = box("Shareholding", async () => {
      const rows = [...new Map((await of("10")).toReversed().map((r) => [r.period, r])).values()].sort((a, b) => (a.period < b.period ? 1 : -1)), [a, b] = rows; if (!a) return none("No shareholding has been added for this company.", "10");
      const parts = [["promoters", "Promoters"], ["fpi", "Foreign investors (FPI)"], ["dii", "Domestic institutions (DII)"], ["other", "Public and others"]];
      return h("div", { class: "body stack" }, h("div", { class: "t-stack", "aria-hidden": "true" }, parts.map(([k], n) => h("span", { style: { flex: `${a[k]} 0 0`, background: `var(--series-${n + 1})` } }))), h("ul", { class: "t-lines key" }, parts.map(([k, t], n) => h("li", {}, h("span", {}, h("i", { style: { background: `var(--series-${n + 1})` } }), t), h("b", { class: "right" }, formatPercent(a[k], { plus: false })), b ? change(a[k] - b[k], formatNumber(Math.abs(a[k] - b[k]), 2)) : h("span")))), h("p", { class: "small muted" }, formatQuarter(a.period), b ? [". ", "Last column: change in percentage points from the quarter before."] : null));
    }, { side: more("#/f/10", "See more") });
    boxes["17"] = box("Coming up", async () => { const r = upcoming(await of("17"), Date.now()).slice(0, 6); return r.length ? items(r, eventItem(false)) : none("No events have been added for this company.", "17"); }, { side: more("#/f/17", "See more") });
    boxes["16"] = box("Supply chain", async () => { const all = (await data.records("16")).filter((r) => !r.ended), up = all.filter((r) => r.customer === key), down = all.filter((r) => r.instrument === key); if (!up.length && !down.length) return none("No suppliers or customers have been added.", "16"); const p = (t, rows, side) => (rows.length ? h("div", {}, h("h3", { class: "t-sub" }, t), h("ul", { class: "t-lines" }, rows.map((r) => h("li", raw, h("a", { href: companyLink(r[side]) }, nameOf(r[side])), h("span", { class: "muted" }, r.product))))) : null); return [p("Suppliers", up, "instrument"), p("Customers", down, "customer")]; }, { side: more("#/f/16", "See more") });
  }
  boxes["02"] = box("News", async () => { const r = (await of("02")).slice(0, 6); return r.length ? items(r, newsItem(false)) : none("No news has been added for this company.", "02"); }, { side: more("#/f/02", "See more") });
  leave(data.onChange((id) => { boxes[id]?.reload(); if (id === "01") jumps?.reload(); }));
  const tools = LINKS.map((id) => FUNCTIONS.find((f) => f.id === id)).filter((f) => f && (!isIdx || ["20", "04", "13", "02", "21"].includes(f.id)));
  return [h("div", { class: "t-head" }, h("div", {}, h("h1", raw, c.name), h("p", { class: "muted small" }, h("span", raw, c.listings.map((l) => l.replace(":", " ")).join(", ")), c.isin ? [", ISIN ", h("span", raw, c.isin)] : null, c.sector ? [", ", c.sector] : null), h("p", {}, data.groupsOf(key).map((g) => h("a", { class: "t-tag", href: `#/companies/${encodeURIComponent(g)}` }, groupName(g))))), star(key, true)),
    h("nav", { class: "t-tools", "aria-label": "Study this company" }, tools.map((f) => h("a", { class: "button", href: `#/f/${f.id}` }, h("kbd", raw, f.code), f.title))),
    jumps, quote, h("div", { class: "t-cols" }, [["03", "10"], ["17", "02", "16"]].map((ids) => ids.map((id) => boxes[id]).filter(Boolean)).filter((l) => l.length).map((l) => h("div", { class: "col" }, l)))];
}

/* ---- all functions ---- */
export function functionsScreen() {
  return [h("h1", {}, "All functions"), h("p", { class: "muted" }, "Type a code in the search bar to open one from anywhere. Add a company to open it for that company, such as TCS TA."),
    GROUPS.map(([g, title]) => { const list = FUNCTIONS.filter((f) => f.group === g); return list.length ? h("section", { class: "stack" }, h("h2", {}, title), h("div", { class: "t-cards" }, list.map((f) => h("a", { class: "panel", href: `#/f/${f.id}` }, h("kbd", raw, f.code), h("b", {}, f.title), h("span", { class: "small muted" }, f.about ?? ""))))) : null; })].flat();
}

/* ---- settings ---- */
const radio = (label, name, options, value, onpick) => h("fieldset", { class: "t-radio" }, h("legend", {}, label), h("div", { class: "t-seg" }, options.map(([v, t]) => h("button", { type: "button", "aria-pressed": String(v === value), onclick: (e) => { for (const b of e.currentTarget.parentNode.children) b.setAttribute("aria-pressed", String(b === e.currentTarget)); onpick(v); } }, t))));
export function settingsScreen() {
  const file = h("input", { type: "file", accept: ".json", class: "sr", "aria-label": "Backup file", onchange: async () => {
    const [f] = file.files; file.value = ""; if (!f) return;
    try { const b = await readFile(f, 200 * 1048576); if (b?.app !== "bloom-terminal") throw new BloomError("INVALID_INPUT", "This is not a backup from this terminal"); await data.restore(b.records); for (const [k, v] of Object.entries(b.settings ?? {})) prefs.set(k, v); toast("Backup restored"); setTimeout(() => location.reload(), 900); } catch (e) { toast(errorText(e)); }
  } });
  let sure = false;
  const wipe = h("button", { type: "button", onclick: async () => { if (!sure) { sure = true; wipe.textContent = "Press again to delete everything"; setTimeout(() => { sure = false; wipe.textContent = "Delete everything I added"; }, 6000); return; } for (const f of FUNCTIONS) if (f.kind === "data") await data.removeMine(f.id); for (const k of Object.keys(prefs.all())) if (!["theme", "lang", "mode"].includes(k)) prefs.remove(k); location.reload(); } }, "Delete everything I added");
  return [h("h1", {}, "Settings"), h("div", { class: "t-cols" }, h("div", { class: "col" },
    panel("Display", [radio("Language", "lang", [["en", h("span", raw, "English")], ["hi", h("span", raw, "हिन्दी")]], getLang(), setLang), radio("Colours", "theme", [["dark", "Dark"], ["light", "Light"]], theme(), (v) => { setTheme(v); dispatchEvent(new Event("bloom:theme")); })], { flush: false, cls: "gap" }),
    panel("Data", [radio("Companies to show", "mode", [["live", "Real Indian companies"], ["sample", "Sample companies"]], mode, (v) => { if (v === mode) return; prefs.set("mode", v); location.hash = "#/"; location.reload(); }), h("p", { class: "muted small" }, "Sample companies are invented, with prices in every tool, so you can learn how each one works. They are kept apart from your real data.")], { flush: false, cls: "gap" })),
  h("div", { class: "col" }, panel("Your data", [h("p", {}, "Everything you add stays in this browser on this device. Save a backup before you clear the browser or move to another device."), h("div", { class: "row" }, h("button", { type: "button", onclick: async () => download(`bloom-terminal-backup-${istDate(Date.now())}.json`, JSON.stringify({ app: "bloom-terminal", version: VERSION, savedAt: new Date().toISOString(), settings: prefs.all(), records: await data.backup() })) }, "Save a backup"), h("button", { type: "button", onclick: () => file.click() }, "Restore a backup"), file), h("div", {}, wipe), h("p", { class: "muted small" }, "Exchange price files are not in the backup. Open them again on the other device.")], { flush: false, cls: "gap" }),
    panel("About", [h("p", {}, h("b", raw, NAME)), h("p", { class: "muted" }, "A free terminal for Indian markets. It places no orders and is not connected to any broker. It is an independent project, not affiliated with any exchange or data company."), h("p", { class: "muted small" }, "For study and record keeping. This is not investment or tax advice.")], { flush: false, cls: "gap" })))];
}
export { chosen };
