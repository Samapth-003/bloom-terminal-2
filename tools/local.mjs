/**
 * The part of the terminal that runs only on the person's own computer: broker prices and Telegram.
 * Keys are kept in the person's home folder, outside this folder and outside every backup. They are never sent to the browser or written to the screen.
 * Only a page opened at http://localhost on this same computer can use it. Phones on the Wi-Fi and other websites are refused.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createTranslator } from "../app/i18n-core.js";
import { angel, Plain, upstox } from "./brokers.mjs";
import { check, deliver, open, world } from "./watch.mjs";

export function createLocal({ port, root, folder = process.env.BLOOM_HOME ?? join(homedir(), ".bloom-terminal"), telegramBase = process.env.BLOOM_TELEGRAM_API ?? "https://api.telegram.org", upstoxBase = process.env.BLOOM_UPSTOX_API, angelBase = process.env.BLOOM_ANGEL_API, angelMaster = process.env.BLOOM_ANGEL_MASTER, readWorld = world, log = console.log } = {}) {
  const load = (name) => { try { return existsSync(join(folder, name)) ? JSON.parse(readFileSync(join(folder, name), "utf8")) : {}; } catch { return {}; } };
  const keys = load("keys.json"), job = load("watch.json"), memory = load("memory.json");
  const save = async (name, value) => { await mkdir(folder, { recursive: true, mode: 0o700 }); const f = join(folder, name); await writeFile(`${f}.tmp`, JSON.stringify(value), { mode: 0o600 }); await rename(`${f}.tmp`, f); };
  const make = (b) => (!b ? null : b.kind === "upstox" ? upstox(b, upstoxBase ? { base: upstoxBase } : {}) : angel(b, { ...(angelBase ? { base: angelBase, pause: 20 } : {}), ...(angelMaster ? { master: angelMaster } : {}) }));
  let broker = make(keys.broker), pairing = null, lastSent = memory.lastSent ?? null, trouble = null, feed = { at: 0 };

  async function telegram(method, body, token = keys.telegram?.token) {
    let r; try { r = await fetch(`${telegramBase}/bot${token}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(20000) }); } catch { throw new Plain("Telegram could not be reached. Check the internet connection"); }
    const b = await r.json().catch(() => null); if (b?.ok) return b.result;
    if (r.status === 401 || r.status === 404) throw new Plain("Telegram did not accept this token. Copy it again from BotFather");
    if (r.status === 403) throw new Plain("The bot cannot write to you. Open it in Telegram and press Start");
    throw new Plain("Telegram did not accept the request. Try again in a minute");
  }
  const say = (text) => telegram("sendMessage", { chat_id: keys.telegram.chat, text });
  const status = () => ({ on: true, telegram: { set: Boolean(keys.telegram?.chat), bot: keys.telegram?.bot ?? null, lastSent, waiting: memory.queue?.length ?? 0, trouble, rules: job.rules?.length ?? 0 }, broker: { kind: keys.broker?.kind ?? null, name: broker?.name ?? null, ready: Boolean(broker) && (!broker.daily || broker.signedIn()), daily: Boolean(broker?.daily), open: open() } });
  const needBroker = () => { if (!broker) throw new Plain("Connect a broker first, in Settings"); return broker; };
  const items = (list) => { if (!Array.isArray(list) || list.length > 600) throw new Plain("Ask for at most 600 companies at a time"); return list.map((i) => ({ key: String(i.key), symbol: String(i.symbol ?? ""), isin: /^[A-Z0-9]{12}$/.test(i.isin ?? "") ? i.isin : null })); };
  const isDay = (d) => /^\d{4}-\d\d-\d\d$/.test(d ?? "");
  const actions = {
    status: async () => status(),
    "telegram/start": async ({ token }) => { token = String(token ?? "").trim(); if (!/^\d+:[\w-]{20,}$/.test(token)) throw new Plain("A Telegram token looks like 123456789:AbC… Copy the whole line from BotFather"); const me = await telegram("getMe", {}, token); pairing = { token, bot: me.username, code: randomBytes(6).toString("hex") }; return { bot: me.username, link: `https://t.me/${me.username}?start=${pairing.code}` }; },
    "telegram/finish": async () => {
      if (!pairing) throw new Plain("Add the token first");
      const list = await telegram("getUpdates", { limit: 100, allowed_updates: ["message"] }, pairing.token), chat = list.findLast((u) => u.message?.chat?.type === "private" && u.message.text?.trim() === `/start ${pairing.code}`)?.message.chat.id;
      if (!chat) throw new Plain("Nothing has arrived from you yet. Open the link, press Start in Telegram, then try again");
      keys.telegram = { token: pairing.token, bot: pairing.bot, chat }; pairing = null; trouble = null; await save("keys.json", keys); await say("Bloom Terminal 2.0 is connected. New alerts will arrive here while the terminal's black window is open on your computer."); return status();
    },
    "telegram/test": async () => { if (!keys.telegram) throw new Plain("Connect Telegram first"); await say("Test message from Bloom Terminal 2.0."); return status(); },
    "telegram/remove": async () => { delete keys.telegram; memory.queue = []; await save("keys.json", keys); await save("memory.json", memory); return status(); },
    "broker/upstox": async ({ token }) => { token = String(token ?? "").trim(); if (token.length < 30) throw new Plain("Paste the whole token"); const made = make({ kind: "upstox", token }); await made.quotes([{ key: "NSE:NIFTY 50", symbol: "NIFTY 50" }]); keys.broker = { kind: "upstox", token }; broker = made; await save("keys.json", keys); return status(); },
    "broker/angel": async ({ apiKey, clientCode }) => { apiKey = String(apiKey ?? "").trim(); clientCode = String(clientCode ?? "").trim().toUpperCase(); if (!/^[\w-]{4,64}$/.test(apiKey) || !/^\w{3,20}$/.test(clientCode)) throw new Plain("Enter your API key and client code"); keys.broker = { kind: "angel", apiKey, clientCode }; broker = make(keys.broker); await save("keys.json", keys); return status(); },
    // The PIN and the six-digit code are used once and not kept.
    "broker/signin": async ({ pin, code }) => { const b = needBroker(); if (!b.signIn) throw new Plain("This broker does not need a daily sign-in"); if (!/^\d{4,6}$/.test(pin ?? "") || !/^\d{6}$/.test(code ?? "")) throw new Plain("Enter your PIN and the six-digit code from your authenticator app"); await b.signIn(pin, code); return status(); },
    "broker/remove": async () => { delete keys.broker; broker = null; await save("keys.json", keys); return status(); },
    quotes: async ({ items: list }) => ({ name: needBroker().name, rows: await broker.quotes(items(list)) }),
    history: async ({ item, from, to }) => { if (!isDay(from) || !isDay(to) || from > to) throw new Plain("Choose a start and an end date"); return { name: needBroker().name, rows: await broker.history(items([item])[0], from, to) }; },
    chain: async ({ index, expiry }) => ({ name: needBroker().name, ...(await broker.chain(String(index), isDay(expiry) ? expiry : null)) }),
    watch: async (next) => { for (const k of Object.keys(job)) delete job[k]; Object.assign(job, next); await save("watch.json", job); setImmediate(round); return status(); },
  };

  let busy = false;
  async function round(now = Date.now()) {
    if (busy || !keys.telegram?.chat || !(job.rules?.length || job.world)) return; busy = true;
    try {
      if (now - feed.at > 30 * 60000) try { feed = { at: now, ...(await readWorld()) }; } catch { feed = { ...feed, at: now - 25 * 60000 }; }
      let quotes = null; const b = broker;
      if (b && (!b.daily || b.signedIn()) && open(now) && job.items?.length) try { quotes = (await b.quotes(job.items.slice(0, 200))).map((q) => record(q, b.name)); } catch { /* the newest prices from the browser are used */ }
      const fresh = check(job, memory, { quotes, news: feed.news, crude: feed.crude }, now); memory.queue = [...(memory.queue ?? []), ...fresh];
      if (job.lang === "hi" && !round.tr) round.tr = createTranslator(Object.assign({}, ...JSON.parse(readFileSync(join(root, "app/words/index.json"), "utf8")).map((f) => JSON.parse(readFileSync(join(root, "app", f), "utf8")))));
      try { if (await deliver(memory, say, job.quiet, job.lang === "hi" ? round.tr : undefined, now)) lastSent = memory.lastSent = new Date(now).toISOString(); trouble = null; } catch (e) { trouble = e instanceof Plain ? e.message : "A message could not be sent"; }
      await save("memory.json", memory);
    } catch (e) { trouble = "The last check did not finish"; log(`Alerts: ${e.message}`); } finally { busy = false; }
  }
  const timer = setInterval(round, 60000); timer.unref?.();

  const allowed = (req) => {
    const from = (req.socket.remoteAddress ?? "").replace("::ffff:", ""), hosts = [`localhost:${port}`, `127.0.0.1:${port}`], origin = req.headers.origin;
    return ["127.0.0.1", "::1"].includes(from) && hosts.includes(req.headers.host) && (!origin || hosts.some((h) => origin === `http://${h}`)) && req.headers["x-bloom"] === "1";
  };
  async function handle(req, res) {
    const answer = (code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }); res.end(JSON.stringify(body)); };
    if (!allowed(req)) return answer(403, { error: "This works only in the terminal opened at localhost on this computer" });
    const act = actions[new URL(req.url, "http://local").pathname.slice("/local/".length)]; if (!act || req.method !== "POST") return answer(404, { error: "Not found" });
    try {
      const parts = []; let size = 0; for await (const c of req) { if ((size += c.length) > 40e6) throw new Plain("That is too much at once"); parts.push(c); }
      let body; try { body = parts.length ? JSON.parse(Buffer.concat(parts).toString("utf8")) : {}; } catch { throw new Plain("The request could not be read"); }
      answer(200, await act(body && typeof body === "object" ? body : {}));
    } catch (e) { if (!(e instanceof Plain)) log(`Problem: ${e.message}`); answer(e instanceof Plain ? 400 : 500, { error: e instanceof Plain ? e.message : "Something went wrong on this computer. Try again" }); }
  }
  return { handle, round, stop: () => clearInterval(timer) };
}
/** A broker's quote in the form every Bloom function reads. */
export const record = (q, name) => { const at = new Date(q.at).toISOString(), d = new Date(q.at + 19800000).toISOString().slice(0, 10), o = q.open ?? q.price; return { uid: `live-${d}`, instrument: q.key, at, source: { name: `${name}, your own account` }, quality: "live", span: "day", price: q.price, open: o, high: Math.max(q.high ?? q.price, q.price, o), low: Math.min(q.low ?? q.price, q.price, o), ...(q.previousClose ? { previousClose: q.previousClose } : {}), ...(q.volume !== null && q.volume !== undefined ? { volume: q.volume } : {}) }; };
