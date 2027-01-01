import { app, el, form, tiles, tone, table, line, columns, message, chips, priceKind, shortName, C } from "./kit.js";
import { run, DEFAULTS } from "./index.js";

const sample = await (await fetch(new URL("./sample.json", import.meta.url))).json();
const price = (v) => C.inr(v, 2), plain = (v) => C.group(v, 2), move = (v) => C.signed(v, (x) => C.pct(x));
const lean = { Up: "▲ Up", Down: "▼ Down", Undecided: "Undecided" }, leanTone = (v) => (v === "Up" ? "up" : v === "Down" ? "down" : "");

function controls(ctx, extra, draw) {
  const s = ctx.state("settings", { instrument: "", view: "candles", span: 120, overlay: "averages", ...DEFAULTS });
  if (!ctx.data.ids.includes(s.instrument)) s.instrument = ctx.data.ids.includes(ctx.instrument) ? ctx.instrument : ctx.data.ids[0];
  const live = ctx.live(() => draw(s, run({ ...s, quotes: ctx.data.quotes, actions: ctx.data.actions })));
  return el("div", { class: "split" }, el("section", { class: "controls" }, form([
    { key: "instrument", label: "Company or index", type: "select", options: ctx.data.ids.map((i) => [i, shortName(i)]), wide: true }, ...extra(s)], s, () => { s.save(); live.run(); })), live.node);
}
const notes = (r) => r.notes.map((n) => message(n));

const chart = (ctx) => controls(ctx, () => [
  { key: "period", label: "Each bar is a", type: "select", options: [["day", "Day"], ["week", "Week"], ["month", "Month"]] },
  { key: "span", label: "Bars to show", type: "select", options: [[30, "30"], [60, "60"], [120, "120"], [250, "250"], [1000, "1,000"]] },
  { key: "view", more: true, label: "Style", type: "select", options: [["candles", "Candles"], ["line", "Line"]] },
  { key: "overlay", label: "Draw over price", type: "select", options: [["averages", "Averages"], ["bands", "Bollinger bands"], ["supertrend", "Supertrend"], ["vwap", "VWAP over sessions"], ["none", "Nothing"]] },
  { key: "window", more: true, label: "Short average", min: 2, max: 500, integer: true }, { key: "slowWindow", more: true, label: "Long average", min: 2, max: 500, integer: true },
  { key: "bands", more: true, label: "Band width", min: 0.5, max: 5, hint: "Standard deviations" }, { key: "rsi", more: true, label: "RSI sessions", min: 2, max: 100, integer: true },
  { key: "supertrend", more: true, label: "Supertrend sessions", min: 2, max: 100, integer: true }, { key: "supertrendFactor", more: true, label: "Supertrend factor", min: 0.5, max: 10 },
], (s, r) => {
  const all = r.records.slice(-s.span), x = all.map((b) => C.showDate(b.date).replace(/ \d{4}$/, "")), tipX = all.map((b) => C.showDate(b.date)), u = r.summary, get = (k) => all.map((b) => b[k]), last = r.records.at(-1);
  if (!last) return message("There are no prices for this company yet.");
  const overlays = { averages: [{ name: `${s.window}-bar average`, values: get("sma") }, { name: `${s.slowWindow}-bar average`, values: get("smaSlow"), color: "var(--series-2)" }], bands: [{ name: "Upper band", values: get("upper"), color: "var(--series-3)" }, { name: "Average", values: get("sma"), color: "var(--series-1)" }, { name: "Lower band", values: get("lower"), color: "var(--series-3)" }], supertrend: [{ name: "Supertrend, rising", values: all.map((b) => (b.supertrendUp ? b.supertrend : null)), color: "var(--up)" }, { name: "Supertrend, falling", values: all.map((b) => (b.supertrendUp === false ? b.supertrend : null)), color: "var(--down)" }], vwap: [{ name: `${s.window}-bar VWAP`, values: get("vwap"), color: "var(--series-2)" }], none: [] }[s.overlay];
  return [
    tiles([{ label: "Last close", value: price(u.close), note: C.showDate(u.asOf) }, { label: "Change", value: move(u.changePct), tone: tone(u.changePct), note: s.period === "day" ? "From the previous session" : `From the previous ${s.period}` }, { label: u.fullYear ? "52-week range" : "Range so far", value: `${plain(u.low52)} to ${plain(u.high52)}`, note: u.fullYear ? null : "Less than a year of prices" }, { label: "RSI", value: last.rsi === null ? "–" : last.rsi.toFixed(1), note: last.rsi >= 70 ? "Stretched upward" : last.rsi !== null && last.rsi <= 30 ? "Stretched downward" : "Middle ground" }, { label: "Trend strength, ADX", value: last.adx === null ? "–" : last.adx.toFixed(1), note: last.adx === null ? null : last.adx >= 25 ? "A clear trend" : "No clear trend" }, { label: "Yearly volatility", value: C.pct(u.volatilityPct, 1), note: "From the last 20 sessions" }]), notes(r),
    line({ title: shortName(u.instrument), sub: `${C.group(all.length)} bars to ${C.showDate(u.asOf)}`, x, tipX, format: price, candles: s.view === "candles" ? all : null, series: [...(s.view === "line" ? [{ name: "Close", values: get("close"), color: "var(--series-4)" }] : []), ...overlays], height: 360 }),
    all.some((b) => b.volume !== null) && columns({ title: "Volume", sub: "Shares traded in each bar", x, tipX, height: 150, format: (v) => C.group(v), series: [{ name: "Volume", values: get("volume") }] }),
    line({ title: `RSI over ${s.rsi} bars`, x, tipX, height: 170, format: (v) => v.toFixed(1), series: [{ name: "RSI", values: get("rsi") }], marks: [{ value: 70, name: "70" }, { value: 30, name: "30" }] }),
    line({ title: "MACD", sub: `${s.fast}, ${s.slow}, ${s.signal}`, x, tipX, height: 190, format: plain, zero: true, series: [{ name: "MACD", values: get("macd") }, { name: "Signal", values: get("macdSignal") }] }),
    el("h2", {}, "Every value"), table([{ key: "date", label: "Date", format: C.showDate }, { key: "close", label: "Close", format: plain }, { key: "sma", label: "Average", format: plain }, { key: "ema", label: "EMA", format: plain }, { key: "rsi", more: true, label: "RSI", format: (v) => C.group(v, 1) }, { key: "macd", label: "MACD", format: plain }, { key: "atr", label: "ATR", format: plain }, { key: "adx", label: "ADX", format: (v) => C.group(v, 1) }, { key: "supertrend", more: true, label: "Supertrend", format: plain }, { key: "stochK", label: "Stochastic", format: (v) => C.group(v, 1) }], [...r.records].reverse(), { size: 20, csv: "bloom-technical.csv", caption: "Indicator values" })];
});

const levelsTab = (ctx) => controls(ctx, () => [], (s, r) => {
  if (!r.pivots) return [notes(r), message("Levels need daily high and low prices.")];
  const p = r.pivots, names = ["R4", "R3", "R2", "R1", "P", "S1", "S2", "S3", "S4"], rows = names.map((n) => ({ level: n === "P" ? "Pivot" : n.replace("R", "Resistance ").replace("S", "Support "), classic: p.classic[n] ?? null, fibonacci: p.fibonacci[n] ?? null, camarilla: p.camarilla[n] ?? null }));
  return [notes(r), tiles([{ label: "Central range, top", value: price(p.cpr.top) }, { label: "Pivot", value: price(p.cpr.pivot) }, { label: "Central range, bottom", value: price(p.cpr.bottom) }, { label: "Width of the range", value: C.pct(p.cpr.widthPct), note: "Share of the pivot price" }]),
    el("h2", {}, `Levels for the session after ${C.showDate(r.summary.asOf)}`), el("p", { class: "muted" }, "Worked out from that day's high, low and close."),
    table([{ key: "level", label: "Level" }, { key: "classic", label: "Classic", format: plain }, { key: "fibonacci", label: "Fibonacci", format: plain }, { key: "camarilla", label: "Camarilla", format: plain }], rows, { fixed: true, plain: true, caption: "Pivot levels" }),
    el("h2", {}, "Prices where it turned before"), el("p", { class: "muted" }, "Highs and lows of 11-session stretches, grouped when they are within 1.5%."),
    table([{ key: "level", label: "Price", format: price, left: true }, { key: "side", label: "Side" }, { key: "distancePct", label: "From last close", format: move }, { key: "touches", label: "Turns" }, { key: "lastTouch", label: "Last turn", format: C.showDate }], r.levels, { caption: "Support and resistance", empty: "No price has turned at the same level twice in this history." })];
});

const eventsTab = (ctx) => controls(ctx, () => [{ key: "period", label: "Each bar is a", type: "select", options: [["day", "Day"], ["week", "Week"], ["month", "Month"]] }], (s, r) => [
  el("h2", {}, "Crossings and turns"), table([{ key: "date", label: "Date", format: C.showDate }, { key: "name", label: "What happened" }, { key: "detail", label: "Detail" }, { key: "lean", label: "Direction", format: (v) => lean[v], tone: leanTone }], r.events, { size: 15, csv: "bloom-events.csv", caption: "Crossings", empty: "Nothing crossed in this history." }),
  el("h2", {}, "Candle patterns"), el("p", { class: "muted" }, "Shapes described in the usual textbooks. They describe a day's trading and do not predict the next one reliably."), table([{ key: "date", label: "Date", format: C.showDate }, { key: "name", label: "Pattern" }, { key: "close", label: "Close", format: price }, { key: "lean", label: "Usual reading", format: (v) => lean[v], tone: leanTone }], r.patterns, { size: 15, caption: "Candle patterns", empty: "No patterns found. They need open, high and low prices." })]);

const compare = (ctx) => {
  const list = ctx.data.ids.map((instrument) => { const r = run({ quotes: ctx.data.quotes.filter((q) => q.instrument === instrument), instrument, actions: ctx.data.actions }), l = r.records.at(-1) ?? {}; return { name: shortName(instrument), ...r.summary, rsi: l.rsi, adx: l.adx, above: l.smaSlow === null ? null : l.close > l.smaSlow ? "Above" : "Below", trend: l.supertrendUp === null ? null : l.supertrendUp ? "Rising" : "Falling" }; });
  return el("section", {}, el("h2", {}, "All companies in the file"), table([{ key: "name", label: "Company" }, { key: "close", label: "Close", format: plain }, { key: "changePct", label: "1 day", format: move, tone: true }, { key: "return20", label: "20 days", format: move, tone: true }, { key: "return60", label: "60 days", format: move, tone: true }, { key: "rsi", more: true, label: "RSI", format: (v) => C.group(v, 1) }, { key: "adx", label: "ADX", format: (v) => C.group(v, 1) }, { key: "volatilityPct", label: "Volatility", format: (v) => C.pct(v, 1) }, { key: "above", label: "50-day average" }, { key: "trend", label: "Supertrend" }], list, { csv: "bloom-compare.csv", caption: "Comparison of all companies" }));
};

const actionsTab = (ctx) => {
  const s = { instrument: ctx.data.ids[0], type: "bonus", from: 1, to: 1, exDate: null }, list = ctx.data.actions;
  const words = (a) => (a.type === "split" ? `Split, face value ₹${a.from} to ₹${a.to}` : `Bonus ${a.from}:${a.to}`), put = (next) => ctx.setData("actions", next.length ? next : null);
  return el("section", {}, el("h2", {}, "Splits and bonus"), el("p", {}, "Exchange files show the price that traded. After a split or bonus, earlier prices must be scaled or the chart shows a fall that never happened."),
    form([{ key: "instrument", label: "Company", type: "select", options: ctx.data.ids.map((i) => [i, shortName(i)]) }, { key: "type", label: "Type", type: "select", options: [["bonus", "Bonus"], ["split", "Split"]] }, { key: "from", label: "First number", above: 0, hint: "Bonus 1:2 is 1. Split ₹10 to ₹2 is 10" }, { key: "to", label: "Second number", above: 0, hint: "Bonus 1:2 is 2. Split ₹10 to ₹2 is 2" }, { key: "exDate", label: "Ex-date", type: "date" }], s, () => {}),
    el("p", {}), el("button", { type: "button", class: "primary", onclick: (e) => { if (!s.exDate || !(s.from > 0) || !(s.to > 0)) { e.target.after(el("span", { class: "down", role: "alert" }, " Fill in both numbers and the ex-date.")); return; } put([...list, { ...s }]); } }, "Add"), el("h3", {}, "Entered"),
    table([{ key: "name", label: "Company" }, { key: "what", label: "Action" }, { key: "exDate", label: "Ex-date", format: C.showDate }, { key: "i", label: "Remove", left: true, format: (i) => el("button", { type: "button", onclick: () => put(list.filter((_, j) => j !== i)) }, "Remove") }], list.map((a, i) => ({ name: shortName(a.instrument), what: words(a), exDate: a.exDate, i })), { fixed: true, plain: true, empty: "None entered." }));
};

app({
  id: "04", name: "Technical analysis", about: "Charts, indicators and levels for Indian shares and indices.",
  foot: ["ATR, RSI and ADX use Wilder's smoothing. Exponential averages start from the simple average of their first full window. Volatility is the spread of daily log returns scaled by 252 sessions."],
  data: { kinds: [priceKind], build: (own) => { const quotes = own.quotes || sample.quotes, ids = [...new Set(quotes.map((q) => q.instrument))]; C.need(ids.length, "The file has no prices"); run({ quotes, instrument: ids[0] }); return { quotes, ids, actions: own.actions || [] }; } },
  tabs: [{ id: "chart", label: "Chart", render: chart }, { id: "levels", label: "Levels", render: levelsTab }, { id: "events", label: "What happened", render: eventsTab }, { id: "compare", label: "Compare", render: compare }, { id: "actions", label: "Splits and bonus", render: actionsTab }],
});
