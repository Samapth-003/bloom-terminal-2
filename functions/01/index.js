import { BloomError, defineRecord, f, isDate, istDate, istTime, percentChange, round, fromIST, toUTC } from "../../shared/bloom-core.js";

/**
 * One observed price. `volume` is what traded since the previous observation, so volumes can be added up.
 * open, high and low are given when the record is a bar. `price` is then its close.
 * With span "day" the bar is the whole session, and `volume` is the whole day's volume.
 */
export const record = defineRecord({
  price: f.positive(),
  previousClose: f.optional(f.positive()),
  volume: f.optional(f.integer()),
  open: f.optional(f.positive()),
  high: f.optional(f.positive()),
  low: f.optional(f.positive()),
  span: f.optional(f.oneOf("tick", "day")),
  dayVolume: f.optional(f.integer()),
  averageVolume: f.optional(f.integer()),
  high52w: f.optional(f.positive()),
  low52w: f.optional(f.positive()),
  upperCircuit: f.optional(f.positive()),
  lowerCircuit: f.optional(f.positive()),
}, {
  refine(r) {
    const given = [r.open, r.high, r.low].filter((x) => x !== undefined).length;
    if (given % 3) fail("Give open, high and low together, or leave all three out", "open");
    if (r.span === "day" && !given) fail("A daily bar needs open, high and low", "open");
    if (given && (r.low > Math.min(r.open, r.price) || r.high < Math.max(r.open, r.price))) fail("Low and high must contain the open and the price", "high");
  },
});
const fail = (message, field) => { throw new BloomError("INVALID_INPUT", message, { field }); };

export const identity = (r) => [r.at, r.span ?? "tick"];

function sessions(records) {
  const out = new Map();
  for (const r of records) {
    const key = `${r.instrument}\n${istDate(r.at)}`;
    if (out.has(key)) out.get(key).push(r); else out.set(key, [r]);
  }
  return out;
}

/** Records of one session, newest first, become one bar. A published daily bar outranks individual observations. */
function toBar(rows) {
  const day = rows.find((r) => r.span === "day");
  if (day) {
    return { open: day.open, high: day.high, low: day.low, close: day.price, volume: day.volume ?? null, vwap: null,
      at: day.at, previousClose: day.previousClose ?? null, quality: day.quality, observations: 1, source: day.source };
  }
  let high = -Infinity, low = Infinity, volume = 0, value = 0, complete = true;
  for (const r of rows) {
    high = Math.max(high, r.high ?? r.price);
    low = Math.min(low, r.low ?? r.price);
    if (r.volume === undefined) complete = false;
    else { volume += r.volume; value += r.volume * r.price; }
  }
  return { open: rows.at(-1).open ?? rows.at(-1).price, high, low, close: rows[0].price, volume: complete ? volume : null,
    vwap: complete && volume > 0 && !rows.some((r) => r.dayVolume !== undefined) ? round(value / volume, 2) : null, at: rows[0].at,
    previousClose: rows.find((r) => r.previousClose !== undefined)?.previousClose ?? null,
    quality: rows[0].quality, observations: rows.length, source: rows[0].source };
}

/** Latest session of each instrument. */
export function summarize(records) {
  const latest = new Map();
  for (const [key, rows] of sessions(records)) {
    const [instrument, session] = key.split("\n");
    if (!latest.has(instrument) || latest.get(instrument).session < session) latest.set(instrument, { session, rows });
  }
  const out = {};
  for (const instrument of [...latest.keys()].sort()) {
    const { session, rows } = latest.get(instrument);
    const { close: last, ...bar } = toBar(rows);
    out[instrument] = { session, last, ...bar,
      change: bar.previousClose === null ? null : round(last - bar.previousClose, 4),
      changePercent: percentChange(last, bar.previousClose) };
  }
  return out;
}

/** Chart bars, oldest first. interval: "day", or minutes counted from 09:15 IST: 1, 5, 15, 30, 60. */
export function bars(records, { instrument, interval = "day", session } = {}) {
  if (interval !== "day" && ![1, 5, 15, 30, 60].includes(interval)) fail("Use an interval of day, 1, 5, 15, 30 or 60", "interval");
  if (session !== undefined && !isDate(session)) fail("Use a session date such as 2027-01-04", "session");
  const mine = records.filter((r) => r.instrument === instrument && (!session || istDate(r.at) === session));
  const groups = new Map();
  for (const r of mine) {
    const date = istDate(r.at);
    let start = date;
    if (interval !== "day") {
      if (r.span === "day") continue;
      const open = fromIST(date, "09:15"), size = interval * 60000;
      start = toUTC(open + Math.floor((Date.parse(r.at) - open) / size) * size);
    }
    if (groups.has(start)) groups.get(start).push(r); else groups.set(start, [r]);
  }
  return [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([start, rows]) => {
    const { open, high, low, close, volume, vwap } = toBar(rows);
    return { start, label: interval === "day" ? start : istTime(start), open, high, low, close, volume, vwap };
  });
}

/**
 * NSE and BSE publish an end-of-day "UDiFF" bhavcopy that anyone can download for their own use.
 * This reads the file you downloaded. It never contacts an exchange.
 */
const SERIES = { EQ: 3, BE: 2, BZ: 2, SM: 1, ST: 1 };
export const importers = [{
  name: "NSE or BSE bhavcopy",
  matches: (columns) => ["TradDt", "TckrSymb", "ClsPric", "PrvsClsgPric", "TtlTradgVol"].every((c) => columns.includes(c)),
  read(rows) {
    const best = new Map();
    let skipped = 0;
    for (const x of rows) {
      const exchange = x.Src === "BSE" ? "BSE" : "NSE";
      const rank = exchange === "BSE" ? (x.FinInstrmTp === "STK" ? 1 : 0) : SERIES[x.SctySrs] ?? 0;
      const symbol = exchange === "BSE" ? x.FinInstrmId : x.TckrSymb;
      const [price, previousClose, open, high, low] = [x.ClsPric, x.PrvsClsgPric, x.OpnPric, x.HghPric, x.LwPric].map(Number);
      if (!rank || !symbol || !(price > 0 && open > 0 && high > 0 && low > 0)) { skipped += 1; continue; }
      const instrument = `${exchange}:${symbol}`;
      const key = `${instrument}|${x.TradDt}`;
      if (best.get(key)?.rank >= rank) { skipped += 1; continue; }
      if (best.has(key)) skipped += 1;
      best.set(key, { rank, row: {
        uid: `eod-${x.TradDt}`, instrument, at: `${x.TradDt}T15:30:00+05:30`, source: { name: `${exchange} bhavcopy, imported by you` },
        quality: "eod", price, ...(previousClose > 0 ? { previousClose } : {}), volume: Number(x.TtlTradgVol) || 0, open, high, low, span: "day" } });
    }
    return { rows: [...best.values()].map((x) => x.row), note: skipped ? `${skipped} rows that are not ordinary shares with a price were left out.` : "" };
  },
}];
