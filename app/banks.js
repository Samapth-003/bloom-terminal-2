/** Banks on one screen: the day's moves, the year's range, and what foreign funds did. */
import { formatINRCompact, formatIST, formatNumber, formatPercent, istDate } from "../shared/bloom-core.js";
import { change, clear, h, table } from "../shared/ui.js";
import * as data from "./data.js";
import { averageMoves, groupBy, trail, withFlows } from "./market-math.js";
import { mode, prefs } from "./prefs.js";
import { address, box, companyLink, dayText, fileButton, groupName, heat, latestQuotes, money, nameOf, star, symbolOf } from "./screens.js";

const raw = { translate: "no" };
const move = (p, decimals = 2) => (p === null || p === undefined ? "–" : change(p, formatPercent(Math.abs(p), { plus: false, decimals })));
const range = (t) => (t?.place == null ? "–" : h("div", { class: "t-range", title: `${formatNumber(t.low, 2)} – ${formatNumber(t.high, 2)}`, ...raw }, h("i", { style: { left: `${Math.min(100, Math.max(0, t.place * 100))}%` } })));

export function banksScreen({ leave }) {
  const groups = ["NIFTY BANK", "BANKS"].filter((id) => data.companies.groups.some((g) => g.id === id)), ids = groups.length ? groups : data.companies.groups.map((g) => g.id);
  let pick = ids.includes(prefs.get(`${mode}.banks`)) ? prefs.get(`${mode}.banks`) : ids[0], ready = null;
  const load = () => (ready ??= (async () => {
    const members = data.companies.groups.find((g) => g.id === pick)?.members ?? [], [rows, quotes, odd] = await Promise.all([data.prices({ instruments: members }), latestQuotes(), data.suspects()]);
    const by = groupBy(rows), trails = new Map(members.map((k) => [k, trail(by.get(k) ?? [])]).filter(([, t]) => t)), newest = [...trails.values()].map((t) => t.date).sort().at(-1) ?? null;
    // Until the person says what happened, a jump like a split must not count as a fall.
    for (const s of odd) { const t = trails.get(s.instrument); if (t) { if (!s.known) t.moves.delete(s.date); t.week = t.month = t.place = null; } }
    return { members, trails, quotes, newest, odd: new Set(odd.map((s) => s.instrument)) };
  })());
  const seg = h("div", { class: "t-seg", role: "group", "aria-label": "Index" });
  const draw = () => clear(seg, ids.map((g) => h("button", { type: "button", "aria-pressed": String(g === pick), onclick: () => { pick = g; prefs.set(`${mode}.banks`, g); again(); } }, groupName(g))));
  const nothing = () => h("div", { class: "empty" }, "There are no prices yet.", mode === "live" ? fileButton("Open price files", true) : null);

  const today = box("Today's moves", async () => {
    const { members, trails, quotes, newest } = await load(); if (!trails.size) return nothing();
    const now = members.filter((k) => trails.get(k)?.date === newest && quotes.get(k)?.percent != null).map((k) => quotes.get(k).percent), fact = (t, v) => h("div", {}, h("dt", {}, t), h("dd", {}, v));
    return h("div", { class: "body stack" }, h("p", { class: "small muted" }, data.liveAt() && istDate(data.liveAt()) === newest ? `Live from your broker, ${formatIST(data.liveAt(), "time")}` : `Closing prices of ${dayText(newest)}`),
      h("dl", { class: "t-eco" }, fact("Banks that rose", formatNumber(now.filter((x) => x > 0).length)), fact("Banks that fell", formatNumber(now.filter((x) => x < 0).length)), fact("Average move", now.length ? move(now.reduce((a, b) => a + b, 0) / now.length) : "–")), heat(members, quotes),
      h("p", { class: "small muted" }, "The average counts every bank equally, so it differs from the index."));
  });
  const edges = box("Highs and lows", async () => {
    const { trails, odd } = await load(); if (!trails.size) return nothing();
    const all = [...trails].filter(([k]) => !odd.has(k)), left = trails.size - all.length, most = Math.max(0, ...all.map(([, t]) => t.days)), part = (title, list, none) => h("div", {}, h("h3", { class: "t-sub" }, title), list.length ? h("ul", { class: "t-lines" }, list.map(([k, t]) => h("li", {}, h("a", { href: companyLink(k), title: nameOf(k), ...raw }, symbolOf(k)), h("span", { class: "right" }, money(k, t.price)), h("span", {}, move(t.fromHigh, 1))))) : h("p", { class: "body small muted" }, none));
    if (most < 21) return h("p", { class: "empty" }, `Shown once 21 trading days are loaded. You have ${most}.`);
    return [h("div", { class: "t-two" }, part("New high", all.filter(([, t]) => t.newHigh), "No bank made a new high."), part("New low", all.filter(([, t]) => t.newLow), "No bank made a new low.")),
      h("h3", { class: "t-sub" }, "Furthest below the high"), h("ul", { class: "t-lines" }, all.filter(([, t]) => !t.newHigh && !t.newLow).sort((a, b) => a[1].fromHigh - b[1].fromHigh).slice(0, 5).map(([k, t]) => h("li", {}, h("a", { href: companyLink(k), title: nameOf(k), ...raw }, symbolOf(k)), h("span", { class: "right" }, money(k, t.price)), move(t.fromHigh, 1)))),
      h("p", { class: "small muted t-foot" }, most >= 250 ? "Measured over 52 weeks." : `Measured over the ${most} trading days you have loaded. 250 make a full 52 weeks.`, left ? [" ", "Banks with a possible split or bonus are left out until you answer on their page."] : null)];
  });
  const funds = box("Foreign funds and banks", async () => {
    const { trails } = await load(), flows = data.market?.flows() ?? [], days = [...new Set(flows.map((f) => f.date))];
    if (!days.length) return h("div", { class: "empty" }, "See whether banks fell on the days foreign investors (FII) sold. Download the FII and DII file from NSE each evening and open it here.", address("www.nseindia.com/reports/fii-dii"), fileButton("Open the file here"));
    const moves = averageMoves([...trails.values()]), net = (d, who) => flows.find((f) => f.date === d && f.who === who)?.net ?? null, rupees = (v) => (v === null ? "–" : change(v, formatINRCompact(Math.abs(v), { short: true, decimals: 0 }))), { bought, sold } = withFlows(moves, flows);
    return [bought.days >= 5 && sold.days >= 5 ? h("p", { class: "body" }, `Foreign funds sold on ${sold.days} days, and banks moved ${formatPercent(sold.move)} on average. They bought on ${bought.days} days, and banks moved ${formatPercent(bought.move)}.`, " ", h("span", { class: "muted" }, "Moving together does not prove that one caused the other.")) : h("p", { class: "body small muted" }, "A comparison appears after five days of buying and five of selling."),
      table({ caption: "Net buying by day", rows: days.slice(0, 10), columns: [{ label: "Day", cell: (d) => h("span", { class: "t-nowrap" }, dayText(d).replace(/ \d{4}$/, "")) }, { label: "Foreign (FII)", right: true, cell: (d) => rupees(net(d, "FII")) }, { label: "Domestic (DII)", right: true, cell: (d) => rupees(net(d, "DII")) }, { label: "Banks", right: true, cell: (d) => move(moves.get(d)) }] }),
      h("div", { class: "body" }, fileButton("Add another day"))];
  });
  const every = box("Every bank", async () => {
    const { members, trails, quotes, odd } = await load(), t = (k) => trails.get(k);
    return [table({ caption: "Every bank", step: 50, rows: members, columns: [
      { label: "Bank", sort: (k) => symbolOf(k), cell: (k) => h("div", { class: "t-name" }, star(k), h("a", { href: companyLink(k) }, h("b", raw, symbolOf(k)), h("span", { class: "small muted", ...raw }, nameOf(k)), odd.has(k) ? h("span", { class: "small warn" }, "Possible split or bonus") : null)) },
      { label: "Price", right: true, sort: (k) => t(k)?.price, cell: (k) => money(k, t(k)?.price) },
      { label: "Day", right: true, sort: (k) => quotes.get(k)?.percent, cell: (k) => move(quotes.get(k)?.percent) },
      { label: "5 days", right: true, sort: (k) => t(k)?.week, cell: (k) => move(t(k)?.week, 1) },
      { label: "20 days", right: true, sort: (k) => t(k)?.month, cell: (k) => move(t(k)?.month, 1) },
      { label: "Volume", right: true, sort: (k) => t(k)?.busy, cell: (k) => (t(k)?.busy == null ? "–" : h("span", raw, `${formatNumber(t(k).busy, 1)}×`)) },
      { label: "Low to high", sort: (k) => t(k)?.place, cell: (k) => range(t(k)) }] }), h("p", { class: "small muted t-foot" }, "Volume compares the day with the 20 days before it, so 2× is twice as busy. Low to high shows where the price stands within the range of the year.")];
  });
  const boxes = [today, edges, funds, every], again = () => { ready = null; draw(); for (const b of boxes) b.reload(); };
  draw(); leave(data.onChange((id) => { if (id === "01" || id === "00") again(); if (id === "live") { ready = null; today.reload(); every.reload(); } }));
  return [h("h1", {}, groupName(ids[0])), seg, h("div", { class: "t-cols" }, h("div", { class: "col" }, today, mode === "live" ? edges : null), h("div", { class: "col" }, mode === "live" ? funds : edges)), every];
}
