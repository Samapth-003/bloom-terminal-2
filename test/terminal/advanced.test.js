import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pack as packFile, unpack as unpackFile } from "../../app/backup.js";
import { digest, shifts, unpack } from "../../app/options-math.js";
import { isOptions } from "../../app/options-files.js";
import { around, shocks, summary } from "../../app/shock-math.js";
import { testOne, testRule } from "../../app/tester-math.js";
import { SCREENS, FUNCTIONS } from "../../app/catalog.js";
import { angel, angelTime, Plain, readMaster, upstox } from "../../tools/brokers.mjs";
import { createLocal } from "../../tools/local.mjs";
import { check, deliver } from "../../tools/watch.mjs";

const days = (n, from = "2025-01-01") => { const o = []; for (let t = Date.parse(from); o.length < n; t += 86400000) if (![0, 6].includes(new Date(t).getUTCDay())) o.push(new Date(t).toISOString().slice(0, 10)); return o; };
const open = async (handler) => { const s = http.createServer(handler); await new Promise((ok) => s.listen(0, "127.0.0.1", ok)); return { s, port: s.address().port, url: `http://127.0.0.1:${s.address().port}`, close: () => new Promise((ok) => { s.closeAllConnections(); s.close(ok); }) }; };
const body = async (q) => { let b = ""; for await (const c of q) b += c; return b ? JSON.parse(b) : null; }, json = (s, o, code = 200) => { s.writeHead(code, { "content-type": "application/json" }); s.end(JSON.stringify(o)); };

test("the terminal's own screens have their own codes", () => { const all = [...SCREENS, ...FUNCTIONS].map((x) => x.code); assert.equal(new Set(all).size, all.length); });

test("a day of options is cut down without losing a contract", () => {
  const c = (kind, strike, openInterest, openInterestChange, more = {}) => ({ underlying: "NSE:BANKNIFTY", kind, ...(strike ? { strike } : {}), expiry: "2027-01-28", at: "2026-12-31T15:30:00+05:30", price: 100, openInterest, openInterestChange, volume: 5, spot: 52000, ...more });
  const list = [c("call", 52000, 100, 40), c("put", 52000, 300, -20), c("call", 53000, 500, 10), c("put", 51000, 400, 90), { ...c("future", 0, 1000, 100, { underlying: "NSE:SBIN", previousClose: 90 }) }], d = digest(list);
  assert.deepEqual([d.id, d.indices["NSE:BANKNIFTY"][0].putCall, d.indices["NSE:BANKNIFTY"][0].topCall, d.indices["NSE:BANKNIFTY"][0].topPut], ["2026-12-31 NSE", 1.1667, 53000, 51000]);
  assert.deepEqual([d.stocks["NSE:SBIN"].build, d.stocks["NSE:SBIN"].oiChangePct], ["New buying", 11.11]); assert.equal(unpack("NSE:BANKNIFTY", d.at, d.all["NSE:BANKNIFTY"]).length, 4);
  const s = shifts([{ strike: 1, call: { openInterestChange: 5 }, put: { openInterestChange: -7 } }]); assert.deepEqual([s.added[0].change, s.closed[0].change], [5, -7]);
});
test("options files are told apart from price files", () => {
  const head = "TradDt,BizDt,Sgmt,Src,FinInstrmTp,XpryDt\n"; assert.equal(isOptions(`${head}2026-12-31,2026-12-31,FO,NSE,IDO,2027-01-28`), true); assert.equal(isOptions(`${head}2026-12-31,2026-12-31,CM,NSE,STK,`), false); assert.equal(isOptions("a,b\n1,2"), false);
});
test("crude shocks are found once each, and shares are measured around them", () => {
  const d = days(60), brent = d.map((x, i) => [x, i < 30 ? 80 : 100]), list = shocks(brent, 8); assert.equal(list.length, 1); assert.equal(shocks(brent, -8).length, 0);
  const closes = d.map((x, i) => [x, i < 30 ? 200 : 190]), [one] = around(closes, list); assert.equal(one.during.toFixed(1), "-5.0"); const s = summary(closes, list); assert.deepEqual([s.events, s.fell ?? s.fall], [1, 1]);
  assert.equal(around(closes.slice(40), list).length, 0, "nothing is claimed for days without prices");
});
test("a rule buys at the next opening, and a day that touches both counts as the stop", () => {
  const bars = days(80).map((date, i) => { const p = i < 60 ? 100 : 110; return { date, open: p, high: p, low: p, close: p, volume: 1 }; }); bars[62] = { ...bars[62], high: 200, low: 50 };
  const [t] = testOne(bars, { entry: { type: "above", n: 20 }, exit: { stop: 5, target: 10, days: 10 }, cost: 0.35 }).trades ?? testOne(bars, { entry: { type: "above", n: 20 }, exit: { stop: 5, target: 10, days: 10 }, cost: 0.35 });
  assert.equal(t.bought, bars[61].date); assert.equal(t.paid, 110); assert.equal(t.why, "stop"); assert.equal(t.net.toFixed(2), "-5.35");
  const r = testRule(new Map([["NSE:X", bars]]), { entry: { type: "above", n: 20 }, exit: { stop: 5, target: 10, days: 10 }, cost: 0.35 }); assert.equal(r.verdict, "few");
});
test("a backup comes back whole, and a cut one is refused", async () => {
  const rows = [["settings", "lang", "hi"], ["history", "NSE:X", { name: "t", rows: [["2026-12-31", 1, 2, 1, 2, 3]] }]], f = await packFile({ version: "1" }, rows); assert.deepEqual((await unpackFile(f)).rows, rows);
  await assert.rejects(unpackFile(f.slice(0, f.size - 12))); await assert.rejects(unpackFile(new Blob(["hello"])));
});

test("Upstox prices, history and refusals", async () => {
  const m = await open((q, s) => { const u = new URL(q.url, "http://x"); if (q.headers.authorization !== "Bearer good") return json(s, { status: "error" }, 401);
    if (u.pathname.startsWith("/v3/market")) { assert.ok(u.searchParams.get("instrument_key").includes("NSE_EQ|INE062A01020")); return json(s, { status: "success", data: { "NSE_EQ:SBIN": { instrument_token: "NSE_EQ|INE062A01020", last_price: 800, last_trade_time: "1798710000000", ohlc: { open: 790, high: 805, low: 788 }, prev_close_price: 795, volume: 9 }, odd: { last_price: 0 } } }); }
    json(s, { status: "success", data: { candles: [["2026-12-31T00:00:00+05:30", 2, 3, 1, 2, 9, 0], ["2026-12-30T00:00:00+05:30", 1, 2, 1, 2, 9, 0], ["2026-12-29T00:00:00+05:30", 0, 0, 0, 0, 0, 0]] } }); });
  const b = upstox({ token: "good" }, { base: m.url }), item = { key: "NSE:SBIN", symbol: "SBIN", isin: "INE062A01020" }, [q] = await b.quotes([item]); assert.deepEqual([q.key, q.price, q.previousClose, q.at], ["NSE:SBIN", 800, 795, 1798710000000]);
  assert.deepEqual((await b.history(item, "2026-12-01", "2026-12-31")).map((r) => r[0]), ["2026-12-30", "2026-12-31"]); await assert.rejects(upstox({ token: "bad" }, { base: m.url }).quotes([item]), /did not accept/); await m.close();
});
test("Angel One signs in, finds its own numbers and keeps the session in memory", async () => {
  assert.equal(angelTime("31-Dec-2026 15:29:59"), Date.parse("2026-12-31T15:29:59+05:30")); assert.equal(angelTime("x"), null); assert.throws(() => readMaster({}), Plain);
  const seen = [], m = await open(async (q, s) => { const b = await body(q); seen.push(q.url);
    if (q.url === "/master") return json(s, [{ exch_seg: "NSE", symbol: "SBIN-EQ", token: "3045" }, { exch_seg: "NSE", symbol: "Nifty Bank", token: "9", instrumenttype: "AMXIDX" }, { exch_seg: "NFO", name: "BANKNIFTY", instrumenttype: "OPTIDX", expiry: "28JAN2099", strike: "5200000.000000", symbol: "BANKNIFTY28JAN9952000CE", token: "77" }]);
    if (q.url.includes("login")) return b.totp === "123456" ? json(s, { status: true, data: { jwtToken: "j" } }) : json(s, { status: false, message: "Invalid totp", errorcode: "AB1050" });
    assert.equal(q.headers.authorization, "Bearer j"); if (q.url.includes("quote")) return json(s, { status: true, data: { fetched: Object.entries(b.exchangeTokens).flatMap(([exchange, l]) => l.map((symbolToken) => ({ exchange, symbolToken, ltp: symbolToken === "9" ? 52000 : 800, close: 790, opnInterest: 30, exchTradeTime: "31-Dec-2026 15:29:59" }))) } }); json(s, { status: true, data: [["2026-12-31T00:00:00+05:30", 1, 2, 1, 2, 9]] }); });
  const b = angel({ apiKey: "k", clientCode: "A1" }, { base: m.url, master: `${m.url}/master`, pause: 1 }), item = { key: "NSE:SBIN", symbol: "SBIN" };
  await assert.rejects(b.quotes([item]), /Sign in/); await assert.rejects(b.signIn("1111", "000000"), /Invalid totp/); await b.signIn("1111", "123456"); assert.equal(b.signedIn(), true);
  assert.equal((await b.quotes([item]))[0].price, 800); assert.equal((await b.history(item, "2026-12-01", "2026-12-31")).length, 1); const c = await b.chain("NSE:BANKNIFTY"); assert.deepEqual([c.contracts[0].strike, c.contracts[0].spot, c.contracts[0].openInterest], [52000, 52000, 30]);
  assert.ok(!seen.some((u) => /order/i.test(u))); await m.close();
});
test("nothing in the broker code can place an order", () => assert.doesNotMatch(readFileSync(new URL("../../tools/brokers.mjs", import.meta.url), "utf8"), /placeOrder|\/order\//i));

test("this computer's part: who may use it, pairing, and where keys go", async () => {
  const folder = join(mkdtempSync(join(tmpdir(), "bloom-")), "home"), sent = []; let code = null;
  const tg = await open(async (q, s) => { const b = await body(q); if (q.url.endsWith("getMe")) return json(s, { ok: true, result: { username: "b_bot" } }); if (q.url.endsWith("getUpdates")) return json(s, { ok: true, result: [{ message: { chat: { type: "private", id: 99 }, text: "/start wrong" } }, ...(code ? [{ message: { chat: { type: "private", id: 7 }, text: `/start ${code}` } }] : [])] }); sent.push(b); json(s, { ok: true, result: {} }); });
  let local; const me = await open((q, s) => local.handle(q, s)); local = createLocal({ port: me.port, root: new URL("../../", import.meta.url).pathname, folder, telegramBase: tg.url, readWorld: async () => ({ news: [], crude: [] }), log() {} });
  const ask = async (path, b, headers = { "x-bloom": "1" }) => { const r = await fetch(`${me.url}/local/${path}`, { method: "POST", headers, body: JSON.stringify(b ?? {}) }); return { code: r.status, ...(await r.json()) }; };
  assert.equal((await ask("status", {}, {})).code, 403); assert.equal((await ask("status", {}, { "x-bloom": "1", origin: "https://samapth-003.github.io" })).code, 403);
  const foreign = await new Promise((ok) => { const q = http.request({ port: me.port, host: "127.0.0.1", method: "POST", path: "/local/status", headers: { "x-bloom": "1", host: "evil.example" } }, (r) => { r.resume(); ok(r.statusCode); }); q.end("{}"); }); assert.equal(foreign, 403, "another site's name pointed at this computer");
  const token = "123456789:AbCdefghijklmnopqrstuvwxyz", s = await ask("telegram/start", { token }); assert.match(s.link, /^https:\/\/t\.me\/b_bot\?start=\w+$/); assert.equal((await ask("telegram/finish")).code, 400, "a stranger's message does not pair"); code = s.link.split("=")[1];
  const done = await ask("telegram/finish"); assert.equal(done.telegram.set, true); assert.equal(sent[0].chat_id, 7); assert.ok(!JSON.stringify(done).includes(token)); assert.ok(existsSync(join(folder, "keys.json"))); if (process.platform !== "win32") assert.equal(statSync(join(folder, "keys.json")).mode & 0o77, 0);
  assert.match((await ask("quotes", { items: [] })).error, /Connect a broker/); await ask("telegram/remove"); assert.ok(!readFileSync(join(folder, "keys.json"), "utf8").includes(token)); local.stop(); await me.close(); await tg.close();
});
test("alerts: nothing old is sent at first, then each once, and unsent ones wait", async () => {
  const q = (price, at) => ({ uid: at, instrument: "NSE:SBIN", at, span: "day", quality: "live", source: { name: "t" }, price, open: price, high: price, low: price }), rules = [{ id: "r1", type: "price", enabled: true, instruments: ["NSE:SBIN"], conditions: [{ is: "price_above", value: 100 }] }], mine = {}, own = { rules, quotes: [], instruments: [{ key: "NSE:SBIN", name: "State Bank" }] }, step = (p, t) => check(own, mine, { quotes: [q(p, t)] }, Date.parse(t)).length;
  assert.deepEqual([step(95, "2026-12-17T10:00:00+05:30"), step(101, "2026-12-17T10:01:00+05:30"), step(102, "2026-12-17T10:02:00+05:30")], [0, 1, 0]);
  const memory = {};
  const brent = (last) => days(12, "2026-12-01").map((d, i, l) => ({ instrument: "FX:XBRUSD", at: `${d}T00:00:00Z`, price: i === l.length - 1 ? last : 80 })), job = { rules: [], world: { settings: {} } };
  assert.deepEqual(check(job, memory, { crude: brent(80), news: [] }, Date.parse("2026-12-17T10:00:00Z")), []); const now = check(job, memory, { crude: brent(100), news: [] }, Date.parse("2026-12-17T11:00:00Z")); assert.ok(now.length >= 1, "a 25% jump in crude"); assert.deepEqual(check(job, memory, { crude: brent(100), news: [] }, Date.parse("2026-12-17T12:00:00Z")), []);
  memory.queue = now; await assert.rejects(deliver(memory, async () => { throw new Error("down"); }, null)); assert.equal(memory.queue.length, now.length); const out = []; assert.equal(await deliver(memory, async (t) => out.push(t), null), now.length); assert.equal(memory.queue.length, 0);
});
