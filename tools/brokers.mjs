/**
 * Live prices through the person's own broker account. Reading only: nothing here can place, change or cancel an order.
 * Both brokers allow these prices for the account holder's own use. They must not be shown to anyone else.
 * Each broker gives: quotes(items), history(item, from, to) and chain(index, expiry). An item is { key, symbol, isin, kind }.
 */
export class Plain extends Error {}
const DAY = 86400000, MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
const INDICES = {
  "NSE:NIFTY 50": { upstox: "NSE_INDEX|Nifty 50", angel: ["NSE", "nifty 50"] }, "NSE:NIFTY BANK": { upstox: "NSE_INDEX|Nifty Bank", angel: ["NSE", "nifty bank"] }, "BSE:SENSEX": { upstox: "BSE_INDEX|SENSEX", angel: ["BSE", "sensex"] },
};
export const UNDERLYING = { "NSE:BANKNIFTY": ["NSE:NIFTY BANK", "BANKNIFTY", "NFO"], "NSE:NIFTY": ["NSE:NIFTY 50", "NIFTY", "NFO"], "BSE:SENSEX": ["BSE:SENSEX", "SENSEX", "BFO"] };
const day = (ms) => new Date(ms + 19800000).toISOString().slice(0, 10), positive = (v) => (Number(v) > 0 ? Number(v) : null);

async function ask(name, url, options = {}) {
  let r; try { r = await fetch(url, { ...options, signal: AbortSignal.timeout(20000) }); } catch { throw new Plain(`${name} could not be reached. Check the internet connection`); }
  let body = null; try { body = JSON.parse(await r.text()); } catch { /* handled below */ }
  return { status: r.status, body };
}
const candles = (list) => (Array.isArray(list) ? list : []).map((c) => [String(c[0]).slice(0, 10), ...c.slice(1, 6).map(Number)]).filter((c) => c.slice(1, 5).every((v) => v > 0)).sort((a, b) => (a[0] < b[0] ? -1 : 1));

/* ------------------------------------------------ Upstox: a read-only token that lasts a year */
export function upstox({ token }, { base = "https://api.upstox.com" } = {}) {
  const get = async (path) => {
    const { status, body } = await ask("Upstox", base + path, { headers: { accept: "application/json", authorization: `Bearer ${token}` } });
    if (status === 401 || status === 403) throw new Plain("Upstox did not accept this token. It may have expired. Make a new one and add it again");
    if (status === 429) throw new Plain("Upstox asked for fewer requests. The terminal will try again shortly");
    if (status >= 400 || body?.status !== "success") throw new Plain("Upstox gave an answer this version does not understand");
    return body.data;
  };
  const keyOf = (i) => INDICES[i.key]?.upstox ?? (i.isin ? `${i.key.startsWith("BSE:") ? "BSE_EQ" : "NSE_EQ"}|${i.isin}` : null);
  return {
    name: "Upstox", batch: 500,
    async quotes(items) {
      const by = new Map(items.map((i) => [keyOf(i), i.key]).filter(([k]) => k)), names = new Map(items.map((i) => [`${i.key.startsWith("BSE:") ? "BSE_EQ" : "NSE_EQ"}:${i.symbol}`, i.key])), out = [], keys = [...by.keys()];
      for (const [k, v] of Object.entries(INDICES)) if (by.has(v.upstox)) names.set(v.upstox.replace("|", ":"), k);
      for (let n = 0; n < keys.length; n += 500) for (const [name, q] of Object.entries(await get(`/v3/market-quote/quotes?instrument_key=${encodeURIComponent(keys.slice(n, n + 500).join(","))}`) ?? {})) {
        const key = by.get(q?.instrument_token) ?? names.get(name), price = positive(q?.last_price), at = Number(q?.last_trade_time); if (!key || !price || !(at > 0)) continue;
        out.push({ key, at, price, open: positive(q.ohlc?.open), high: positive(q.ohlc?.high), low: positive(q.ohlc?.low), previousClose: positive(q.prev_close_price), volume: Number.isSafeInteger(q.volume) ? q.volume : null });
      }
      return out;
    },
    async history(item, from, to) { const k = keyOf(item); if (!k) return []; return candles((await get(`/v3/historical-candle/${encodeURIComponent(k)}/days/1/${to}/${from}`))?.candles); },
    async chain(index, expiry) {
      const under = UNDERLYING[index]; if (!under) throw new Plain("Live options are not available for this index");
      const now = Date.now(), list = await get(`/v2/option/chain?instrument_key=${encodeURIComponent(INDICES[under[0]].upstox)}&expiry_date=${encodeURIComponent(/^\d{4}-\d\d-\d\d$/.test(expiry ?? "") ? expiry : index === "NSE:BANKNIFTY" ? "current_month" : "current_week")}`);
      const at = new Date(now).toISOString();
      return { at, contracts: (Array.isArray(list) ? list : []).flatMap((r) => [["call", r.call_options], ["put", r.put_options]].filter(([, x]) => x?.market_data).map(([kind, { market_data: m }]) => ({ underlying: index, kind, expiry: r.expiry, strike: r.strike_price, at, price: positive(m.ltp) ?? 0, openInterest: Number(m.oi) || 0, openInterestChange: Number.isFinite(m.prev_oi) ? m.oi - m.prev_oi : null, volume: Number(m.volume) || 0, spot: positive(r.underlying_spot_price) }))) };
    },
  };
}

/* ------------------------------------------------ Angel One: a session that ends at midnight */
/** "21-Jun-2023 10:46:10", India time, to milliseconds. */
export function angelTime(text) { const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d\d:\d\d:\d\d)$/.exec(String(text ?? "").trim()), n = m ? MONTHS.indexOf(m[2].toUpperCase()) : -1; return n < 0 ? null : Date.parse(`${m[3]}-${String(n + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}T${m[4]}+05:30`); }
/** Angel One's public list of instruments, cut down to shares, three indices and index options. */
export function readMaster(list) {
  const shares = {}, options = {}; if (!Array.isArray(list)) throw new Plain("Angel One's list of companies could not be read");
  for (const x of list) {
    if (x.exch_seg === "NSE" && /-(EQ|BE|SM|ST)$/.test(x.symbol)) { const s = x.symbol.replace(/-[A-Z]+$/, ""); if (!shares[s] || x.symbol.endsWith("-EQ")) shares[s] = x.token; }
    else if (x.instrumenttype === "AMXIDX") shares[`${x.exch_seg}|${x.symbol.toLowerCase()}`] = x.token;
    else if (x.instrumenttype === "OPTIDX" && Object.values(UNDERLYING).some((u) => u[1] === x.name && u[2] === x.exch_seg)) { const m = /^(\d\d)([A-Z]{3})(\d{4})$/.exec(x.expiry), strike = Number(x.strike) / 100, side = /(CE|PE)$/.exec(x.symbol)?.[1]; if (m && strike > 0 && side) ((options[x.name] ??= {})[`${m[3]}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1]}`] ??= []).push([strike, side === "CE" ? "call" : "put", x.token]); }
  }
  return { shares, options };
}
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
export function angel({ apiKey, clientCode }, { base = "https://apiconnect.angelone.in", master = "https://margincalculator.angelone.in/OpenAPI_File/files/OpenAPIScripMaster.json", pause = 1100 } = {}) {
  let session = null, tokens = null, last = Promise.resolve();
  const headers = () => ({ "content-type": "application/json", accept: "application/json", "X-UserType": "USER", "X-SourceID": "WEB", "X-ClientLocalIP": "127.0.0.1", "X-ClientPublicIP": "127.0.0.1", "X-MACAddress": "00:00:00:00:00:00", "X-PrivateKey": apiKey, ...(session ? { authorization: `Bearer ${session.token}` } : {}) });
  const send = async (path, body) => {
    const { status, body: b } = await ask("Angel One", base + path, { method: "POST", headers: headers(), body: JSON.stringify(body) }), code = b?.errorcode ?? b?.errorCode;
    if (["AG8001", "AG8002", "AG8003", "AB1010", "AB8050"].includes(code) || status === 401) { session = null; throw new Plain("The Angel One session has ended. Sign in again with your PIN and code"); }
    if (status === 403 || status === 429) throw new Plain("Angel One asked for fewer requests. The terminal will try again shortly");
    if (!b || (b.status ?? b.success) !== true) throw new Plain(typeof b?.message === "string" && b.message ? `Angel One says: ${b.message.slice(0, 160)}` : "Angel One gave an answer this version does not understand");
    return b.data;
  };
  // Angel One allows one price request a second, so requests wait for each other.
  const slow = (path, body) => { if (!session || session.day !== day(Date.now())) { session = null; return Promise.reject(new Plain("Sign in to Angel One for today, with your PIN and code")); } const mine = last.then(() => send(path, body)); last = mine.catch(() => {}).then(() => wait(pause)); return mine; };
  const load = async () => { if (!tokens || tokens.day !== day(Date.now())) { const { body } = await ask("Angel One", master); tokens = { day: day(Date.now()), ...readMaster(body) }; } return tokens; };
  const find = async (i) => { const t = await load(), x = INDICES[i.key]?.angel; if (x) return [x[0], t.shares[x.join("|")]]; return i.key.startsWith("NSE:") ? ["NSE", t.shares[i.symbol] ?? t.shares[i.key.slice(4)]] : [null, null]; };
  const full = async (list) => { const out = []; for (let n = 0; n < list.length; n += 50) { const by = {}; for (const [ex, token] of list.slice(n, n + 50)) (by[ex] ??= []).push(token); out.push(...((await slow("/rest/secure/angelbroking/market/v1/quote/", { mode: "FULL", exchangeTokens: by }))?.fetched ?? [])); } return out; };
  return {
    name: "Angel One", batch: 50, daily: true, signedIn: () => session?.day === day(Date.now()),
    async signIn(pin, code) { session = null; const d = await send("/rest/auth/angelbroking/user/v1/loginByPassword", { clientcode: clientCode, password: pin, totp: code }); if (!d?.jwtToken) throw new Plain("Angel One gave an answer this version does not understand"); session = { token: d.jwtToken, day: day(Date.now()) }; },
    async quotes(items) {
      const by = new Map(); for (const i of items) { const [ex, token] = await find(i); if (token) by.set(`${ex}|${token}`, i.key); }
      return (await full([...by.keys()].map((k) => k.split("|")))).flatMap((q) => { const key = by.get(`${q.exchange}|${q.symbolToken}`), price = positive(q.ltp), at = angelTime(q.exchTradeTime) ?? angelTime(q.exchFeedTime); return key && price && at ? [{ key, at, price, open: positive(q.open), high: positive(q.high), low: positive(q.low), previousClose: positive(q.close), volume: Number.isSafeInteger(q.tradeVolume) ? q.tradeVolume : null }] : []; });
    },
    async history(item, from, to) { const [exchange, symboltoken] = await find(item), out = []; if (!symboltoken) return out; for (let a = Date.parse(from); a <= Date.parse(to); a += 1900 * DAY) out.push(...candles(await slow("/rest/secure/angelbroking/historical/v1/getCandleData", { exchange, symboltoken, interval: "ONE_DAY", fromdate: `${new Date(a).toISOString().slice(0, 10)} 09:00`, todate: `${new Date(Math.min(a + 1899 * DAY, Date.parse(to))).toISOString().slice(0, 10)} 16:00` }))); return out; },
    async chain(index, expiry) {
      const under = UNDERLYING[index]; if (!under) throw new Plain("Live options are not available for this index");
      const t = await load(), all = t.options[under[1]] ?? {}, dates = Object.keys(all).filter((d) => d >= day(Date.now())).sort(), e = dates.includes(expiry) ? expiry : dates[0]; if (!e) throw new Plain("There are no options for this index today");
      const [cash] = await this.quotes([{ key: under[0], symbol: "" }]), spot = cash?.price ?? null, strikes = [...new Set(all[e].map((x) => x[0]))].sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot)).slice(0, 50), list = all[e].filter((x) => strikes.includes(x[0])), by = new Map(list.map((x) => [String(x[2]), x])), at = new Date().toISOString();
      return { at, expiries: dates.slice(0, 6), contracts: (await full(list.map((x) => [under[2], x[2]]))).flatMap((q) => { const x = by.get(String(q.symbolToken)); return x ? [{ underlying: index, kind: x[1], expiry: e, strike: x[0], at, price: positive(q.ltp) ?? 0, openInterest: Number(q.opnInterest) || 0, openInterestChange: null, volume: Number(q.tradeVolume) || 0, spot }] : []; }) };
    },
  };
}
