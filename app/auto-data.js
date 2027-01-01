/**
 * Figures the collector brings in by itself (tools/collect, several times a day). Nothing here comes from a stock exchange.
 * The copy in the repository is the newest. The one that came with the terminal is used offline.
 */
import * as M from "./auto-math.js";
import { istDate } from "../shared/bloom-core.js";

const NEWEST = "https://raw.githubusercontent.com/Samapth-003/bloom-terminal-2/main/data/auto/", HERE = new URL("../data/auto/", import.meta.url), held = new Map();
const read = async (base, f, options) => { const r = await fetch(new URL(f, base), options); if (!r.ok) throw new Error(f); return r.json(); };
const fetchNew = (f) => read(NEWEST, f, { cache: "no-cache", signal: AbortSignal.timeout(20000) });
/** Newer files are kept on the device, so the next start has them at once, also offline. Not every browser address allows it. */
const SHELF = "bloom-collected", shelf = async () => (globalThis.caches ? caches.open(SHELF).catch(() => null) : null);
const stored = async (f) => { const r = await (await shelf())?.match(NEWEST + f); return r ? r.json() : null; };
const store = async (f, v) => { try { await (await shelf())?.put(NEWEST + f, new Response(JSON.stringify(v), { headers: { "Content-Type": "application/json" } })); } catch { /* no room: it is fetched again next time */ } };
/** True when the kept copies are newer than the ones that came with the terminal. */
let fromShelf = null; const useShelf = () => (fromShelf ??= (async () => { try { const [a, b] = await Promise.all([stored("status.json"), read(HERE, "status.json").catch(() => null)]); return Boolean(a && a.checkedAt > (b?.checkedAt ?? "")); } catch { return false; } })());
const first = async (f) => ((await useShelf()) && (await stored(f).catch(() => null))) || read(HERE, f);
/** One collected file, or `fallback` when it cannot be read. */
export function collected(f, fallback = null) { if (!held.has(f)) held.set(f, first(f).catch(() => { held.delete(f); return fallback; })); return held.get(f); }
const FEEDS = { bonds: ["12", "09"], bills: ["12", "09"], states: ["12"], weekly: ["09"], economy: ["09"], currencies: ["14", "15"], commodities: ["15"], news: ["02"], events: ["17"] };
const FILE = { bonds: "bonds.json", bills: "bonds.json", states: "bonds.json", weekly: "economy.json", economy: "economy.json", currencies: "currencies.json", commodities: "commodities.json", news: "news.json", events: "events.json" };
export const collectedStatus = () => collected("status.json", { sources: {} });
/** Looks for newer figures. Returns the functions whose figures changed. */
export async function refreshCollected() {
  try {
    const now = await collectedStatus(), next = await fetchNew("status.json"); if (!(next.checkedAt > (now.checkedAt ?? ""))) return [];
    const ids = Object.keys(FILE).filter((k) => next.sources[k]?.goodAt && next.sources[k].goodAt !== now.sources?.[k]?.goodAt), files = [...new Set(ids.map((k) => FILE[k]))];
    const got = await Promise.all(files.map(async (f) => [f, await fetchNew(f)])); for (const [f, v] of [...got, ["status.json", next]]) { held.set(f, Promise.resolve(v)); await store(f, v); }
    return [...new Set(ids.flatMap((k) => FEEDS[k]))];
  } catch { return []; } // offline: what is here stays
}
/** Collected records of a data function. */
export async function collectedRecords(id) {
  if (id === "02") return collected("news.json", []);
  if (id === "17") return collected("events.json", []);
  if (id === "09") { const [e, b, s] = await Promise.all([collected("economy.json"), collected("bonds.json"), collectedStatus()]); return M.economyRecords(e, b, s.sources?.bonds?.goodAt ?? s.checkedAt ?? new Date().toISOString()); }
  return [];
}
/** Collected lists for an analysis tool. `rows` are the prices it already has; an Indian exchange price the person added always wins. */
export async function collectedInput(id, name, rows = []) {
  const today = istDate(new Date().toISOString());
  if (id === "12" && name === "bonds") return M.bondList(await collected("bonds.json", {}), today);
  if (id === "14" && name === "quotes") { const auto = M.rateQuotes(await collected("currencies.json", {})), own = rows.filter((r) => r.source?.name !== "US Federal Reserve, H.10"), has = new Set(own.map((r) => r.instrument)); return [...own, ...auto.filter((r) => !has.has(r.instrument))]; }
  if (id === "15" && name === "quotes") { const own = new Set(rows.filter((r) => /^MCX:/.test(r.instrument)).map((r) => r.instrument.slice(4).replace(/(\d{2}[A-Z]{3}(FUT)?|FUT)$/, ""))), auto = M.commodityQuotes(await collected("commodities.json", {}), await collected("currencies.json", {}), today); return [...rows, ...auto.filter((r) => !own.has(r.instrument.slice(6)))]; }
  return rows;
}
/** What to say above a function about where its figures come from. */
export async function origin(id) {
  const s = (await collectedStatus()).sources ?? {}, line = { "02": ["news"], "09": ["economy", "weekly"], "12": ["bonds", "bills", "states"], "14": ["currencies"], "15": ["commodities"], "17": ["events"] }[id];
  return line ? line.map((k) => ({ id: k, ...s[k] })).filter((x) => x.goodAt) : [];
}
