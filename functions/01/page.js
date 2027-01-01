import { formatDate, formatIST, formatINR, formatNumber, formatPercent, freshness, istDate } from "../../shared/bloom-core.js";
import { badge, change, clear, h, lineChart, notice, sparkline, storage, table } from "./ui.js";
import { facts, instrumentsOf, panel, searchBox, sourceLine, startPage, symbol } from "./kit.js";
import * as rules from "./index.js";
import { SOURCES } from "./sources.js";
import { market as terminalMarket } from "../../app/data.js";
import { companiesView } from "./companies.js";

// Real companies by default. "?sample" shows how the page looks with invented companies and prices.
const asSample = new URLSearchParams(location.search).has("sample");
const market = terminalMarket ?? { onChange() {}, find: () => null };

const pick = { instrument: null, range: "session", query: "" };
const units = (v) => (!Number.isFinite(v) ? "–" : v >= 1e7 ? `${formatNumber(v / 1e7, 2)} crore` : v >= 1e5 ? `${formatNumber(v / 1e5, 2)} lakh` : formatNumber(v));
// An index is a number of points, not an amount of rupees.
const INDEX = /^(NSE:(NIFTY|BANKNIFTY|FINNIFTY|MIDCPNIFTY|INDIA VIX)|BSE:(SENSEX|BANKEX)|SAMPLE:MARKET$)/;
const money = (key, v) => (INDEX.test(key) ? formatNumber(v, 2) : formatINR(v));
const signed = (v) => formatINR(v, { plus: true });

function detail(ws, instrument, q) {
  const ranges = [["session", "Latest session"], ["22", "1 month"], ["66", "3 months"], ["260", "1 year"], ["all", "All"]];
  const box = h("div", { class: "stack" });
  const draw = () => {
    const ticks = rules.bars(ws.records, { instrument, interval: 5, session: q.session });
    const daily = rules.bars(ws.records, { instrument });
    const session = pick.range === "session" && ticks.length > 1;
    const bars = session ? ticks : pick.range === "all" || pick.range === "session" ? daily : daily.slice(-Number(pick.range));
    clear(box, h("div", { class: "row", role: "group", "aria-label": "Period" }, ranges.map(([v, t]) => h("button", { type: "button", "aria-pressed": String(v === pick.range), onclick: () => { pick.range = v; draw(); } }, t))),
      pick.range === "session" && !session ? h("p", { class: "small muted" }, "Only daily prices are available, so the chart shows days.") : null,
      lineChart({ label: `${symbol(instrument)} price`, x: session ? bars.map((b) => Date.parse(b.start)) : bars.map((b) => b.start), series: [{ name: "Price", values: bars.map((b) => b.close) }], format: (v) => money(instrument, v), formatX: session ? (v) => formatIST(v, "short") : formatDate, formatTick: session ? (v) => formatIST(v, "time") : (v) => formatDate(v).slice(0, -5) }),
      h("details", {}, h("summary", {}, session ? "Open, high, low and volume, every 5 minutes" : "Open, high, low and volume by day"),
        table({ caption: "Price bars", rows: [...bars].reverse(), step: 30, columns: [{ label: session ? "Time" : "Day", cell: (b) => (session ? b.label : formatDate(b.label)) }, ...["open", "high", "low", "close"].map((k) => ({ label: k[0].toUpperCase() + k.slice(1), right: true, cell: (b) => money(instrument, b[k]) })), { label: "Volume", right: true, cell: (b) => units(b.volume) }] })));
  };
  draw();
  // An open page must not keep calling an old price live.
  const state = h("span"), renew = () => clear(state, badge(freshness(q.at, { quality: q.quality, segment: "equity", maxAge: 1200 }), q.at));
  renew();
  const timer = setInterval(() => (state.isConnected ? renew() : clearInterval(timer)), 20000);
  const last = ws.records.find((r) => r.instrument === instrument);
  return panel(market.find(instrument)?.symbol ?? symbol(instrument), h("div", { class: "stack" },
    h("div", { class: "row" }, h("strong", { class: "price num" }, money(instrument, q.last)), q.change === null ? null : change(q.change, `${INDEX.test(instrument) ? formatNumber(q.change, 2) : signed(q.change)} (${formatPercent(q.changePercent)})`)),
    box, facts([["Open", money(instrument, q.open)], ["High", money(instrument, q.high)], ["Low", money(instrument, q.low)], ["Previous close", money(instrument, q.previousClose)], ["Volume", units(q.volume)], q.vwap !== null && ["Average price (VWAP)", money(instrument, q.vwap)],
      last.upperCircuit && ["Upper circuit", money(instrument, last.upperCircuit)], last.lowerCircuit && ["Lower circuit", money(instrument, last.lowerCircuit)], ["Session", formatDate(q.session)]]),
    sourceLine(last)), { side: state });
}

const page = await startPage({
  rules, sources: SOURCES, segment: "equity",
  places: asSample ? {} : { official: "src/start.json", text: { official: "Prices you type or import here are kept in this browser, on this device only. For whole days of prices, use “Choose price files” above." } },
  draw(ws, context) {
    if (!ws.records.some((r) => r.instrument.startsWith("SAMPLE:"))) return companiesView(market, ws.records, context, (records, key, quote) => detail({ records }, key, quote));
    const quotes = rules.summarize(ws.records), all = instrumentsOf(ws.records);
    if (!all.length) return notice("There are no prices yet. Import a bhavcopy or add a price below.");
    const starred = new Set(storage.get("01.watch", []));
    if (context.instrument && quotes[context.instrument]) pick.instrument = context.instrument;
    if (!quotes[pick.instrument]) pick.instrument = all.find((k) => starred.has(k)) ?? all[0];
    const list = h("div", { class: "quotes" }), main = h("div");
    const history = new Map();
    for (const r of ws.records) { const a = history.get(r.instrument) ?? history.set(r.instrument, []).get(r.instrument); if (a.length < 400) a.push(r); }
    const trend = (k) => { const byDay = new Map(); for (const r of history.get(k)) { const d = istDate(r.at); if (!byDay.has(d)) byDay.set(d, r.price); } return [...byDay.values()].slice(0, 30).reverse(); };
    const show = () => {
      const q = pick.query.trim().toUpperCase();
      const found = all.filter((k) => !q || symbol(k).includes(q)).sort((a, b) => starred.has(b) - starred.has(a) || (a < b ? -1 : 1));
      clear(list, found.slice(0, 60).map((k) => { const x = quotes[k]; return h("div", { class: "quote" },
        h("button", { type: "button", class: "plain star", "aria-pressed": String(starred.has(k)), "aria-label": `Keep ${symbol(k)} at the top`, onclick: () => { starred.has(k) ? starred.delete(k) : starred.add(k); storage.set("01.watch", [...starred]); show(); } }, starred.has(k) ? "★" : "☆"),
        h("button", { type: "button", class: "plain open", "aria-pressed": String(k === pick.instrument), onclick: () => { pick.instrument = k; show(); open(); if (innerWidth < 900) main.scrollIntoView({ block: "start" }); } },
          h("span", { class: "name" }, symbol(k)), sparkline(trend(k), { width: 64, height: 26 }), h("span", { class: "right" }, money(k, x.last), h("br"), h("span", { class: "small" }, x.changePercent === null ? "–" : change(x.changePercent, formatPercent(x.changePercent)))))); }),
        found.length > 60 ? h("p", { class: "small muted pad" }, `${formatNumber(found.length - 60)} more. Search to find them.`) : null,
        found.length ? null : h("p", { class: "empty" }, "No company matches."));
    };
    const open = () => clear(main, detail(ws, pick.instrument, quotes[pick.instrument]));
    show(); open();
    const moves = Object.entries(quotes).filter(([, x]) => x.changePercent !== null), up = moves.filter(([, x]) => x.changePercent > 0).length, down = moves.filter(([, x]) => x.changePercent < 0).length;
    const newest = Object.values(quotes).reduce((m, x) => (m > x.session ? m : x.session), "");
    return [h("p", {}, `${formatNumber(up)} rose, ${formatNumber(down)} fell and ${formatNumber(moves.length - up - down)} did not change in their latest session, ${formatDate(newest)}.`),
      h("div", { class: "cols watch" }, panel("Companies", [h("div", { class: "pad" }, searchBox("Find a symbol", pick.query, (v) => { pick.query = v; show(); })), list], { flush: true }), main)];
  },
  form: { title: "Add a price by hand", fields: { instrument: { label: "Company", example: "RELIANCE" }, price: { label: "Price (₹)" }, previousClose: { label: "Previous close (₹)" }, volume: { label: "Shares traded since the last entry" }, at: { label: "Time in India", required: false } } },
  about: h("div", { class: "stack" },
    h("p", {}, "NSE and BSE publish a free end-of-day file called the bhavcopy. Download it from their website in your browser and add it with “Choose price files”. Every listed share appears at once."),
    h("p", {}, "Live prices need a licence if other people will see them. NSE's website rules also forbid automated copying, so this function never fetches from an exchange website.")),
});
market.repaint = () => page?.dispatchEvent(new Event("change"));
market.onChange(market.repaint);
