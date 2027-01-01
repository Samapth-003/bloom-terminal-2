/**
 * Watches the person's alert rules while the browser is closed, and sends new ones to their Telegram.
 * The browser hands over the rules and its newest prices. Crude oil and war news are read from the public Bloom page every half hour.
 */
import { inQuietHours, run } from "../functions/21/index.js";
import { alerts as worldAlerts } from "../functions/24/index.js";
import { marketStatus } from "../shared/bloom-core.js";

const PUBLIC = "https://samapth-003.github.io/bloom-world-events/src/data/";
const pairs = (rows, key) => rows.filter((r) => r.instrument === key).map((r) => [r.at.slice(0, 10), r.price]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).filter((p, i, l) => !i || p[0] !== l[i - 1][0]);
/** The text of one message. Plain text, so nothing in a headline can change how it looks. */
export const message = (r, tr = (x) => x) => [r.urgent ? `❗ ${tr(r.title)}` : tr(r.title), r.message && tr(r.message), [r.source, r.at && new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(new Date(r.at))].filter(Boolean).join(" · "), r.url].filter(Boolean).join("\n").slice(0, 4000);

/** One check. Changes `memory` and returns the new alerts. Pure but for the clock it is given. */
export function check(job, memory, { quotes = null, news = null, crude = null }, now = Date.now()) {
  const found = [], first = !memory.begun;
  if (job.rules?.length) {
    const live = new Set((quotes ?? []).map((q) => `${q.instrument} ${q.at.slice(0, 10)}`)), prices = [...(job.quotes ?? []).filter((q) => !live.has(`${q.instrument} ${q.at.slice(0, 10)}`)), ...(quotes ?? [])];
    const r = run({ rules: job.rules, quotes: prices, news: [...(news ?? []), ...(job.news ?? [])], events: job.events ?? [], instruments: job.instruments ?? [], state: memory.state ?? {}, seen: memory.seen ?? [], now: new Date(now).toISOString() });
    memory.state = r.state; memory.seen = r.seen.slice(-20000); found.push(...r.records.toReversed());
  }
  if (job.world && crude) {
    const brent = pairs(crude, "FX:XBRUSD"), told = new Set(memory.told ?? []);
    if (brent.length > 6) for (const a of worldAlerts({ brent, rupee: pairs(crude, "FX:USDINR"), news: news ?? [], settings: job.world.settings ?? {} })) if (!told.has(a.id)) { told.add(a.id); found.push({ title: a.title, message: a.detail, at: a.date?.length > 10 ? a.date : null, url: a.url, urgent: false }); }
    memory.told = [...told].slice(-500);
  }
  // What is already true when watching starts is not news.
  memory.begun = true; if (first) return [];
  return found;
}
/** Sends what waits. Keeps what could not be sent, and what quiet hours hold back. */
export async function deliver(memory, send, quiet, tr, now = Date.now()) {
  const hush = inQuietHours(now, quiet), left = []; let down = null, sent = 0;
  for (const r of memory.queue ?? []) { if (down || (hush && !r.urgent)) { left.push(r); continue; } try { await send(message(r, tr)); sent++; } catch (e) { down = e; left.push(r); } }
  memory.queue = left.slice(-200); if (down) throw down; return sent;
}
export const open = (now = Date.now()) => marketStatus(now, "equity").open === true;
export async function world() {
  const get = async (f) => { const r = await fetch(PUBLIC + f, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(f); return r.json(); };
  return { news: await get("news.json"), crude: await get("crude.json") };
}
