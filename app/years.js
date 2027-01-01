/** Every collected figure by calendar year, with what stands out. */
import { formatDate, formatNumber, formatPercent, istDate } from "../shared/bloom-core.js";
import { change, clear, h, lineChart, table } from "../shared/ui.js";
import { collected, collectedStatus } from "./auto-data.js";
import { byYear, inRupees, study, together, yields } from "./auto-math.js";
import * as data from "./data.js";
import { mode, prefs } from "./prefs.js";
import { box, chosen, dayText, nameOf } from "./screens.js";

const raw = { translate: "no" };
const pc = (v) => formatPercent(v, { plus: false }), rs = (v) => `₹${formatNumber(v, v < 1000 ? 2 : 0)}`, usd = (v) => `$${formatNumber(v, 2)}`;
/** Joins an older list with a newer one on another base: the newer wins where both have a month. */
const join = (old = [], now = []) => [...new Map([...old, ...now].map((p) => [p[0], p])).values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
async function load() {
  const [eco, bonds, cur, com, world, records] = await Promise.all([collected("economy.json", {}), collected("bonds.json", {}), collected("currencies.json", { rows: [] }), collected("commodities.json", {}), fetch(new URL("../functions/24/data/market.json", import.meta.url)).then((r) => r.json()).catch(() => ({})), data.records("09")]);
  const of = (k) => eco.series?.find((s) => s.key === k)?.points ?? [], y = yields(bonds), g = inRupees(com, cur), rows = cur.rows ?? [];
  const latest = (name) => { const by = new Map(); for (const r of records) if (r.indicator === name && !by.has(r.period)) by.set(r.period, r.value); return [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1)); };
  const index = new Map(latest("Industrial production")), industry = [...index].filter(([m]) => index.has(`${+m.slice(0, 4) - 1}${m.slice(4)}`)).map(([m, v]) => [m, 100 * (v / index.get(`${+m.slice(0, 4) - 1}${m.slice(4)}`) - 1)]);
  const list = [
    ["cpi", "Retail inflation", "Prices and growth", join(of("cpi12"), latest("Retail inflation")), true, pc], ["wpi", "Wholesale inflation", "Prices and growth", join(of("wpi12"), latest("Wholesale inflation")), true, pc], ["iip", "Industrial growth", "Prices and growth", join(of("iip12"), industry), true, pc],
    ["ten", "10-year government bond yield", "Interest rates", y.ten, true, pc], ["year", "364-day treasury bill yield", "Interest rates", y.year, true, pc], ["bill", "91-day treasury bill yield", "Interest rates", y.bill, true, pc],
    ["credit", "Bank credit growth", "Banks and reserves", of("credit"), true, pc], ["deposits", "Bank deposit growth", "Banks and reserves", of("deposits"), true, pc], ["reserves", "Foreign exchange reserves", "Banks and reserves", of("reserves"), false, (v) => `$${formatNumber(v, 1)} bn`],
    ["usd", "US dollar in rupees", "Rupee", rows.map((r) => [r[0], r[1]]), false, rs], ["eur", "Euro in rupees", "Rupee", rows.map((r) => [r[0], r[2]]), false, rs], ["gbp", "Pound in rupees", "Rupee", rows.map((r) => [r[0], r[3]]), false, rs], ["jpy", "100 yen in rupees", "Rupee", rows.map((r) => [r[0], r[4]]), false, rs],
    ["brent", "Brent crude, a barrel", "Gold, oil and gas", com.brent ?? [], false, usd], ["gold", "Gold, 10 grams, before duty", "Gold, oil and gas", g.gold, false, rs], ["silver", "Silver, a kilogram, before duty", "Gold, oil and gas", g.silver, false, rs], ["gas", "Natural gas, a million BTU", "Gold, oil and gas", com.gas ?? [], false, usd],
    ["shares", "Indian share prices, OECD index", "Shares", world.shares ?? [], false, (v) => formatNumber(v, 1)],
  ].map(([id, title, group, points, rate, show]) => ({ id, title, group, points, rate, show }));
  const key = chosen(), own = key ? (await data.prices({ instruments: [key], long: true })).map((r) => [r.at.slice(0, 10), r.price]).reverse() : [];
  if (own.length > 250) list.push({ id: "own", title: nameOf(key), name: true, group: "Shares", points: own, rate: false, show: rs });
  return list.filter((s) => s.points.length > 12);
}
const moved = (v, rate) => (v === null ? "–" : change(v, rate ? `${formatNumber(Math.abs(v), 2)} pp` : pc(Math.abs(v)))), when = (d) => (d.length === 7 ? formatDate(`${d}-01`).slice(2).trim() : dayText(d));
function sentences(s, a) {
  const v = s.show, { last, years } = a, before = years.find((y) => +y.year === +last.year - 1), out = [];
  if (before) out.push(last.average > before.average ? `In ${last.year} the average was ${v(last.average)}, up from ${v(before.average)} in ${before.year}.` : last.average < before.average ? `In ${last.year} the average was ${v(last.average)}, down from ${v(before.average)} in ${before.year}.` : `In ${last.year} the average was ${v(last.average)}, the same as in ${before.year}.`);
  out.push(`Highest year: ${a.top.year}, with an average of ${v(a.top.average)}.`, `Lowest year: ${a.bottom.year}, with an average of ${v(a.bottom.average)}.`);
  if (Math.abs(a.run) > 1) out.push(a.run > 0 ? `The yearly average has risen ${a.run} years in a row.` : `The yearly average has fallen ${-a.run} years in a row.`);
  if (a.pace !== null) out.push(a.pace >= 0 ? `From ${a.first.year} to ${last.year} it rose ${pc(a.pace)} a year on average.` : `From ${a.first.year} to ${last.year} it fell ${pc(-a.pace)} a year on average.`);
  out.push(`The newest figure, ${v(a.now.value)} on ${when(a.now.day)}, is higher than ${Math.round(100 * a.below)}% of all the figures here.`);
  return out;
}
export function yearsScreen({ leave }) {
  const head = [h("h1", {}, "Year by year")];
  if (mode === "sample") return [...head, h("p", { class: "muted" }, "These are real figures, so they show only with real companies."), h("p", {}, h("a", { href: "#/settings" }, "Settings"))];
  let pick = prefs.get("live.years", "cpi"), ready = null; const all = () => (ready ??= load().catch((e) => { ready = null; throw e; })), today = istDate(new Date().toISOString());
  const selected = async () => { const list = await all(); return list.find((s) => s.id === pick) ?? list[0]; };
  const choice = h("select", { onchange: () => { pick = choice.value; prefs.set("live.years", pick); one(); } });
  const name = (s) => (s.name ? h("span", raw, s.title) : s.title);
  const options = async () => { const list = await all(), now = (await selected())?.id; clear(choice, [...new Set(list.map((s) => s.group))].map((g) => h("optgroup", { label: g }, list.filter((s) => s.group === g).map((s) => h("option", { value: s.id, selected: s.id === now, ...(s.name ? raw : {}) }, s.title))))); };
  const text = box("What stands out", async () => { const s = await selected(), a = s && study(s, today); return a ? h("div", { class: "body stack" }, h("p", {}, h("b", {}, name(s))), h("ul", {}, sentences(s, a).map((t) => h("li", {}, t)))) : h("p", { class: "empty" }, "There are not enough years yet."); });
  const chart = box("History", async () => { const s = await selected(); if (!s) return null; const step = Math.max(1, Math.ceil(s.points.length / 900)), p = s.points.filter((_, i) => i % step === 0 || i === s.points.length - 1); return h("div", { class: "body" }, lineChart({ x: p.map((x) => x[0]), series: [{ name: s.title, values: p.map((x) => x[1]) }], label: s.title, height: 260, format: s.show, formatX: when, formatTick: (d) => d.slice(0, 4) })); });
  const each = box("Every year", async () => { const s = await selected(); if (!s) return null; const rows = byYear(s.points, s).reverse(); return table({ caption: "Every year", rows, step: 30, columns: [{ label: "Year", sort: (r) => r.year, cell: (r) => h("span", {}, r.year, r.months < 12 && s.points.length > rows.length * 8 ? h("span", { class: "small muted" }, " ", `${r.months} months`) : null) }, { label: "Average", right: true, sort: (r) => r.average, cell: (r) => s.show(r.average) }, { label: "On the year before", right: true, sort: (r) => r.change, cell: (r) => moved(r.change, s.rate) }, { label: "Low", right: true, sort: (r) => r.low, cell: (r) => s.show(r.low) }, { label: "High", right: true, sort: (r) => r.high, cell: (r) => s.show(r.high) }, { label: "At the end", right: true, sort: (r) => r.end, cell: (r) => s.show(r.end) }] }); });
  const pairs = box("What moved with it", async () => {
    const list = await all(), s = await selected(); if (!s) return null;
    const rows = list.filter((x) => x.id !== s.id).map((x) => ({ x, t: together(s, x) })).filter((r) => r.t?.r != null).sort((a, b) => Math.abs(b.t.r) - Math.abs(a.t.r)).slice(0, 6), word = (r) => (Math.abs(r) < 0.3 ? "Hardly linked" : r > 0 ? (r > 0.6 ? "Usually the same way" : "Often the same way") : r < -0.6 ? "Usually the opposite way" : "Often the opposite way");
    return rows.length ? [table({ caption: "What moved with it", rows, columns: [{ label: "Figure", cell: (r) => name(r.x) }, { label: "Direction", cell: (r) => word(r.t.r) }, { label: "Link, −1 to 1", right: true, cell: (r) => formatNumber(r.t.r, 2) }, { label: "Quarters", right: true, cell: (r) => String(r.t.quarters) }] }), h("p", { class: "small muted t-foot" }, "Compares changes from one quarter to the next. Moving together does not show that one caused the other, and it can stop.")] : h("p", { class: "empty" }, "There are not enough years yet.");
  });
  const wide = box("All figures, newest full year", async () => {
    const rows = (await all()).map((s) => ({ s, a: study(s, today) })).filter((r) => r.a);
    return table({ caption: "All figures, newest full year", rows, step: 40, columns: [{ label: "Figure", cell: (r) => h("button", { type: "button", class: "plain t-pick", onclick: () => { pick = r.s.id; prefs.set("live.years", pick); choice.value = pick; one(); scrollTo({ top: 0, behavior: "smooth" }); } }, name(r.s)) }, { label: "Year", right: true, cell: (r) => r.a.last.year }, { label: "Average", right: true, cell: (r) => r.s.show(r.a.last.average) }, { label: "On the year before", right: true, cell: (r) => moved(r.a.last.change, r.s.rate) }, { label: "Newest", right: true, cell: (r) => r.s.show(r.a.now.value) }, { label: "Since", right: true, cell: (r) => r.s.points[0][0].slice(0, 4) }] });
  });
  const from = box("Where the figures come from", async () => { const s = Object.values((await collectedStatus()).sources ?? {}); return [table({ caption: "Where the figures come from", rows: s, columns: [{ label: "Source", cell: (r) => r.name }, { label: "Newest figure", right: true, cell: (r) => (r.newest ? dayText(r.newest) : "–") }, { label: "Last collected", right: true, cell: (r) => (r.goodAt ? dayText(istDate(r.goodAt)) : "Not yet") }] }), h("p", { class: "small muted t-foot" }, "Share prices, company results and shareholding are not here: the exchanges do not allow them to be collected automatically. Connect a broker in Settings or add files for those.")]; });
  const boxes = [text, chart, each, pairs], one = () => { for (const b of boxes) b.reload(); }, again = () => { ready = null; options().catch(() => {}); one(); wide.reload(); from.reload(); };
  options().catch(() => {}); leave(data.onChange((id) => ["09", "12", "14", "15"].includes(id) && again())); addEventListener("bloom:company", again); leave(() => removeEventListener("bloom:company", again));
  return [...head, h("p", { class: "muted about" }, "Figures for India are collected from official sources several times a day and studied here for each calendar year. This describes the past. It does not predict."), h("div", { class: "row end" }, h("label", { class: "pick" }, "Figure", choice)), h("div", { class: "t-cols" }, h("div", { class: "col" }, text, pairs), h("div", { class: "col" }, chart)), each, wide, from];
}
