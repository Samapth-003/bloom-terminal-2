import { formatDate, formatINR, formatINRCompact, formatNumber, formatPercent } from "../../shared/bloom-core.js";
import { change, clear, h, notice, storage, table, toast } from "./ui.js";
import { panel, searchBox, symbol } from "./kit.js";
import * as rules from "./index.js";

/**
 * Places to get the free files. The person opens them; the page never does.
 * NSE's hyperlinking policy asks for written permission before another website links to it, so its addresses are shown as text.
 */
const FILES_NSE = "nseindia.com/all-reports", FILES_BSE = "https://www.bseindia.com/markets/MarketInfo/BhavCopy.aspx";
const FLOWS_NSE = "nseindia.com/reports/fii-dii", FLOWS_NSDL = "https://www.fpi.nsdl.co.in/";
const link = (href, text) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);
/** An address to type or copy, not a link. */
const address = (text) => h("b", { class: "address" }, text);
/** What the company is called on the exchange today. */
const nowCalled = (c) => c.symbol ?? symbol(c.key);
const pick = { group: storage.get("01.group", "all"), query: "", key: null };
const said = { text: null, kind: "" };

/** A hidden file input with a real button. */
function fileButton(market, label, kind = "primary") {
  const input = h("input", { type: "file", multiple: true, accept: ".zip,.csv,application/zip,text/csv", class: "sr", tabindex: "-1", "aria-hidden": "true", onchange: async () => {
    const files = [...input.files];
    input.value = "";
    if (!files.length) return;
    button.disabled = true; button.textContent = "Reading";
    const r = await market.importFiles(files);
    const days = new Set(r.loaded.map((x) => x.date)).size, shares = Math.max(0, ...r.loaded.map((x) => x.count));
    const lines = [
      r.loaded.length ? `Loaded ${formatNumber(r.loaded.length)} ${r.loaded.length === 1 ? "file" : "files"} for ${formatNumber(days)} trading ${days === 1 ? "day" : "days"}, up to ${formatNumber(shares)} companies each.` : null,
      r.flows ? `Loaded ${formatNumber(r.flows)} foreign and domestic investor figures.` : null,
      ...r.problems.map((p) => `${p.file}: ${p.message}.`), r.saved ? null : "This browser does not allow saving. The prices last until you close the page."];
    said.text = lines.filter(Boolean).join(" "); said.kind = r.problems.length ? "warn" : "";
    toast(said.text);
    market.repaint?.();
    button.disabled = false; button.textContent = label;
  } });
  const button = h("button", { type: "button", class: kind, onclick: () => input.click() }, label);
  return [button, input];
}

const steps = (market) => panel("Add real prices, free", h("div", { class: "stack" },
  h("p", {}, "NSE and BSE publish every share's closing price each evening. Their rules do not let Bloom copy it for you, but you can download it for your own use."),
  h("ol", { class: "steps" },
    h("li", {}, "Go to ", address(FILES_NSE), " and download “CM-UDiFF Common Bhavcopy Final”. For companies listed only on BSE, also download the equity bhavcopy from ", link(FILES_BSE, "BSE"), "."),
    h("li", {}, "Choose the files here. There is no need to unzip them, and you can pick many days at once to get charts.")),
  h("div", { class: "row" }, fileButton(market, "Choose price files")),
  h("p", { class: "small muted" }, "The prices stay in this browser, on this device.")));

/** Newest quote of each company, from loaded files and from records the person typed or received from a service. */
function allQuotes(market, records) {
  const quotes = market.quotes();
  if (!records.length) return quotes;
  const mine = records.filter((r) => market.find(r.instrument)).map((r) => ({ ...r, instrument: market.find(r.instrument).key }));
  for (const [key, q] of Object.entries(rules.summarize(mine))) if (!quotes.has(key) || quotes.get(key).date <= q.session) quotes.set(key, { date: q.session, price: q.last, previousClose: q.previousClose, change: q.change, changePercent: q.changePercent, volume: q.volume });
  return quotes;
}

function flowsPanel(market) {
  const flows = market.flows(), dates = [...new Set(flows.map((f) => f.date))].slice(0, 60);
  const on = (date, who) => flows.find((f) => f.date === date && f.who === who)?.net ?? null;
  const money = (v) => (v === null ? "–" : change(v, formatINRCompact(v, { plus: true })));
  return panel("Foreign and domestic investors", h("div", { class: "stack" },
    h("p", {}, "Foreign institutions (FII) and Indian institutions (DII) report what they bought and sold in shares each day. These are totals for the whole market, not for one bank or company."),
    dates.length ? table({ caption: "Net buying by day", rows: dates, step: 20, columns: [{ label: "Day", cell: formatDate }, { label: "Foreign (FII), net", right: true, cell: (d) => money(on(d, "FII")) }, { label: "Domestic (DII), net", right: true, cell: (d) => money(on(d, "DII")) }] }) : null,
    h("p", {}, "Download the day's file from ", address(FLOWS_NSE), " and add it here. ", link(FLOWS_NSDL, "NSDL"), " also shows which sectors foreign investors hold, including financial services."),
    h("div", { class: "row" }, fileButton(market, "Add FII and DII file", ""))));
}

/** The list of every company. `detail(records, key, quote)` draws one company's prices. */
export function companiesView(market, records, context, detail) {
  const quotes = allQuotes(market, records), companies = market.companies(), groups = market.groups(), dates = market.dates();
  const asked = context.instrument && market.find(context.instrument);
  if (asked && context.instrument !== pick.asked) { pick.asked = context.instrument; pick.key = asked.key; }
  const members = new Map(groups.map((g) => [g.id, new Set(g.members.map((k) => market.find(k)?.key))]));
  if (pick.group !== "all" && !members.has(pick.group)) pick.group = "all";
  const tabs = h("div", { class: "row", role: "group", "aria-label": "Group" }), summary = h("div", {}), list = h("div", {}), main = h("div", { class: "stack" });
  const inGroup = () => (pick.group === "all" ? companies : companies.filter((c) => members.get(pick.group).has(c.key)));

  const show = () => {
    clear(tabs, [["all", "All companies", companies.length], ...groups.map((g) => [g.id, g.name, g.members.length])].map(([id, name, count]) =>
      h("button", { type: "button", "aria-pressed": String(id === pick.group), onclick: () => { pick.group = id; storage.set("01.group", id); show(); } }, h("span", {}, name), h("span", { class: "muted num" }, formatNumber(count)))));
    const group = groups.find((g) => g.id === pick.group), mine = inGroup(), moved = mine.map((c) => quotes.get(c.key)).filter((q) => q && q.changePercent !== null && q.date === dates[0]);
    const up = moved.filter((q) => q.changePercent > 0).length, down = moved.filter((q) => q.changePercent < 0).length;
    clear(summary, moved.length ? h("p", {}, `On ${formatDate(dates[0])}, ${formatNumber(up)} rose, ${formatNumber(down)} fell and ${formatNumber(moved.length - up - down)} did not change.`) : null,
      group ? h("p", { class: "small muted" }, `Members on ${formatDate(group.asOf)}. ${group.source.name}.`) : null);
    const q = pick.query.trim().toUpperCase();
    const rank = (c) => { const s = c.listings.map(symbol), n = c.name.toUpperCase(); return s.includes(q) ? 0 : s.some((x) => x.startsWith(q)) ? 1 : n.startsWith(q) ? 2 : n.includes(q) || s.some((x) => x.includes(q)) || c.isin === q || c.formerly?.toUpperCase().includes(q) || c.sector?.toUpperCase().includes(q) ? 3 : 9; };
    const match = (from) => from.map((c) => [rank(c), c]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0]).map(([, c]) => c);
    // A company outside the chosen group is still found.
    let rows = q ? match(mine) : mine;
    if (!rows.length && q) rows = match(companies);
    clear(list, table({ caption: "Companies", rows, step: 50, empty: "No company matches.", columns: [
      { label: "Company", sort: (c) => c.name, cell: (c) => h("button", { type: "button", class: "plain company", "aria-pressed": String(c.key === pick.key), onclick: () => { pick.key = c.key; for (const b of list.querySelectorAll(".company")) b.setAttribute("aria-pressed", "false"); open(); main.scrollIntoView({ block: "start" }); } }, h("b", {}, nowCalled(c)), h("span", {}, c.name)) },
      { label: "Price", right: true, sort: (c) => quotes.get(c.key)?.price, cell: (c) => formatINR(quotes.get(c.key)?.price) },
      { label: "Change", right: true, sort: (c) => quotes.get(c.key)?.changePercent, cell: (c) => { const v = quotes.get(c.key)?.changePercent ?? null; return v === null ? "–" : change(v, formatPercent(v)); } },
      { label: "Traded value", right: true, sort: (c) => { const x = quotes.get(c.key); return x?.volume ? x.volume * x.price : null; }, cell: (c) => { const x = quotes.get(c.key); return x?.volume ? formatINRCompact(x.volume * x.price) : "–"; } },
    ] }));
  };
  const open = () => {
    const c = pick.key && market.find(pick.key);
    if (!c) return clear(main);
    const quote = quotes.get(c.key), own = groups.filter((g) => members.get(g.id).has(c.key));
    const mine = records.filter((r) => market.find(r.instrument)?.key === c.key).map((r) => ({ ...r, instrument: c.key }));
    const about = panel(c.name, h("dl", { class: "facts" }, [["Listed as", c.listings.map((k) => k.replace(":", " ")).join(", ")], ["ISIN", c.isin ?? "–"], c.formerly && ["Before", c.formerly], c.sector && ["Sector", c.sector], own.length && ["In", own.map((g) => g.name).join(", ")]].filter(Boolean).map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))));
    const every = [...new Map([...market.records({ instruments: [c.key] }), ...mine].map((r) => [`${r.at} ${r.uid}`, r])).values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return clear(main, about, quote && every.length ? detail(every, c.key, rules.summarize(every)[c.key]) : notice("There is no price for this company yet. Add a price file first."),
      every.length > 1 ? h("p", { class: "small muted" }, "Prices are as they were on the day. They are not adjusted for splits and bonuses.") : null);
  };
  show(); open();
  return [said.text ? notice(said.text, said.kind) : null, dates.length ? null : steps(market), tabs, summary,
    panel("Companies", [h("div", { class: "pad" }, searchBox("Find a company or symbol", pick.query, (v) => { pick.query = v; show(); })), list], { flush: true, side: dates.length ? h("span", { class: "small muted" }, `Prices of ${formatDate(dates[0])}`) : null }),
    main, flowsPanel(market), dates.length ? panel("Your price files", h("div", { class: "stack" }, h("p", {}, `${formatNumber(dates.length)} trading ${dates.length === 1 ? "day" : "days"} loaded, from ${formatDate(dates.at(-1))} to ${formatDate(dates[0])}.`), h("p", { class: "small" }, "NSE files: ", address(FILES_NSE), " · ", link(FILES_BSE, "Get BSE files")),
      h("div", { class: "row" }, fileButton(market, "Add more price files"), removeButton(market)))) : null,
    h("p", { class: "small muted" }, `Company list of ${formatDate(market.asOf)}. Sources: `, market.sources.map((s, i) => [i ? ", " : "", link(s.url, s.name), ` (${s.licence})`]), ".")];
}

function removeButton(market) {
  let armed = 0;
  const button = h("button", { type: "button", class: "plain", onclick: async () => {
    if (Date.now() - armed > 6000) { armed = Date.now(); button.textContent = "Press again to delete"; return; }
    said.text = "Your price files were deleted from this browser."; said.kind = "";
    await market.clear();
  } }, "Delete my price files");
  return button;
}
