/* Collects public figures into data/auto/*.json. A source that fails keeps its last good figures, and the failure is written down.
   node tools/collect/run.mjs          used by .github/workflows/collect.yml
   PAGES=200 node tools/collect/run.mjs reads more old Reserve Bank releases in one go (60 when left out)
   BLOOM_CACHE=<folder>                 keeps and reuses the releases it has read */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { istDate } from "../../shared/bloom-core.js";
import { SOURCES as OFFICIAL } from "../../functions/09/sources.js";
import { SOURCES as FEEDS } from "../../functions/02/sources.js";
import { MARKET, classify } from "../../functions/02/index.js";
import * as R from "./read.mjs";

const SINCE = "2018-01-01", DAILY = "2012-01-01", KEEP_NEWS = 120, now = new Date().toISOString(), today = istDate(now), ONLY = process.argv[2]?.split(",");
const folder = new URL("../../data/auto/", import.meta.url), cache = process.env.BLOOM_CACHE; mkdirSync(folder, { recursive: true });
const load = (n, fallback) => { try { return JSON.parse(readFileSync(new URL(n, folder), "utf8")); } catch { return fallback; } };
const save = (n, v) => { const s = JSON.stringify(v).replaceAll("],[", "],\n[").replaceAll("},{", "},\n{") + "\n", f = new URL(n, folder); if (!existsSync(f) || readFileSync(f, "utf8") !== s) writeFileSync(f, s); };
const rest = (ms) => new Promise((done) => setTimeout(done, ms));
async function get(url, { tries = 3, binary = false, whole = null } = {}) {
  for (let n = 1; ; n++) try { const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; BloomTerminal/2.0)" }, signal: AbortSignal.timeout(45000) }); if (!r.ok) throw new Error(`answered ${r.status}`); if (binary) return Buffer.from(await r.arrayBuffer()); const text = await r.text(); if (whole && !whole.test(text)) throw new Error("sent an incomplete page"); return text; } catch (e) { if (n >= tries) throw e; await rest(3000 * n); }
}
const status = load("status.json", { sources: {} });
async function source(id, name, work) {
  if (ONLY && !ONLY.includes(id)) return;
  const old = status.sources[id] ?? {};
  try { const newest = await work(); status.sources[id] = { name, checkedAt: now, goodAt: now, newest: newest ?? old.newest ?? null }; console.log(`${id}: ok, newest ${newest}`); } catch (e) { status.sources[id] = { ...old, name, checkedAt: now, problem: e.message }; console.error(`${id}: ${e.message}`); }
}

/** The Reserve Bank's site now and then sends a page without its figures for a few seconds, so such a page is asked for again. */
const bank = (url, tries = 5) => get(url, { tries, whole: /<script[^>]*type="application\/json"/ });

/* ---- Reserve Bank press releases, one page at a time ---- */
const SITE = "https://www.rbi.org.in/", seen = load("seen.json", {});
const MOST = Number(process.env.PAGES ?? 60), LONG = 8 * 60000; let left = 0; // for each kind, so that catching up on one never holds back the newest of another
/** Calls use(item, body) for each new release of a kind, newest first, back to `since`. Old ones that do not fit today are read on the next run. */
async function releases(id, query, { title, since = SINCE, pick = () => true }, use) {
  const known = new Set(seen[id]?.ids ?? []), state = { ids: [], done: seen[id]?.done ?? false }, save = () => { seen[id] = { ids: [...known].sort((a, b) => a - b), done: state.done }; };
  let bad = 0; left = MOST; const end = Date.now() + LONG;
  for (let page = 1; page < 400 && left > 0; page++) {
    const list = R.rbiList(await bank(`${SITE}press-releases?q=${encodeURIComponent(query)}&page=${page}`)), old = list.length === 0 || list.at(-1).at.slice(0, 10) < since; let fresh = 0;
    for (const item of list) {
      if (item.at.slice(0, 10) < since || !title.test(item.title) || !item.slug || known.has(item.id) || !pick(item)) continue;
      if (Date.now() > end) left = 0; if (left <= 0) break; fresh++;
      const kept = cache && `${cache}/${item.id}.json`; let body = null;
      if (kept && existsSync(kept)) body = JSON.parse(readFileSync(kept, "utf8")).body;
      else { left--; await rest(500); try { body = R.rbiArticle(await bank(SITE + item.slug, 3)); if (kept) writeFileSync(kept, JSON.stringify({ nid: item.id, title: item.title, at: item.at, body })); } catch (e) { if (++bad > 4) throw e; continue; } }
      use(item, body); known.add(item.id);
    }
    if (old && left > 0) { if (!bad) state.done = true; break; }
    if (state.done && !fresh) break; // everything older has been read before
    await rest(300);
  }
  save(); if (bad) throw new Error(`${bad} releases could not be read and will be tried again`);
}
const bonds = load("bonds.json", { bills: [], auctions: [], maturities: {}, states: { date: null, bonds: [] } }), newestOf = (rows) => rows.at(-1)?.[0] ?? null;
const insert = (rows, fresh, key) => { const all = new Map(rows.map((r) => [key(r), r])); for (const r of fresh) all.set(key(r), r); return [...all.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : String(a[1]) < String(b[1]) ? -1 : 1)); };
const day = (i) => i.at.slice(0, 10);

await source("bonds", "Government bond auctions, Reserve Bank of India", async () => {
  await releases("notices", "Auction of Government of India Dated Securities", { title: /auction|sale/i, since: "2025-01-01" }, (i, body) => Object.assign(bonds.maturities, R.readMaturities(body)));
  await releases("bonds", "Government Stock Full Auction Result", { title: /^Government Stock.*Full Auction/i }, (i, body) => { bonds.auctions = insert(bonds.auctions, R.readAuction(body, i.title, day(i)).filter((x) => x.name).map((x) => [day(i), x.name, x.coupon, x.price, x.yieldPct]), (r) => r[0] + r[1]); });
  return newestOf(bonds.auctions);
});
await source("bills", "Treasury bill auctions, Reserve Bank of India", async () => {
  await releases("bills", "Treasury Bills Full Auction Result", { title: /Treasury Bills.*Full Auction/i }, (i, body) => { const found = R.readAuction(body, i.title, day(i)).filter((x) => x.days), old = bonds.bills.find((r) => r[0] === day(i)) ?? [day(i), null, null, null], row = [...old]; for (const x of found) row[{ 91: 1, 182: 2, 364: 3 }[x.days]] = x.yieldPct; if (found.length) bonds.bills = insert(bonds.bills, [row], (r) => r[0]); });
  return newestOf(bonds.bills);
});
await source("states", "State government bond auctions, Reserve Bank of India", async () => {
  await releases("states", "State Government Securities Full Auction", { title: /State Government Securities.*Full Auction/i, since: new Date(Date.parse(today) - 45 * 86400000).toISOString().slice(0, 10) }, (i, body) => { const found = R.readStates(body, day(i)).map(({ fresh, ...b }) => ({ ...b, on: day(i) })), by = new Map(); for (const b of [...bonds.states.bonds, ...found]) if (!(by.get(b.name)?.on > b.on)) by.set(b.name, b); bonds.states = { date: [bonds.states.date, day(i)].filter(Boolean).sort().at(-1), bonds: [...by.values()].sort((a, b) => (a.on < b.on ? 1 : a.on > b.on ? -1 : a.name < b.name ? -1 : 1)).slice(0, 60) }; });
  return bonds.states.date;
});
save("bonds.json", bonds);

/* ---- figures for the economy ---- */
const MINISTRY = { name: "Ministry of Statistics and Programme Implementation", url: "https://esankhyiki.mospi.gov.in/" }, BANK = { name: "Reserve Bank of India, Weekly Statistical Supplement", url: "https://www.rbi.org.in/" };
const economy = load("economy.json", { records: [], series: [] });
const series = (head, points) => { const i = economy.series.findIndex((s) => s.indicator === head.indicator), old = new Map((economy.series[i]?.points ?? []).map((p) => [p[0], p[1]])); for (const [d, v] of points) old.set(d, v); const s = { ...head, readAt: economy.series[i]?.readAt ?? now, points: [...old].sort((a, b) => (a[0] < b[0] ? -1 : 1)) }; if (i < 0) economy.series.push(s); else economy.series[i] = s; return s; };
await source("weekly", "Dollar reserves and bank lending, Reserve Bank of India", async () => {
  const months = new Set(economy.months ?? []), newest = {};
  const find = (k) => economy.series.find((s) => s.key === k);
  await releases("weekly", "Weekly Statistical Supplement", { title: /Weekly Statistical Supplement/i, pick: (i) => { const m = day(i).slice(0, 7); if (m === today.slice(0, 7) || Date.parse(today) - Date.parse(day(i)) < 15 * 86400000) return true; if (months.has(m)) return false; months.add(m); return true; } }, (i, body) => { const w = R.readWeekly(body); months.add(day(i).slice(0, 7)); for (const k of Object.keys(w)) (newest[k] ??= []).push([w[k].date, w[k].value]); });
  const heads = { reserves: ["Foreign exchange reserves", "US$ billion"], deposits: ["Bank deposit growth", "%"], credit: ["Bank credit growth", "%"] };
  economy.months = [...months].sort();
  for (const [k, [indicator, unit]] of Object.entries(heads)) if (newest[k]) { // the last figure of each month stands for the month
    const by = new Map((find(k)?.days ?? []).map((d) => [d.slice(0, 7), [d]])), values = new Map((find(k)?.points ?? [])); for (const [d, v] of newest[k]) { const m = d.slice(0, 7); if (!by.has(m) || by.get(m)[0] <= d) { by.set(m, [d]); values.set(m, v); } }
    Object.assign(series({ key: k, indicator, unit, base: null, source: BANK }, [...values]), { days: [...by.values()].map((d) => d[0]).sort() });
  }
  return find("reserves")?.days?.at(-1);
});
await source("economy", "Prices, output and growth, statistics ministry", async () => {
  const before = [...JSON.parse(readFileSync(new URL("../../functions/09/official.json", import.meta.url), "utf8")), ...economy.records]; let failed = 0;
  for (const s of OFFICIAL) try { economy.records.push(...await s.fetch({ get: (u) => get(u), now, records: before })); } catch (e) { failed++; console.error(s.id, e.message); }
  economy.records.sort((a, b) => (a.period < b.period ? -1 : a.period > b.period ? 1 : a.uid < b.uid ? -1 : 1));
  if (!economy.series.some((s) => s.key === "cpi12") || new Date().getUTCDate() === 2) { // closed series, looked at once a month
    const api = "https://api.mospi.gov.in/api/", old = (text, o) => R.readMospi(text, o);
    const cpi = old(await get(`${api}cpi/getCPIIndex?base_year=2012&series=Current&state_code=99&sector_code=3&group_code=0&subgroup_code=0.99&limit=200&Format=JSON`), { value: "index", growth: "inflation", keep: (r) => r.subgroup === "General-Overall" && r.sector === "Combined" && r.state === "All India" });
    const iip = old(await get(`${api}iip/getIIPMonthly?base_year=2011-12&type=General&limit=200&Format=JSON`), { value: "index", growth: "growth_rate", keep: (r) => r.category === "General" });
    const wpi = old(await get(`${api}wpi/getWpiRecords?base_year=2011-12&major_group_code=1000000000&limit=200&Format=JSON`), { value: "index_value", keep: (r) => r.majorgroup === "Wholesale price index" && !r.group }), index = new Map(wpi.map((r) => [r[0], r[1]]));
    const yearAgo = (m) => `${+m.slice(0, 4) - 1}${m.slice(4)}`, change = wpi.filter((r) => index.has(yearAgo(r[0]))).map((r) => [r[0], +(100 * (r[1] / index.get(yearAgo(r[0])) - 1)).toFixed(2)]);
    series({ key: "cpi12", indicator: "Retail inflation, older series", unit: "%", base: "2012=100", source: MINISTRY }, cpi.filter((r) => r[2] !== null).map((r) => [r[0], r[2]]));
    series({ key: "iip12", indicator: "Industrial growth, older series", unit: "%", base: "2011-12=100", source: MINISTRY }, iip.filter((r) => r[2] !== null).map((r) => [r[0], r[2]]));
    series({ key: "wpi12", indicator: "Wholesale inflation, older series", unit: "%", base: "2011-12=100", source: MINISTRY }, change);
  }
  if (failed === OFFICIAL.length) throw new Error("the ministry's service did not answer"); if (failed) throw new Error(`${failed} of ${OFFICIAL.length} lists did not come`);
  const month = [...before, ...economy.records].map((r) => r.period).filter((x) => /^\d{4}-\d\d$/.test(x)).sort().at(-1); return month ? new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).toISOString().slice(0, 10) : today; // the last day of the newest month
});
save("economy.json", economy);

/* ---- currencies and commodities ---- */
await source("currencies", "Rupee rates, European Central Bank", async () => {
  const zip = await get("https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.zip", { binary: true }), size = zip.readUInt32LE(18), skip = 30 + zip.readUInt16LE(26) + zip.readUInt16LE(28), csv = inflateRawSync(size ? zip.subarray(skip, skip + size) : zip.subarray(skip)).toString("utf8");
  const rows = R.readEcb(csv, DAILY), old = load("currencies.json", { rows: [] }); if (rows.length < old.rows.length - 5) throw new Error("the history came back shorter than before");
  save("currencies.json", { columns: ["day", "USD", "EUR", "GBP", "JPY"], rows }); return newestOf(rows);
});
await source("commodities", "World prices of gold, silver, oil and gas, World Bank and US Energy Information Administration", async () => {
  const old = load("commodities.json", {}), at = "https://raw.githubusercontent.com/datasets/", out = { ...old }; let failed = 0;
  for (const [k, f] of [["gold", "gold-prices/main/data/monthly.csv"], ["silver", "silver-prices/main/data/monthly.csv"], ["brent", "oil-prices/main/data/brent-daily.csv"], ["wti", "oil-prices/main/data/wti-daily.csv"], ["gas", "natural-gas/main/data/daily.csv"]]) try { const rows = R.readPairs(await get(at + f), DAILY); if (!rows.length || rows.length < (old[k]?.length ?? 0) - 5) throw new Error("shorter than before"); out[k] = rows; } catch (e) { failed++; console.error(k, e.message); }
  save("commodities.json", out); if (failed) throw new Error(`${failed} of 5 price lists did not come`); return newestOf(out.brent);
});

/* ---- official news and dates ---- */
await source("news", "Official news from the Reserve Bank, SEBI and the Press Information Bureau", async () => {
  const old = load("news.json", []), all = new Map(old.map((r) => [r.uid, r])), has = (_, uid) => all.has(uid); let failed = 0;
  for (const s of FEEDS.filter((x) => x.id !== "rbi")) try { for (const r of await s.fetch({ get: (u) => get(u), now, has })) if (!all.has(r.uid) && (s.id === "sebi" ? !/^appeal no|remittance|order|notice|recovery|certificate/i.test(r.title) : r.category !== "Other")) all.set(r.uid, r); } catch (e) { failed++; console.error(s.id, e.message); }
  // The Reserve Bank asks for permission before its inner pages are linked, so its releases name the source and link to the front page.
  const routine = /auction|money market operations|treasury bill|underwriting|calendar|statistical supplement|^result of|monetary penalty|variable rate repo/i;
  try { for (let p = 1; p <= (old.length ? 2 : 6); p++) for (const i of R.rbiList(await bank(`${SITE}press-releases?sort=newest&page=${p}`))) if (!routine.test(i.title)) all.set(`rbi-${i.id}`, { uid: `rbi-${i.id}`, instrument: MARKET, at: new Date(`${i.at}+05:30`).toISOString(), source: { name: "Reserve Bank of India", url: SITE }, quality: "reported", title: i.title.slice(0, 300), category: classify(i.title) === "Other" ? "Banking" : classify(i.title), country: "IN", language: "en" }); } catch (e) { failed++; console.error("rbi", e.message); }
  const from = new Date(Date.parse(now) - KEEP_NEWS * 86400000).toISOString(), list = [...all.values()].filter((r) => r.at >= from && r.at <= new Date(Date.parse(now) + 3600000).toISOString()).sort((a, b) => (a.at > b.at ? -1 : a.at < b.at ? 1 : a.uid < b.uid ? -1 : 1)).slice(0, 900);
  save("news.json", list); if (failed) throw new Error(`${failed} lists did not come`); return list[0]?.at.slice(0, 10);
});
await source("events", "Reserve Bank meeting and auction dates", async () => {
  const old = load("events.json", []), all = new Map(old.map((r) => [r.uid, r])), one = async (q, re) => { const i = R.rbiList(await bank(`${SITE}press-releases?q=${encodeURIComponent(q)}`)).find((x) => re.test(x.title) && x.slug); if (!i) throw new Error(`no ${q}`); return [i, R.rbiArticle(await bank(SITE + i.slug))]; };
  const event = (uid, date, at, title, detail) => all.set(uid, { uid, instrument: MARKET, at: new Date(`${at}+05:30`).toISOString(), source: { name: "Reserve Bank of India", url: SITE }, quality: "reported", eventAt: `${date}T10:00:00+05:30`, allDay: true, kind: "Other", title, detail, status: "scheduled" });
  const [mi, mb] = await one("Meeting Schedule", /Meeting Schedule/i); for (const d of R.readMeetings(mb)) event(`rbi-policy-${d}`, d, mi.at, "RBI interest rate decision", "The Monetary Policy Committee's meeting ends and its decision is announced.");
  const [ai, ab] = await one("Calendar for Auction", /Treasury Bills/i); for (const [d, total] of R.readCalendar(ab)) event(`rbi-bills-${d}`, d, ai.at, `Treasury bill auction, ₹${total.toLocaleString("en-IN")} crore`, "The Reserve Bank sells 91, 182 and 364-day bills for the government.");
  const list = [...all.values()].sort((a, b) => (a.eventAt < b.eventAt ? -1 : 1)); save("events.json", list); return list.at(-1)?.eventAt.slice(0, 10);
});
save("seen.json", seen); status.checkedAt = now; save("status.json", status);
const bad = Object.values(status.sources).filter((s) => s.problem); console.log(`${Object.keys(status.sources).length - bad.length} of ${Object.keys(status.sources).length} sources fine`);
