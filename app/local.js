/** Talks to the part of the terminal that runs on the person's own computer: broker prices and Telegram. Absent on the public page and on phones. */
import { BloomError } from "../shared/bloom-core.js";
import { newestExpected } from "./days.js";
import * as data from "./data.js";
import { history, keepExtra } from "./extra.js";
import { chosen } from "./host.js";
import { getLang } from "./i18n.js";
import { mode, prefs } from "./prefs.js";
import { likelySplits, splits } from "./splits.js";

const home = ["localhost", "127.0.0.1"].includes(location.hostname);
/** What is connected. null where this computer's part is not running. */
export let local = null;
const hearers = new Set();
export const onLocal = (fn) => { hearers.add(fn); return () => hearers.delete(fn); };
function now(status) { local = status; for (const f of hearers) f(); return status; }
export async function ask(path, body = {}) {
  let r; try { r = await fetch(`/local/${path}`, { method: "POST", headers: { "content-type": "application/json", "x-bloom": "1" }, body: JSON.stringify(body) }); } catch { throw new BloomError("UNAVAILABLE", "The terminal's black window is closed on this computer. Start it again"); }
  const b = await r.json().catch(() => null); if (!r.ok || !b) throw new BloomError("UNAVAILABLE", b?.error ?? "The terminal's black window did not answer");
  return b.on ? now(b) : b;
}
/* ---- newest prices ---- */
const at = (q) => new Date(q.at).toISOString(), indiaDay = (ms) => new Date(ms + 19800000).toISOString().slice(0, 10);
const asRecord = (q, name) => { const open = q.open ?? q.price; return { uid: `live-${indiaDay(q.at)}`, instrument: q.key, at: at(q), source: { name: `${name}, your own account` }, quality: "live", span: "day", price: q.price, open, high: Math.max(q.high ?? q.price, q.price, open), low: Math.min(q.low ?? q.price, q.price, open), ...(q.previousClose ? { previousClose: q.previousClose } : {}), ...(q.volume === null || q.volume === undefined ? {} : { volume: q.volume }) }; };
export let liveTrouble = null;
let begun = false, pulling = false;
export async function pull(force = false) {
  if (pulling || mode !== "live" || !local?.broker.ready || (!force && begun && (document.hidden || !local.broker.open))) return; pulling = true;
  try { const r = await ask("quotes", { items: data.followed([chosen()].filter(Boolean)).slice(0, 600) }); begun = true; liveTrouble = null; data.setLive(r.rows.map((q) => asRecord(q, r.name))); } catch (e) { liveTrouble = e.message; await ask("status").catch(() => {}); } finally { pulling = false; }
}
/* ---- price history ---- */
const back = (day, n) => new Date(Date.parse(day) - n * 86400000).toISOString().slice(0, 10), same = (a, b) => Math.abs(a / b - 1) < 0.002;
/** A broker may already have corrected a split the person confirmed here. Correcting twice would be wrong, so that answer is dropped. */
function settleSplits(key, rows) {
  const mine = splits.of(key); if (!mine.length) return; const jumps = new Set(likelySplits(rows.map(([d, open, , , price]) => ({ instrument: key, at: `${d}T15:30:00+05:30`, span: "day", open, price }))).map((s) => s.date));
  const done = mine.filter((s) => s.old !== s.new && rows[0][0] < s.date && rows.at(-1)[0] >= s.date && !jumps.has(s.date)); if (done.length) splits.save(splits.all().filter((s) => !done.includes(s)));
}
export let filling = null;
/** Daily prices of every followed company. `years` starts afresh; without it only the newest days are added. */
export async function fillHistory(years = null, step = () => {}) {
  if (filling) return filling; const to = newestExpected();
  return (filling = (async () => {
    const items = data.followed([chosen()].filter(Boolean)), held = history(), ready = []; let done = 0, got = 0, failed = 0;
    for (const item of items) {
      const old = held.get(item.key); step(++done, items.length);
      if (!years && (!old || old.rows.at(-1)?.[0] >= to)) continue;
      const from = years ? back(to, Math.round(years * 365.25)) : back(old.rows.at(-1)[0], 12);
      try {
        let { name, rows } = await ask("history", { item, from, to }); if (!rows.length) continue;
        if (!years) { const before = new Map(old.rows.map((r) => [r[0], r[4]])), shared = rows.filter((r) => before.has(r[0])); if (!shared.length || !shared.every((r) => same(before.get(r[0]), r[4]))) ({ name, rows } = await ask("history", { item, from: old.rows[0][0], to })); else rows = [...old.rows.filter((r) => r[0] < rows[0][0]), ...rows]; }
        settleSplits(item.key, rows); ready.push([item.key, { name, rows }]); got++; failed = 0;
      } catch (e) { if (++failed >= 3) { if (ready.length) await keepExtra("history", ready); data.pricesChanged(); throw e; } }
    }
    const saved = await keepExtra("history", ready); if (ready.length) data.pricesChanged(); return { got, saved };
  })().finally(() => { filling = null; }));
}
/* ---- alerts while the browser is closed ---- */
let handed = "";
export async function handOver() {
  if (mode !== "live" || !local?.telegram.set) return;
  const own = prefs.get("live.21.alerts.own", {}), rules = (own.rules ?? []).filter((r) => r.enabled !== false), names = new Set(rules.flatMap((r) => r.instruments ?? [])), wide = rules.some((r) => r.type === "price" && !r.instruments?.length), items = data.followed().filter((i) => wide || names.has(i.key)), keys = [...new Set([...items.map((i) => i.key), ...names])];
  const quotes = keys.length ? (await data.prices({ instruments: keys })).filter((r) => r.quality !== "live") : [], since = [...new Set(quotes.map((r) => r.at.slice(0, 10)))].sort().reverse()[24] ?? "";
  const job = { rules, quiet: prefs.get("live.21.alerts.settings", {}).quiet ?? null, lang: getLang(), items: keys.map((k) => data.companies.directory.resolve(k)).filter(Boolean).map((c) => ({ key: c.key, symbol: data.companies.renamed.get(c.key) ?? c.key.slice(4), isin: c.isin })), quotes: quotes.filter((r) => r.at.slice(0, 10) >= since), events: (await data.records("17")).slice(0, 5000), news: [], instruments: keys.map((k) => ({ key: k, name: data.companies.directory.resolve(k)?.name ?? k })), world: { settings: prefs.get("live.24.alerts", {}) } };
  const text = JSON.stringify(job); if (text === handed) return; await ask("watch", job); handed = text;
}
export async function startLocal() {
  if (!home) return; try { await ask("status"); } catch { return; }
  if (mode !== "live") return;
  const again = () => ask("status").then(() => pull()).catch(() => now(null)); let was = false;
  const look = () => { const ready = Boolean(local?.broker.ready); if (ready && !was) { pull(true); if (history().size) fillHistory().catch(() => {}); } was = ready; }; onLocal(look); look();
  setInterval(() => pull(), 15000); setInterval(again, 60000); setInterval(() => handOver().catch(() => {}), 60000); setTimeout(() => handOver().catch(() => {}), 8000);
  document.addEventListener("visibilitychange", () => { if (document.hidden) handOver().catch(() => {}); else pull(); });
}
