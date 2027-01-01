import { BloomError, istDate, round, toUTC } from "../../shared/bloom-core.js";

const invalid = () => new BloomError("UPSTREAM_INVALID", "Upstox sent an answer this version does not understand");
const positive = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
const price = (v) => round(v, 4);

/**
 * Upstox "Full Market Quotes V3" to records. Two are made for each share: the newest trade, and the day so far.
 * `earlier` holds saved records, so that volume counts only what traded since the last one.
 */
export function readUpstox(answer, earlier = []) {
  if (answer?.status !== "success" || typeof answer.data !== "object" || answer.data === null) throw invalid();
  const seen = new Map();
  for (const r of earlier) if (r.span === "tick" && r.dayVolume !== undefined) {
    const key = `${r.instrument}\n${istDate(r.at)}`;
    if (!seen.has(key) || seen.get(key).at < r.at) seen.set(key, r);
  }
  const out = [];
  for (const [name, q] of Object.entries(answer.data)) {
    const m = /^(NSE|BSE)_(EQ|INDEX):(.+)$/.exec(name), traded = Number(q?.last_trade_time);
    if (!m || !positive(q.last_price) || !(traded > 0)) continue;
    const at = toUTC(traded), day = istDate(at), instrument = `${m[1]}:${m[3].toUpperCase()}`, total = Number.isSafeInteger(q.volume) && q.volume >= 0 ? q.volume : undefined;
    const before = seen.get(`${instrument}\n${day}`);
    if (before && Date.parse(before.at) >= traded) continue;
    const common = { instrument, at, source: { name: "Upstox, your own account" }, quality: "live", price: price(q.last_price), ...(positive(q.prev_close_price) ? { previousClose: price(q.prev_close_price) } : {}) };
    const limits = Object.fromEntries([["upperCircuit", q.upper_circuit_limit], ["lowerCircuit", q.lower_circuit_limit], ["high52w", q.year_high], ["low52w", q.year_low]].filter(([, v]) => positive(v)).map(([k, v]) => [k, price(v)]));
    out.push({ uid: `t-${traded}`, ...common, span: "tick", ...(total === undefined ? {} : { volume: Math.max(0, total - (before?.dayVolume ?? 0)), dayVolume: total }), ...limits });
    const o = q.ohlc ?? {};
    if ([o.open, o.high, o.low].every(positive)) out.push({ uid: `day-${day}`, ...common, span: "day", ...(total === undefined ? {} : { volume: total }), open: price(o.open), high: Math.max(price(o.high), common.price, price(o.open)), low: Math.min(price(o.low), common.price, price(o.open)), ...limits });
  }
  return out;
}

export const SOURCES = [{
  id: "upstox", name: "Upstox, with your own account", minMinutes: 1,
  terms: "Free with an Upstox account. Upstox allows these prices for your private use only. Showing them to anyone else, on a website or in an app, needs an exchange licence.",
  async fetch({ get, env, records }) {
    const token = env.UPSTOX_TOKEN, keys = (env.UPSTOX_KEYS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    if (!token || !keys.length) throw new Error("Set UPSTOX_TOKEN to today's access token, and UPSTOX_KEYS to a list such as NSE_EQ|INE848E01016,NSE_INDEX|Nifty 50");
    if (keys.length > 500) throw new Error("Upstox accepts 500 instruments at a time");
    const text = await get(`https://api.upstox.com/v3/market-quote/quotes?instrument_key=${encodeURIComponent(keys.join(","))}`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } });
    let answer;
    try { answer = JSON.parse(text); } catch { throw invalid(); }
    return readUpstox(answer, records);
  },
}];
