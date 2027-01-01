import { app, el, form, tiles, tone, table, line, message, priceKind, readRows, shortName, C } from "./kit.js";
import { run, PLAN, COST, FULL, isSample } from "./index.js";
import { isPrivatePlace } from "./place.js";

const load = async (f) => (await fetch(new URL(f, import.meta.url))).json();
const [sample, model, proof] = await Promise.all([load("./sample.json"), load("./model.json"), load("./evidence.json")]);
const mine = isPrivatePlace(globalThis.location?.hostname);
const price = (v) => C.inr(v, 2), rupees = (v) => C.inr(v, 0), move = (v) => C.signed(v, (x) => C.pct(x)), pct1 = (v) => C.pct(v, 1), days = (n) => C.group(n);
const TIER = { strong: "▲ Stronger than usual", ordinary: "Nothing special", weak: "▼ Weaker than usual" }, tierTone = (t) => (t === "strong" ? "up" : t === "weak" ? "down" : "");
const STATE = { short: "Too few days", closes: "No high and low prices", still: "No movement", index: "Index", withheld: "Prices hidden", ready: "No score yet" };
const notes = (list) => list.map((n) => message(n));
const call = (ctx, more) => run({ quotes: ctx.data.quotes, events: ctx.data.events, actions: ctx.data.actions, now: ctx.data.now, model, private: mine, ...more });
const hidden = () => el("div", { class: "notice" }, el("b", {}, "Entry, exit and stop prices are hidden for real companies on a public website. "), "SEBI lets only registered research analysts give these to the public. Run this tool on your own computer or home network and they appear.");

const plan = (ctx) => {
  const s = ctx.state("plan", { instrument: "", money: 100000, risk: 1 });
  if (!ctx.data.ids.includes(s.instrument)) s.instrument = ctx.data.ids.includes(ctx.instrument) ? ctx.instrument : ctx.data.ids[0];
  const live = ctx.live(() => draw(call(ctx, { instrument: s.instrument, money: s.money, risk: s.risk, only: true })));
  return el("div", { class: "split" }, el("section", { class: "controls" }, form([
    { key: "instrument", label: "Company", type: "select", options: ctx.data.ids.map((i) => [i, shortName(i)]), wide: true },
    { key: "money", label: "Money you could use", above: 0, max: 1e12, hint: "In rupees. Used only to work out a quantity" },
    { key: "risk", label: "Most you accept losing", min: 0.01, max: 100, hint: "Percent of that money, if the stop is hit" }], s, () => { s.save(); live.run(); })), live.node);
};
function draw(r) {
  const u = r.summary, bars = r.bars.slice(-90), x = bars.map((b) => C.showDate(b.date).replace(/ \d{4}$/, "")), chart = (marks) => bars.length > 1 && line({ title: shortName(u.instrument), sub: `${days(bars.length)} trading days to ${C.showDate(u.date)}`, x, tipX: bars.map((b) => C.showDate(b.date)), format: price, candles: bars, series: [], marks, height: 340 });
  const spread = u.range && [el("h2", {}, "Where the price may be in 20 trading days"), tiles([{ label: "Low end", value: price(u.range.low), note: move((u.range.low / u.close - 1) * 100) }, { label: "High end", value: price(u.range.high), note: move((u.range.high / u.close - 1) * 100) }]),
    el("p", { class: "muted" }, `In testing, the price ended inside a range like this about ${proof.range.coverage} times in 100. One time in four it ended outside.`)];
  if (!u.entry) return [u.state === "withheld" && hidden(), notes(r.notes), tiles([{ label: "Last close", value: price(u.close), note: C.showDate(u.date) }]), chart(u.range ? [{ value: u.range.high, name: "High end" }, { value: u.range.low, name: "Low end" }] : []), spread];
  const t = proof.tiers[u.tier], past = u.past.all;
  return [
    tiles([{ label: "Buy at or below", value: price(u.entry), note: `Last close ${price(u.close)}, ${C.showDate(u.date)}` }, { label: "Exit with a gain at", value: price(u.exit), note: `${move(u.gainPct)} after costs`, tone: "up" }, { label: "Exit with a loss at", value: price(u.stop), note: `${move(-u.lossPct)} after costs`, tone: "down" }, { label: "How this setup scores", value: TIER[u.tier] ?? "No score yet", tone: tierTone(u.tier), note: u.tier ? null : `Needs ${FULL} trading days` }]),
    t && el("div", { class: "notice" }, el("b", {}, u.tier === "strong" ? "Plans that scored like this did better in testing, but not by enough to call it proven. " : "No sign of an advantage here. "), `Out of 100 such plans, ${Math.round(t.win)} reached the exit, ${Math.round(t.stop)} hit the stop and ${Math.round(t.time)} ran out of time. The average result was ${move(t.net)} after costs.`),
    notes(r.notes), chart([{ value: u.exit, name: "Exit" }, { value: u.entry, name: "Buy" }, { value: u.stop, name: "Stop" }]),
    el("h2", {}, "How the plan works"), el("ul", {}, [`If the price does not fall to ${price(u.entry)} within ${PLAN.valid} trading days, the plan is over and nothing is bought.`, "Once bought, leave at the exit or the stop, whichever comes first.", `If neither comes within ${PLAN.hold} trading days, leave at that day's close.`, `The exit must be reached more than ${Math.round(u.needPct)} times in 100 for a plan like this to pay for its losses.`].map((v) => el("li", {}, v))),
    u.size && [el("h2", {}, "Quantity for the loss you accept"), u.size.shares ? tiles([{ label: "Shares", value: days(u.size.shares) }, { label: "Cost to buy", value: rupees(u.size.cost) }, { label: "Loss if the stop is hit", value: rupees(u.size.lossAtStop), tone: "down" }, { label: "Gain if the exit is reached", value: rupees(u.size.gainAtExit), tone: "up" }]) : message("One share would already risk more than that. Raise the amount or skip this one."), el("p", { class: "muted" }, "A share can open below the stop after bad news, so the real loss can be larger.")],
    spread, el("h2", {}, "How past plans on this company turned out"),
    past.bought ? [tiles([{ label: "Plans that bought", value: days(past.bought), note: `Of ${days(past.plans)} days checked` }, { label: "Reached the exit", value: pct1(past.exitPct) }, { label: "Hit the stop", value: pct1(past.stopPct) }, { label: "Average result", value: move(past.averagePct), tone: tone(past.averagePct), note: "After costs" }]),
      el("p", { class: "muted" }, isSample(u.instrument) ? "Made-up prices, so this shows how the page works and says nothing about real shares." : `Only days after ${C.showDate(model.learnedTo)} are counted, because the score never saw them. Plans from nearby days overlap, so this is fewer separate cases than it looks.`),
      table([{ key: "date", label: "Plan made", format: C.showDate }, { key: "tier", label: "Score", format: (v) => TIER[v] }, { key: "end", label: "Ended", format: (v) => ({ unfilled: "Not bought", exit: "At the exit", stop: "At the stop", time: "Time ran out" }[v]) }, { key: "sold", label: "Left on", format: (v) => (v ? C.showDate(v) : "–") }, { key: "net", label: "Result", format: (v) => (v === null ? "–" : move(v * 100)), tone: true, csv: (v) => v }], [...r.past].reverse(), { size: 10, csv: "bloom-past-plans.csv", caption: "Past plans" })]
      : message(isSample(u.instrument) ? "There is not enough history to check yet." : `There is nothing to check yet. It needs ${FULL} trading days, and only days after ${C.showDate(model.learnedTo)} count.`)];
}

const all = (ctx) => {
  const r = call(ctx, {}), list = r.records.map((x) => ({ ...x, name: shortName(x.instrument), reading: x.tier ? TIER[x.tier] : STATE[x.state] })), strong = list.filter((x) => x.tier === "strong").length, scored = list.filter((x) => x.tier).length, real = list.some((x) => x.state === "withheld");
  return el("section", {}, real && hidden(), el("h2", {}, "Index companies and your watchlist"), scored > 0 && el("p", {}, `${days(strong)} of ${days(scored)} score as stronger than usual today. Many days have none, and waiting is then the better choice.`),
    table([{ key: "name", label: "Company" }, { key: "close", label: "Last close", format: price }, { key: "reading", label: "Score", tone: (_, x) => tierTone(x.tier) }, ...(list.some((x) => x.entry) ? [{ key: "entry", label: "Buy at or below", format: price }, { key: "exit", label: "Exit, gain", format: price }, { key: "stop", label: "Exit, loss", format: price }] : []), { key: "low", label: "Low end", format: price }, { key: "high", label: "High end", format: price }, { key: "date", label: "Prices to", format: C.showDate }], list.map((x) => ({ ...x, low: x.range?.low ?? null, high: x.range?.high ?? null })), { csv: mine ? "bloom-plans.csv" : null, caption: "All companies" }),
    el("p", { class: "muted" }, "Low end and high end are the likely range in 20 trading days."));
};

const evidence = () => {
  const n = proof.tiers, row = (k, name) => ({ name, ...n[k] });
  return el("section", {}, el("h2", {}, "Can it predict prices?"), el("p", {}, el("b", {}, "Only a little, and not reliably. "), proof.verdict),
    el("h3", {}, "Results by score"), el("p", { class: "muted" }, proof.setting), table([{ key: "name", label: "Score" }, { key: "n", label: "Plans", format: days }, { key: "win", label: "Reached exit", format: pct1 }, { key: "stop", label: "Hit stop", format: pct1 }, { key: "pos", label: "Made money", format: pct1 }, { key: "net", label: "Average result", format: move, tone: true }], [row("strong", "Stronger than usual"), row("ordinary", "Nothing special"), row("weak", "Weaker than usual"), { name: "All plans together", ...proof.all }], { fixed: true, plain: true, caption: "Results by score" }),
    el("h3", {}, "Checks that decide how far to trust it"), el("ul", {}, proof.checks.map((c) => el("li", {}, c))),
    el("h3", {}, "Models that were compared"), el("p", { class: "muted" }, proof.compared), table([{ key: "name", label: "Model" }, { key: "extra", label: "Gain over an average plan", format: move, tone: true }, { key: "verdict", label: "Reading" }], proof.models, { fixed: true, plain: true, caption: "Models compared" }),
    el("h3", {}, "Large AI models"), el("p", { class: "muted" }, proof.aiCompared), table([{ key: "name", label: "Model" }, { key: "extra", label: "Gain over an average plan", format: move, tone: true }, { key: "verdict", label: "Reading" }], proof.aiModels, { fixed: true, plain: true, caption: "AI models compared" }), proof.ai.map((p) => el("p", {}, p)));
};

const rules = () => el("section", {}, el("h2", {}, "Using it yourself"), el("p", {}, "Working out entry and exit prices for your own trades is your own decision making. Nothing here sends an order anywhere."),
  el("h2", {}, "Showing it to other people"), el("p", {}, "SEBI's rules for research analysts cover buy, sell or hold calls, target prices, stop prices and model portfolios on listed shares, given to clients or to the public. Doing that as a business, for any benefit in money or kind, needs SEBI registration. Benefit is defined widely and includes indirect benefit."),
  el("p", {}, "So this page shows entry, exit and stop prices for real companies only when it runs on your own computer or home network. On a public website it shows them for made-up companies alone. Ask a SEBI compliance professional before changing that."),
  el("p", {}, el("a", { href: "https://www.sebi.gov.in/sebi_data/attachdocs/oct-2026/1792127227860.pdf", target: "_blank", rel: "noopener" }, "SEBI (Research Analysts) Regulations, 2014, as amended to 10 October 2026")),
  el("h2", {}, "What is left out"), el("ul", {}, [`Costs are taken as ${C.pct(COST * 100)} of the trade for buying and selling together. That covers securities transaction tax, stamp duty, exchange charges and a little slippage. Brokerage and income tax are not included.`, "News, results, wars and crude oil prices are not part of the score. A sudden event can pass straight through a stop.", "Prices must be adjusted for splits and bonus issues. Enter them under Splits and bonus."].map((v) => el("li", {}, v))));

const actionsTab = (ctx) => {
  const s = { instrument: ctx.data.ids[0], type: "bonus", from: 1, to: 1, exDate: null }, list = ctx.data.actions, put = (next) => ctx.setData("actions", next.length ? next : null), words = (a) => (a.type === "split" ? `Split, face value ₹${a.from} to ₹${a.to}` : `Bonus ${a.from}:${a.to}`), wrong = el("p", { class: "down", role: "alert", hidden: true }, "Fill in both numbers and the ex-date.");
  return el("section", {}, el("h2", {}, "Splits and bonus"), el("p", {}, "Exchange files show the price that traded. After a split or bonus, earlier prices must be scaled or the plan is built on a fall that never happened."),
    form([{ key: "instrument", label: "Company", type: "select", options: ctx.data.ids.map((i) => [i, shortName(i)]) }, { key: "type", label: "Type", type: "select", options: [["bonus", "Bonus"], ["split", "Split"]] }, { key: "from", label: "First number", above: 0, hint: "Bonus 1:2 is 1. Split ₹10 to ₹2 is 10" }, { key: "to", label: "Second number", above: 0, hint: "Bonus 1:2 is 2. Split ₹10 to ₹2 is 2" }, { key: "exDate", label: "Ex-date", type: "date" }], s, () => { wrong.hidden = true; }),
    el("p", {}), wrong, el("button", { type: "button", class: "primary", onclick: () => { if (!s.exDate || !(s.from > 0) || !(s.to > 0)) { wrong.hidden = false; return; } put([...list, { ...s }]); } }, "Add"), el("h3", {}, "Entered"),
    table([{ key: "name", label: "Company" }, { key: "what", label: "Action" }, { key: "exDate", label: "Ex-date", format: C.showDate }, { key: "i", label: "Remove", left: true, format: (i) => el("button", { type: "button", onclick: () => put(list.filter((_, j) => j !== i)) }, "Remove") }], list.map((a, i) => ({ name: shortName(a.instrument), what: words(a), exDate: a.exDate, i })), { fixed: true, plain: true, empty: "None entered." }));
};

const eventKind = { id: "events", label: "Result dates", help: "Company result dates with Symbol and Date columns. A plan then warns when results fall inside it.", template: () => C.toCSV([{ Symbol: "NSE:INFY", Date: "2027-01-14" }]),
  read: (txt) => { const r = readRows(txt, "events"); return r[0]?.eventAt ? r : C.mapColumns(r, { instrument: { ...C.PRICE_COLUMNS.instrument, required: true }, date: { names: ["Date", "Result Date", "Board Meeting Date"], type: "date", required: true } }).map((x) => ({ instrument: C.toInstrument(x.instrument), kind: "Results", eventAt: x.date + "T00:00:00+05:30" })); } };

app({
  id: "20", name: "Entry and exit prices", about: "A price to buy at, a price to leave at and a stop for Indian shares, with how often such plans worked. It never places a trade.",
  foot: ["No model can predict share prices reliably. Every plan here can lose money."],
  data: { kinds: [priceKind, eventKind], build: (own) => {
    const quotes = own.quotes || sample.quotes, ids = [...new Set(quotes.map((q) => q.instrument))]; C.need(ids.length, "The file has no prices");
    const d = { quotes, ids, events: own.events || (own.quotes ? [] : sample.events), actions: own.actions || [], now: ids.every(isSample) ? sample.now : C.todayIST() };
    run({ ...d, model, instrument: ids[0], only: true }); return d; } },
  tabs: [{ id: "plan", label: "Plan", render: plan }, { id: "all", label: "All companies", render: all }, { id: "evidence", label: "How good is it", render: evidence, free: true }, { id: "rules", label: "Rules and limits", render: rules, free: true }, { id: "actions", label: "Splits and bonus", render: actionsTab }],
});
