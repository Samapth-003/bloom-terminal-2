/**
 * All records in one place. Every function reads from here and saves here, so a file added once is used everywhere.
 * Real and sample records never mix: the mode decides which set exists.
 */
import { BloomError, createDirectory, parseBatch, recordKey, stableStringify } from "../shared/bloom-core.js";
import { mode, prefs } from "./prefs.js";
import { FUNCTIONS, byId } from "./catalog.js";
import { correct, likelySplits, splits } from "./splits.js";
import { collectedRecords, refreshCollected } from "./auto-data.js";
import { clearExtra, history, loadExtra } from "./extra.js";

const at = (path) => new URL(`../${path}`, import.meta.url);
const json = async (path) => { const r = await fetch(at(path)); if (!r.ok) throw new BloomError("UNAVAILABLE", "A part of the terminal could not be loaded. Check the connection and try again"); return r.json(); };
/** Published figures that come with the terminal, used in live mode. */
const BUNDLED = { "01": ["functions/24/data/crude.json"], "02": ["functions/24/data/news.json"], "09": ["functions/09/official.json"] };
/** Crude oil, the dollar rate and world news are collected every hour. The copy in its repository is the newest: GitHub does not rebuild a page for changes a job makes. */
const PUBLIC = "https://raw.githubusercontent.com/Samapth-003/bloom-world-events/main/src/data/", newer = new Map();
async function freshen() {
  try {
    const get = async (f) => { const r = await fetch(PUBLIC + f, { cache: "no-cache", signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(f); return r.json(); };
    const status = await get("status.json"); if (!(status.checkedAt > (newer.get("at") ?? (await json("functions/24/data/status.json")).checkedAt))) return;
    for (const [id, f] of [["01", "crude.json"], ["02", "news.json"]]) { const { record } = await import(`../functions/${id}/index.js`); newer.set(id, (await get(f)).map((r) => record.parse(r))); changed(id, false); }
    newer.set("at", status.checkedAt);
  } catch { /* offline, or the address is not public yet: the copy in the terminal stays */ }
}

/* ---- records kept in this browser ---- */
const settle = (q) => new Promise((done, fail) => { q.onsuccess = () => done(q.result); q.onerror = () => fail(q.error); });
let database = null;
const db = () => (database ??= new Promise((done) => {
  try {
    const q = indexedDB.open("bloom-terminal", 1);
    q.onupgradeneeded = () => q.result.createObjectStore("records");
    q.onsuccess = () => done(q.result); q.onerror = q.onblocked = () => done(null);
  } catch { done(null); }
}));
async function kept(id) { const d = await db(); if (!d) return []; try { return (await settle(d.transaction("records").objectStore("records").get(id))) ?? []; } catch { return []; } }
async function keep(id, records) {
  const d = await db(); if (!d) return false;
  try { const s = d.transaction("records", "readwrite").objectStore("records"); await settle(records?.length ? s.put(records, id) : s.delete(id)); return true; } catch { return false; }
}

/* ---- telling screens and other tabs ---- */
const listeners = new Set(), channel = "BroadcastChannel" in globalThis ? new BroadcastChannel("bloom-terminal") : null;
const cache = new Map();
function changed(id, tell = true) { cache.delete(id); if (id === "01") odd = null; for (const f of listeners) f(id); if (tell) channel?.postMessage(id); }
if (channel) channel.onmessage = (e) => { if (typeof e.data === "string") changed(e.data, false); };
/** fn(id) runs after the records of a function change, here or in another tab. Returns a way to stop. */
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/* ---- companies and prices ---- */
export const companies = { list: [], groups: [], directory: createDirectory([]), asOf: null, sources: [], renamed: new Map() };
/** The price store of function 01. It reads the exchanges' own end-of-day files and keeps them in this browser. */
export let market = null;
async function loadCompanies() {
  let found = { companies: [], groups: [] };
  if (mode === "sample") {
    const list = await json("data/sample-companies.json"), own = list.filter((c) => c.kind !== "index").map((c) => c.key);
    found = { companies: list, groups: [{ id: "Sample group A", members: own.slice(0, 4) }, { id: "Sample group B", members: own.slice(2) }] };
  } else {
    try { const { openMarket } = await import("../functions/01/market.js"); market = await openMarket(); found = { companies: market.companies(), groups: market.groups(), asOf: market.asOf, sources: market.sources }; market.onChange(async () => { fill({ ...found, companies: market.companies() }); changed("01", false); changed("00", false); }); } catch (e) { console.error("The company list did not open", e); }
  }
  fill(found);
}
function fill(found) {
  const extra = mode === "live" ? [["NSE:NIFTY 50", "Nifty 50"], ["BSE:SENSEX", "Sensex"], ["NSE:NIFTY BANK", "Nifty Bank"]].filter(([k]) => !found.companies.some((c) => c.key === k)).map(([key, name]) => ({ key, name, kind: "index", listings: [key] })) : [];
  const list = [...extra, ...found.companies].map((c) => ({ isin: null, sector: null, aliases: [], ...c, listings: c.listings ?? [c.key] }));
  Object.assign(companies, { renamed: new Map(found.companies.filter((c) => c.symbol).map((c) => [c.key, c.symbol])), list, groups: found.groups ?? [], directory: createDirectory(list), asOf: found.asOf ?? companies.asOf, sources: found.sources ?? companies.sources });
}
export const groupsOf = (key) => companies.groups.filter((g) => g.members.includes(key)).map((g) => g.id);

/* ---- records ---- */
const order = (rows) => rows.sort((a, b) => (a.at === b.at ? 0 : Date.parse(b.at) - Date.parse(a.at)));
/** All records of a data function, newest first. */
export async function records(id) {
  if (!cache.has(id)) cache.set(id, (async () => {
    if (mode === "sample") return order([...await json(`functions/${id}/sample.json`)]);
    const all = new Map();
    for (const path of BUNDLED[id] ?? []) for (const r of newer.get(id) ?? await json(path)) all.set(recordKey(r), r);
    for (const r of await collectedRecords(id)) all.set(recordKey(r), r);
    if (id === "01" && market) for (const r of withHistory(await market.records(), {})) all.set(recordKey(r), r);
    for (const r of await kept(id)) all.set(recordKey(r), r);
    return order([...all.values()]);
  })().catch((e) => { cache.delete(id); throw e; }));
  return cache.get(id);
}
/** Prices of some companies, or of every company for the newest `days` sessions. Confirmed splits and bonuses are corrected unless `asTraded`. */
export async function prices({ asTraded = false, ...rest } = {}) { const rows = await traded(rest); return asTraded ? rows : correct(rows); }
/** The newest price of each company from the person's own broker, while the terminal is open on their computer. */
const live = new Map();
/** When live prices were last seen, or null without them. */
export const liveAt = () => (live.size ? Math.max(...[...live.values()].map((r) => Date.parse(r.at))) : null);
export function setLive(rows) { for (const r of rows) live.set(r.instrument, r); if (rows.length) for (const f of listeners) f("live"); }
const USUAL = 520; // about two years: enough for every chart and tool, and quick. The tests of crude oil and of rules ask for all of it.
/** Joins a broker's price history with the exchange files: the history up to its last day, the files after that. */
function withHistory(rows, { instruments = null, days = null, long = false }) {
  const held = history(), wanted = instruments ? instruments.filter((k) => held.has(k)) : [...held.keys()], out = [], ends = new Map();
  let since = ""; if (days) { const dates = new Set(rows.map((r) => r.at.slice(0, 10))); for (const k of wanted.slice(0, 20)) for (const c of held.get(k).rows.slice(-days)) dates.add(c[0]); since = [...dates].sort().reverse()[days - 1] ?? ""; }
  for (const k of wanted) { const h = held.get(k), list = h.rows.slice(long ? 0 : -(days ?? USUAL)); if (!h.rows.length) continue; ends.set(k, h.rows.at(-1)[0]); for (const [d, open, high, low, price, volume] of list) if (d >= since) out.push({ uid: `hist-${d}`, instrument: k, at: `${d}T15:30:00+05:30`, source: { name: `${h.name}, your own account` }, quality: "eod", price, open, high: Math.max(high, open, price), low: Math.min(low, open, price), span: "day", ...(volume >= 0 ? { volume } : {}) }); }
  const kept = rows.filter((r) => r.at.slice(0, 10) > (ends.get(r.instrument) ?? "") && r.at.slice(0, 10) >= since);
  for (const [k, r] of live) if (!instruments || instruments.includes(k)) kept.push(r);
  return [...kept, ...out];
}
async function traded({ instruments = null, days = null, long = false } = {}) {
  if (mode === "live" && market) {
    const own = (await kept("01")).filter((r) => !instruments || instruments.includes(r.instrument));
    const all = new Map(withHistory(await market.records({ ...(instruments ? { instruments } : {}), ...(days ? { days } : {}) }), { instruments, days, long }).map((r) => [recordKey(r), r]));
    for (const r of own) all.set(recordKey(r), r);
    return order([...all.values()]);
  }
  const all = await records("01");
  if (instruments) { const want = new Set(instruments); return all.filter((r) => want.has(r.instrument)); }
  if (!days) return all;
  const dates = [...new Set(all.map((r) => r.at.slice(0, 10)))].slice(0, days), last = dates.at(-1) ?? "";
  return all.filter((r) => r.at.slice(0, 10) >= last);
}
let odd = null;
/** Likely splits and bonuses nobody has answered yet, newest first: every company on its newest day, and the index companies, banks and watchlist over their whole history. */
export const suspects = () => (odd ??= (async () => {
  const keys = [...new Set([...prefs.get(`${mode}.watchlist`, []), ...companies.groups.flatMap((g) => g.members)])], seen = new Map();
  for (const rows of [await prices({ instruments: keys, asTraded: true }), await prices({ days: 2, asTraded: true })]) {
    const by = new Map(); for (const r of rows) if (r.instrument && !r.instrument.startsWith("FX:")) (by.get(r.instrument) ?? by.set(r.instrument, []).get(r.instrument)).push(r);
    for (const [k, list] of by) for (const s of likelySplits(list)) seen.set(`${k} ${s.date}`, s);
  }
  return unanswered([...seen.values()]).sort((a, b) => (a.date < b.date ? 1 : -1));
})().catch((e) => { odd = null; throw e; }));
export const unanswered = (list) => { const known = new Set(splits.all().map((s) => `${s.instrument} ${s.date}`)); return list.filter((s) => !known.has(`${s.instrument} ${s.date}`)); };
export function answerSplit(instrument, date, shares) { const rest = splits.all().filter((s) => s.instrument !== instrument || s.date !== date); splits.save(shares ? [...rest, { instrument, date, ...shares }] : rest); changed("01"); }
export const hasPrices = async () => (await prices({ days: 1 })).length > 0;
export const mine = async (id) => (await kept(id)).length + (id === "01" && market ? (await market.dates()).length : 0);

/** Checks and saves records a person added. Returns { received, changed, nowLive }. */
export async function add(id, rows) {
  const rules = await import(`../functions/${id}/index.js`), parts = [];
  for (let i = 0; i < rows.length; i += 5000) parts.push(...parseBatch(rules.record, rows.slice(i, i + 5000)));
  if (!parts.length) throw new BloomError("INVALID_INPUT", "There is nothing to add");
  const invented = parts.filter((r) => r.quality === "sample").length;
  if (invented) {
    if (mode === "live") throw new BloomError("INVALID_INPUT", "Sample records cannot be added to your own data");
    if (invented !== parts.length) throw new BloomError("INVALID_INPUT", "Sample and real records cannot be mixed");
    const now = new Map((await records(id)).map((r) => [recordKey(r), r])); let n = 0;
    for (const r of parts) { if (!now.has(recordKey(r))) n++; now.set(recordKey(r), r); }
    cache.set(id, Promise.resolve(order([...now.values()]))); for (const f of listeners) f(id);
    return { received: parts.length, changed: n };
  }
  const all = new Map((await kept(id)).map((r) => [recordKey(r), r])); let count = 0;
  for (const r of parts.toReversed()) {
    const k = recordKey(r), old = all.get(k);
    if (old && stableStringify(old) === stableStringify(r)) continue;
    if (old && byId(id).immutable) throw new BloomError("CONFLICT", "Saved records cannot be changed here");
    rules.beforeWrite?.(r, (subject, uid) => all.has(JSON.stringify([subject, uid])));
    all.set(k, r); count++;
  }
  const saved = await keep(id, [...all.values()]);
  if (!saved) throw new BloomError("UNAVAILABLE", "This browser does not allow saving, or it is out of room. Nothing was added");
  changed(id);
  return { received: parts.length, changed: count, savedForLive: mode === "sample" };
}
export async function removeMine(id) { await keep(id, null); if (id === "01" && market) { await market.clear(); await clearExtra(); } changed(id); }
export const pricesChanged = () => changed("01"), changedOptions = () => { for (const f of listeners) f("options"); };

/** The index companies, banks, the watchlist and the indices: what a broker is asked about. */
export const followed = (more = []) => [...new Set([...["NSE:NIFTY BANK", "NSE:NIFTY 50", "BSE:SENSEX"], ...more, ...prefs.get(`${mode}.watchlist`, []), ...companies.groups.flatMap((g) => g.members)])].map((k) => companies.directory.resolve(k)).filter(Boolean).map((c) => ({ key: c.key, symbol: companies.renamed.get(c.key) ?? c.key.slice(4), isin: c.isin ?? null }));

/* ---- backup ---- */
/** Every list in this browser, as [list, key, value], for app/backup.js. */
const PRICE_STORES = ["days", "flows"];
const openMarketStore = () => new Promise((done) => { try { const q = indexedDB.open("bloom-market"); q.onupgradeneeded = () => q.transaction.abort(); q.onsuccess = () => done(q.result); q.onerror = () => done(null); } catch { done(null); } });
export async function allRows() {
  const out = Object.entries(await backup()).map(([id, rows]) => ["records", id, rows]), d = await openMarketStore(); if (!d) return out;
  for (const s of PRICE_STORES) for (const v of await settle(d.transaction(s).objectStore(s).getAll())) out.push([s, v.id, v]); d.close(); return out;
}
export async function restorePrices(rows) {
  const mine = rows.filter(([s, , v]) => PRICE_STORES.includes(s) && typeof v?.id === "string" && typeof v.date === "string" && (s !== "days" || Array.isArray(v.rows))); if (!mine.length) return true;
  const d = await openMarketStore(); if (!d) return false;
  const t = d.transaction(PRICE_STORES, "readwrite"), end = new Promise((done, fail) => { t.oncomplete = done; t.onerror = t.onabort = () => fail(t.error); }); for (const [s, , v] of mine) t.objectStore(s).put(v); await end; d.close(); return true;
}
export async function backup() { const out = {}; for (const f of FUNCTIONS) if (f.kind === "data") { const r = await kept(f.id); if (r.length) out[f.id] = r; } return out; }
export async function restore(all) {
  const ready = [];
  for (const [id, rows] of Object.entries(all ?? {})) { if (byId(id)?.kind !== "data" || !Array.isArray(rows)) continue; const { record } = await import(`../functions/${id}/index.js`); ready.push([id, rows.map((r) => record.parse(r))]); }
  for (const [id, rows] of ready) { await keep(id, rows); changed(id); }
}
export async function startData() { await Promise.all([loadCompanies(), loadExtra()]); if (mode === "live") { const look = async () => { freshen(); for (const id of await refreshCollected()) changed(id, false); }; setTimeout(look, 2500); setInterval(() => { if (!document.hidden) look(); }, 30 * 60000); } }
