/* Bloom 04, technical analysis. Pure rules: no network, no storage, no clock. */
import { need, rows, num, date, mean, stdev, dailyBars, showDate, adjust, suspectedActions } from "../../shared/lib.js";
export { adjust };

const wholeWindow = (n, label, min = 2, max = 1000) => { num(n, label, min, max); need(Number.isInteger(n), `${label} must be a whole number of sessions`); return n; };
const blank = (n) => Array(n).fill(null);

/* ---- moving averages. Values before the first full window are null. ---- */
export function sma(values, n) {
  const out = blank(values.length);
  for (let i = n - 1; i < values.length; i++) { // summed fresh each time, so rounding never builds up
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += values[j];
    out[i] = s / n;
  }
  return out;
}
/* Seeded with the simple average of the first full window. Leading nulls are skipped. */
export function ema(values, n) {
  const out = blank(values.length), start = values.findIndex((v) => v !== null);
  if (start < 0 || start + n > values.length) return out;
  let e = mean(values.slice(start, start + n));
  out[start + n - 1] = e;
  for (let i = start + n; i < values.length; i++) out[i] = e += ((values[i] - e) * 2) / (n + 1);
  return out;
}
export function bollinger(values, n = 20, k = 2) {
  const mid = sma(values, n); // population deviation, as Bollinger defined it
  const dev = mid.map((m, i) => (m === null ? null : Math.sqrt(mean(values.slice(i - n + 1, i + 1).map((v) => (v - m) ** 2)))));
  return { mid, upper: mid.map((m, i) => (m === null ? null : m + k * dev[i])), lower: mid.map((m, i) => (m === null ? null : m - k * dev[i])) };
}

/* ---- momentum ---- */
export function rsi(values, n = 14) {
  const out = blank(values.length);
  let up = 0, down = 0;
  for (let i = 1; i < values.length; i++) {
    const d = values[i] - values[i - 1], u = Math.max(d, 0), w = Math.max(-d, 0);
    if (i <= n) { up += u / n; down += w / n; } else { up += (u - up) / n; down += (w - down) / n; }
    if (i >= n) out[i] = down < 1e-12 ? (up < 1e-12 ? 50 : 100) : 100 - 100 / (1 + up / down);
  }
  return out;
}
export function macd(values, fast = 12, slow = 26, signal = 9) {
  need(fast < slow, "The fast MACD average must be shorter than the slow one");
  const a = ema(values, fast), b = ema(values, slow);
  const line = a.map((v, i) => (v === null || b[i] === null ? null : v - b[i])), sig = ema(line, signal);
  return { line, signal: sig, histogram: line.map((v, i) => (sig[i] === null ? null : v - sig[i])) };
}
export function stochastic(bars, n = 14, smooth = 3) {
  const k = bars.map((b, i) => {
    if (i < n - 1) return null;
    const w = bars.slice(i - n + 1, i + 1), hi = Math.max(...w.map((x) => x.high)), lo = Math.min(...w.map((x) => x.low));
    return hi === lo ? 50 : (100 * (b.close - lo)) / (hi - lo);
  });
  return { k, d: k.map((_, i) => (i < n + smooth - 2 ? null : mean(k.slice(i - smooth + 1, i + 1)))) };
}

/* ---- range and trend, using Wilder's smoothing ---- */
export const trueRange = (bars) => bars.map((b, i) => (i ? Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close)) : b.high - b.low));
function wilder(values, n, start = 0) {
  const out = blank(values.length);
  if (start + n > values.length) return out;
  let v = mean(values.slice(start, start + n));
  out[start + n - 1] = v;
  for (let i = start + n; i < values.length; i++) out[i] = v += (values[i] - v) / n;
  return out;
}
export const atr = (bars, n = 14) => wilder(trueRange(bars), n);
export function adx(bars, n = 14) {
  const plus = [0], minus = [0], tr = trueRange(bars);
  for (let i = 1; i < bars.length; i++) {
    const u = bars[i].high - bars[i - 1].high, d = bars[i - 1].low - bars[i].low;
    plus.push(u > d && u > 0 ? u : 0);
    minus.push(d > u && d > 0 ? d : 0);
  }
  const a = wilder(tr, n, 1), share = (list) => wilder(list, n, 1).map((v, i) => (v === null ? null : a[i] ? (100 * v) / a[i] : 0));
  const p = share(plus), m = share(minus);
  const dx = p.map((v, i) => (v === null ? null : v + m[i] ? (100 * Math.abs(v - m[i])) / (v + m[i]) : 0));
  return { plus: p, minus: m, adx: wilder(dx, n, n) };
}
export function supertrend(bars, n = 10, factor = 3) {
  const a = atr(bars, n), line = blank(bars.length), up = blank(bars.length);
  let hi = null, lo = null, rising = true;
  bars.forEach((b, i) => {
    if (a[i] === null) return;
    const mid = (b.high + b.low) / 2, u = mid + factor * a[i], l = mid - factor * a[i], prev = bars[i - 1]?.close;
    if (hi === null) { hi = u; lo = l; rising = b.close >= mid; }
    else {
      hi = u < hi || prev > hi ? u : hi;
      lo = l > lo || prev < lo ? l : lo;
      if (rising && b.close < lo) rising = false;
      else if (!rising && b.close > hi) rising = true;
    }
    line[i] = rising ? lo : hi;
    up[i] = rising;
  });
  return { line, up };
}

/* ---- volume ---- */
export function obv(bars) {
  let v = 0;
  return bars.map((b, i) => (b.volume === null ? null : (v += i ? Math.sign(b.close - bars[i - 1].close) * b.volume : 0)));
}
/* Volume weighted average of daily typical prices. It is not the intraday VWAP, which needs trade data. */
export function rollingVwap(bars, n = 20) {
  return bars.map((_, i) => {
    const w = bars.slice(Math.max(0, i - n + 1), i + 1), q = w.reduce((s, b) => s + (b.volume ?? NaN), 0);
    return i >= n - 1 && q > 0 ? w.reduce((s, b) => s + ((b.high + b.low + b.close) / 3) * b.volume, 0) / q : null;
  });
}

/* ---- levels ---- */
export function pivots({ high: H, low: L, close: C }) {
  const P = (H + L + C) / 3, R = H - L, bc = (H + L) / 2, tc = 2 * P - bc;
  return {
    classic: { P, R1: 2 * P - L, R2: P + R, R3: H + 2 * (P - L), S1: 2 * P - H, S2: P - R, S3: L - 2 * (H - P) },
    fibonacci: { P, R1: P + 0.382 * R, R2: P + 0.618 * R, R3: P + R, S1: P - 0.382 * R, S2: P - 0.618 * R, S3: P - R },
    camarilla: { P, R1: C + (R * 1.1) / 12, R2: C + (R * 1.1) / 6, R3: C + (R * 1.1) / 4, R4: C + (R * 1.1) / 2, S1: C - (R * 1.1) / 12, S2: C - (R * 1.1) / 6, S3: C - (R * 1.1) / 4, S4: C - (R * 1.1) / 2 },
    cpr: { top: Math.max(bc, tc), pivot: P, bottom: Math.min(bc, tc), widthPct: (100 * Math.abs(tc - bc)) / P },
  };
}
/* Prices where the market turned more than once. A turn is the highest or lowest bar among its neighbours. */
export function levels(bars, reach = 5, tolerancePct = 1.5) {
  const turns = [], groups = [], last = bars.at(-1)?.close;
  for (let i = reach; i < bars.length - reach; i++) {
    const w = bars.slice(i - reach, i + reach + 1);
    if (bars[i].high === Math.max(...w.map((b) => b.high))) turns.push({ value: bars[i].high, date: bars[i].date });
    if (bars[i].low === Math.min(...w.map((b) => b.low))) turns.push({ value: bars[i].low, date: bars[i].date });
  }
  for (const t of turns.sort((a, b) => a.value - b.value)) {
    const g = groups.at(-1);
    if (g && (100 * (t.value - g[0].value)) / g[0].value <= tolerancePct) g.push(t); else groups.push([t]);
  }
  return groups.filter((g) => new Set(g.map((x) => x.date)).size > 1).map((g) => {
    const level = mean(g.map((x) => x.value));
    return { level, side: level > last ? "Resistance" : "Support", touches: g.length, lastTouch: g.map((x) => x.date).sort().at(-1), distancePct: 100 * (level / last - 1) };
  }).sort((a, b) => b.level - a.level);
}

export function resample(bars, period) {
  need(["day", "week", "month"].includes(period), "Use day, week or month");
  if (period === "day") return bars;
  const key = (d) => (period === "month" ? d.slice(0, 7) : Math.floor((Date.parse(d + "T00:00:00Z") / 86400000 + 3) / 7)); // weeks start on Monday
  const out = new Map();
  for (const b of bars) {
    const k = key(b.date), g = out.get(k);
    if (!g) { out.set(k, { ...b }); continue; }
    g.high = Math.max(g.high, b.high); g.low = Math.min(g.low, b.low); g.close = b.close; g.date = b.date; g.t = b.t; g.ranged ||= b.ranged;
    g.volume = g.volume === null || b.volume === null ? null : g.volume + b.volume;
  }
  return [...out.values()];
}
export function patterns(bars) {
  const out = [], body = (b) => Math.abs(b.close - b.open), head = (b) => b.high - Math.max(b.open, b.close), tail = (b) => Math.min(b.open, b.close) - b.low;
  bars.forEach((b, i) => {
    const range = b.high - b.low;
    if (i < 6 || !range) return;
    const p = bars[i - 1], trend = p.close - bars[i - 6].close, say = (name, lean) => out.push({ date: b.date, name, lean, close: b.close });
    if (body(b) <= 0.08 * range) say("Doji", "Undecided");
    else if (tail(b) >= 2 * body(b) && head(b) <= 0.35 * body(b)) say(trend < 0 ? "Hammer" : "Hanging man", trend < 0 ? "Up" : "Down");
    else if (head(b) >= 2 * body(b) && tail(b) <= 0.35 * body(b)) say(trend > 0 ? "Shooting star" : "Inverted hammer", trend > 0 ? "Down" : "Up");
    if (trend < 0 && p.close < p.open && b.close > b.open && b.open <= p.close && b.close >= p.open && body(b) > body(p)) say("Bullish engulfing", "Up");
    if (trend > 0 && p.close > p.open && b.close < b.open && b.open >= p.close && b.close <= p.open && body(b) > body(p)) say("Bearish engulfing", "Down");
  });
  return out.reverse();
}
/* Plain descriptions of what the measures did, newest first. None of them is advice. */
export function events(records) {
  const out = [], say = (r, name, detail, lean) => out.push({ date: r.date, name, detail, lean });
  for (let i = 1; i < records.length; i++) {
    const a = records[i - 1], b = records[i];
    const cross = (x, y) => (a[x] === null || a[y] === null ? 0 : a[x] <= a[y] && b[x] > b[y] ? 1 : a[x] >= a[y] && b[x] < b[y] ? -1 : 0);
    const c = cross("sma", "smaSlow"), m = cross("macd", "macdSignal");
    if (c) say(b, "Averages crossed", `The shorter average moved ${c > 0 ? "above" : "below"} the longer one`, c > 0 ? "Up" : "Down");
    if (m) say(b, "MACD crossed", `MACD moved ${m > 0 ? "above" : "below"} its signal line`, m > 0 ? "Up" : "Down");
    if (a.rsi !== null && a.rsi < 70 && b.rsi >= 70) say(b, "RSI reached 70", "Momentum is stretched upward", "Up");
    if (a.rsi !== null && a.rsi > 30 && b.rsi <= 30) say(b, "RSI reached 30", "Momentum is stretched downward", "Down");
    if (a.supertrendUp !== null && a.supertrendUp !== b.supertrendUp) say(b, "Supertrend turned", `The close moved ${b.supertrendUp ? "above" : "below"} the line`, b.supertrendUp ? "Up" : "Down");
  }
  return out.reverse();
}

export const DEFAULTS = Object.freeze({ window: 20, slowWindow: 50, rsi: 14, fast: 12, slow: 26, signal: 9, bands: 2, atr: 14, supertrend: 10, supertrendFactor: 3, adx: 14, period: "day" });

/** input: { quotes, instrument?, actions?, and any of DEFAULTS }. One record per session, oldest first. */
export function run(input) {
  need(input && typeof input === "object" && !Array.isArray(input), "Send an input object");
  const o = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) if (input[k] !== undefined && input[k] !== null) o[k] = input[k];
  for (const k of ["window", "slowWindow", "rsi", "fast", "slow", "signal", "atr", "supertrend", "adx"]) wholeWindow(o[k], k);
  num(o.bands, "Band width", 0.1, 10);
  num(o.supertrendFactor, "Supertrend factor", 0.1, 20);
  const all = dailyBars(input.quotes), id = input.instrument ?? [...all.keys()][0] ?? null;
  const actions = rows(input.actions ?? [], "Corporate actions").filter((a) => !a.instrument || a.instrument === id);
  const daily = adjust(all.get(id) ?? [], actions), bars = resample(daily, o.period), close = bars.map((b) => b.close), n = bars.length, notes = [];
  const ranged = n > 0 && daily.every((b) => b.ranged), volumes = n > 0 && bars.every((b) => b.volume !== null), none = blank(n);
  if (n && !ranged) notes.push("The prices have no daily high and low, so ATR, Supertrend, ADX, stochastic, patterns and pivot levels are left blank.");
  if (n && !volumes) notes.push("Some sessions have no volume, so volume measures are left blank.");
  for (const s of suspectedActions(daily)) notes.push(`The price on ${showDate(s.date)} opened at ${s.ratio.toFixed(2)} times the previous close. Check for a split or bonus and add it under Splits and bonus.`);
  const fast = sma(close, o.window), slow = sma(close, o.slowWindow), e = ema(close, o.window), bb = bollinger(close, o.window, o.bands), r = rsi(close, o.rsi), m = macd(close, o.fast, o.slow, o.signal);
  const a = ranged ? atr(bars, o.atr) : none, st = ranged ? supertrend(bars, o.supertrend, o.supertrendFactor) : { line: none, up: none };
  const dm = ranged ? adx(bars, o.adx) : { plus: none, minus: none, adx: none }, so = ranged ? stochastic(bars) : { k: none, d: none };
  const vw = volumes ? rollingVwap(bars, o.window) : none, ob = volumes ? obv(bars) : none;
  const records = bars.map((b, i) => ({
    date: b.date, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume, sma: fast[i], smaSlow: slow[i], ema: e[i], upper: bb.upper[i], lower: bb.lower[i],
    rsi: r[i], macd: m.line[i], macdSignal: m.signal[i], macdHistogram: m.histogram[i], atr: a[i], supertrend: st.line[i], supertrendUp: st.up[i],
    adx: dm.adx[i], plusDI: dm.plus[i], minusDI: dm.minus[i], stochK: so.k[i], stochD: so.d[i], vwap: vw[i], obv: ob[i],
  }));
  const last = records.at(-1) ?? null, ms = (d) => Date.parse(d), year = last ? daily.filter((b) => ms(b.date) > ms(last.date) - 365 * 864e5) : [], recent = bars.slice(-o.window);
  const back = (k) => (n > k ? 100 * (last.close / records[n - 1 - k].close - 1) : null), edge = (list, f, k) => (list.length ? f(...list.map((b) => b[k])) : null);
  const logs = daily.slice(1).map((b, i) => Math.log(b.close / daily[i].close)).slice(-20);
  return {
    summary: {
      instrument: id, sessions: n, window: o.window, period: o.period, asOf: last?.date ?? null, close: last?.close ?? null, changePct: back(1),
      low: edge(recent, Math.min, "low"), high: edge(recent, Math.max, "high"), high52: edge(year, Math.max, "high"), low52: edge(year, Math.min, "low"),
      fullYear: n > 0 && ms(last.date) - ms(daily[0].date) >= 358 * 864e5, return5: back(5), return20: back(20), return60: back(60),
      volatilityPct: logs.length === 20 ? 100 * stdev(logs) * Math.sqrt(252) : null, // yearly pace of the last 20 daily moves
    },
    records, events: events(records), patterns: ranged ? patterns(bars) : [], levels: levels(bars), pivots: ranged ? pivots(last) : null, notes,
  };
}
