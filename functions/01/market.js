/**
 * Every listed Indian company, and the prices a person loads from the exchanges' own end-of-day files.
 * The files are read in this browser and stay in it. Nothing here contacts an exchange.
 * Pages on one address share the same store, so a file loaded once serves every Bloom function.
 */
import { BloomError, isDate, isIsin, percentChange } from "../../shared/bloom-core.js";
import { parseCSV } from "../../shared/ui.js";

const MAX_FILE = 64 * 1024 * 1024;
const bad = (message) => new BloomError("INVALID_INPUT", message);
/** Characters 3 to 7 of an ISIN name the issuer. They stay the same when a split or bonus changes the ISIN. */
export const issuerOf = (isin) => (isin ? isin.slice(0, 7) : null);
/** INE + issuer + 01: fully paid ordinary shares. Funds (INF), trusts, rights and debentures have other codes. */
const isShare = (isin) => isIsin(isin) && isin.startsWith("INE") && isin.slice(7, 9) === "01";

/** "HDFC BANK LIMITED" becomes "HDFC Bank Limited". Short words that are not initials, and long words that are. */
const WORDS = new Set("AND THE OF OIL TEA SUN ONE STAR AIR GAS NEW TIME CITY LIFE LAND GOLD HOME RAJ BOX CAR BIO DAY RAIN EASY DATA PIPE WIRE TUBE CELL CARD FARM FOOD CROP TREE ROSE MAX SEA DYE EGG ICE EYE OAK ART WIN SKY FIVE COOK YES RAM SRI LAL JET ARO ZEN ACE PAGE PARK".split(" "));
const INITIALS = new Set("IDFC ICICI BASF CESC IFCI IDBI IIFL ITDC KIOCL MOIL ICRA IRFC IRCTC IRCON BEML CEAT NIIT INOX ESAB ESAF ELGI EIH GAIL SAIL NACL NELCO MOSCHIP RITES HUDCO BHEL AGI ABB ACC IOL ITI ITC AIA AKI CIE DAM IRB UCO UPL UTI IFB IFGL DCB IOL MIC NIBE ACS AMC ADF EMS EPL LIC IVP TIL UFO HEG SEL EKI KEI EFC AUM IG IT UP AU OM II III IV".split(" "));
export const tidy = (name) => name.trim().replace(/\s+/g, " ").replace(/[A-Za-z']+/g, (w, at) => {
  if (w !== w.toUpperCase()) return w;
  if (w === "AND" || w === "OF" || (w === "THE" && at)) return w.toLowerCase();
  if (w === "OM") return "Om";
  return INITIALS.has(w) || (!WORDS.has(w) && (w.length < 4 || !/[AEIOUY]/.test(w))) && w !== "LTD" && w !== "CO" ? w : w[0] + w.slice(1).toLowerCase();
});

/* ------------------------------------------------------------------ files */

/** The CSV files inside a .zip, without any library. */
export async function unzip(buffer) {
  const v = new DataView(buffer), bytes = new Uint8Array(buffer), out = [];
  let end = buffer.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw bad("This .zip file is damaged. Download it again");
  let at = v.getUint32(end + 16, true), total = 0;
  for (let i = v.getUint16(end + 10, true); i > 0; i -= 1) {
    if (at + 46 > buffer.byteLength || v.getUint32(at, true) !== 0x02014b50) throw bad("This .zip file is damaged. Download it again");
    const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), nameSize = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameSize));
    at += 46 + nameSize + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (!/\.csv$/i.test(name)) continue;
    if (local + 30 > buffer.byteLength) throw bad("This .zip file is damaged. Download it again");
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true), packed = bytes.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw bad("This .zip file uses a kind of compression Bloom cannot read");
    const chunks = [];
    try {
      const stream = method ? new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")) : new Blob([packed]).stream();
      for (const reader = stream.getReader(); ;) {
        const { done, value } = await reader.read();
        if (done) break;
        if ((total += value.length) > MAX_FILE) { await reader.cancel(); throw bad("This .zip file holds too much data"); }
        chunks.push(value);
      }
    } catch (error) { throw error instanceof BloomError ? error : bad("This .zip file is damaged. Download it again"); }
    out.push({ name, text: await new Blob(chunks).text() });
  }
  if (!out.length) throw bad("This .zip file has no CSV file in it");
  return out;
}

const MONTHS = { JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06", JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12" };
function readDate(text) {
  const m = /^(\d{1,2})[- ]([A-Za-z]{3})[a-z]*[- ](\d{4})$/.exec(String(text).trim());
  const date = m ? `${m[3]}-${MONTHS[m[2].toUpperCase()]}-${m[1].padStart(2, "0")}` : String(text).trim();
  if (!isDate(date)) throw bad(`"${text}" is not a date Bloom can read`);
  return date;
}
const number = (x) => { const n = Number(String(x ?? "").replaceAll(",", "").trim() || NaN); return Number.isFinite(n) ? n : null; };
/** A share can appear in several series on one day. The one most people trade in is used. */
const SERIES = { EQ: 9, BE: 8, BZ: 7, SM: 6, ST: 5 };

/**
 * One end-of-day file to { date, exchange, rows, skipped }. A row is [isin, symbol, name, open, high, low, close, previousClose, volume].
 * Three layouts are known: the common "UDiFF" bhavcopy of NSE and of BSE, and NSE's full bhavcopy with delivery figures.
 */
export function readPrices(table) {
  const rows = table.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim(), v])));
  const has = (...names) => rows.length > 0 && names.every((n) => n in rows[0]);
  const udiff = has("TradDt", "TckrSymb", "ClsPric", "PrvsClsgPric", "TtlTradgVol"), full = has("SYMBOL", "SERIES", "DATE1", "CLOSE_PRICE", "TTL_TRD_QNTY");
  if (!udiff && !full) return null;
  if (udiff && !("ISIN" in rows[0])) throw bad("This bhavcopy has no ISIN column, so companies cannot be recognised");
  if (udiff && "Sgmt" in rows[0] && rows[0].Sgmt !== "CM") throw bad("This is a futures and options file. Choose the bhavcopy for shares (capital market)");
  const days = new Map();
  for (const x of rows) {
    const exchange = udiff && x.Src === "BSE" ? "BSE" : "NSE", date = readDate(udiff ? x.TradDt : x.DATE1), id = `${date} ${exchange}`;
    if (!days.has(id)) days.set(id, { date, exchange, best: new Map(), skipped: 0 });
    const day = days.get(id);
    const isin = udiff ? x.ISIN.trim().toUpperCase() : null, series = (udiff ? x.SctySrs : x.SERIES).trim();
    const symbol = (udiff ? (exchange === "BSE" ? x.FinInstrmId : x.TckrSymb) : x.SYMBOL).trim().toUpperCase();
    const rank = exchange === "BSE" ? 1 : SERIES[series] ?? 0;
    const [open, high, low, close, previous, volume] = (udiff ? [x.OpnPric, x.HghPric, x.LwPric, x.ClsPric, x.PrvsClsgPric, x.TtlTradgVol] : [x.OPEN_PRICE, x.HIGH_PRICE, x.LOW_PRICE, x.CLOSE_PRICE, x.PREV_CLOSE, x.TTL_TRD_QNTY]).map(number);
    const ok = rank && symbol && !symbol.endsWith("DVR") && (isin === null || isShare(isin)) && [open, high, low, close].every((n) => n > 0) && low <= Math.min(open, close) && high >= Math.max(open, close);
    const before = day.best.get(symbol);
    if (!ok || before?.rank >= rank) { day.skipped += 1; continue; }
    if (before) day.skipped += 1;
    day.best.set(symbol, { rank, row: [isin, symbol, (udiff && x.FinInstrmNm?.trim()) || symbol, open, high, low, close, previous > 0 ? previous : null, Number.isSafeInteger(volume) && volume >= 0 ? volume : null] });
  }
  return [...days.values()].map(({ date, exchange, best, skipped }) => ({ date, exchange, skipped, rows: [...best.values()].map((x) => x.row) }));
}

/** NSE's "FII/FPI and DII trading activity" file, which is in crore, to rupees: [{ date, who, buy, sell, net }]. */
export function readFlows(table) {
  const find = (row, pattern) => Object.keys(row).find((k) => pattern.test(k.trim()));
  const first = table[0] ?? {}, k = { who: find(first, /^category/i), date: find(first, /^date/i), buy: find(first, /^buy/i), sell: find(first, /^sell/i), net: find(first, /^net/i) };
  if (Object.values(k).some((x) => !x)) return null;
  return table.flatMap((r) => {
    const who = /FII|FPI/i.test(r[k.who]) ? "FII" : /DII/i.test(r[k.who]) ? "DII" : null, [buy, sell, net] = [k.buy, k.sell, k.net].map((x) => number(r[x]));
    if (!who || buy === null || sell === null || net === null) return [];
    if (Math.abs(buy - sell - net) > 0.05) throw bad("In this file, buying minus selling does not match the net figure");
    const rupees = (n) => Math.round(n * 1e7);
    return [{ date: readDate(r[k.date]), who, buy: rupees(buy), sell: rupees(sell), net: rupees(net) }];
  });
}

/* -------------------------------------------------------------- companies */

/**
 * The bundled list joined with what the loaded files contain. One entry per company, never one per listing:
 * the issuer part of the ISIN says that NSE:RELIANCE and BSE:500325 are the same company.
 * A company renamed since the list was made keeps its key, and gets its present `symbol` and name, and `formerly`.
 */
export function joinCompanies(base, days) {
  const list = base.map((c) => ({ ...c, listings: [...c.listings], aliases: [...(c.aliases ?? [])] }));
  const byIssuer = new Map(), byKey = new Map();
  for (const c of list) { if (c.isin) byIssuer.set(issuerOf(c.isin), c); for (const k of [...c.listings, ...c.aliases]) byKey.set(k, c); }
  // NSE first, so that a company on both exchanges gets its NSE symbol as its key. Newest first, so that names are current.
  const order = [...days].sort((a, b) => (a.exchange === b.exchange ? (a.date < b.date ? 1 : -1) : a.exchange === "NSE" ? -1 : 1));
  const newest = order[0]?.exchange === "NSE" ? order[0] : null, trading = new Set(newest?.rows.map((r) => r[1]));
  for (const day of order) for (const [isin, symbol, name] of day.rows) {
    const { exchange } = day;
    const key = `${exchange}:${symbol}`, issuer = issuerOf(isin);
    let c = (issuer && byIssuer.get(issuer)) || byKey.get(key);
    if (!c) { c = { key, name: tidy(name), isin, listings: [], aliases: [] }; list.push(c); }
    if (issuer && !byIssuer.has(issuer)) byIssuer.set(issuer, c);
    if (!c.isin && isin) c.isin = isin;
    if (day === newest && !c.symbol && c.key.startsWith("NSE:") && c.key !== key && !trading.has(c.key.slice(4))) Object.assign(c, { symbol, name: tidy(name), formerly: `${c.key.slice(4)}, ${c.name}` });
    if (!byKey.has(key)) { c.listings.push(key); byKey.set(key, c); }
  }
  return { list, byKey, byIssuer };
}

/* ------------------------------------------------------------------ store */

const settle = (request) => new Promise((done, fail) => { request.onsuccess = () => done(request.result); request.onerror = () => fail(request.error); });
function openStore() {
  return new Promise((done) => {
    try {
      const request = indexedDB.open("bloom-market", 1);
      request.onupgradeneeded = () => { request.result.createObjectStore("days", { keyPath: "id" }); request.result.createObjectStore("flows", { keyPath: "id" }); };
      request.onsuccess = () => done(request.result);
      request.onerror = request.onblocked = () => done(null);
    } catch { done(null); }
  });
}

/** load(path) returns parsed JSON. Everything after this is answered from memory. */
export async function openMarket({ load = async (path) => (await fetch(new URL(path, import.meta.url))).json() } = {}) {
  const [bundle, db] = await Promise.all([load("companies.json"), openStore()]);
  const listeners = new Set(), channel = typeof BroadcastChannel === "function" && db ? new BroadcastChannel("bloom-market") : null;
  let days = [], flows = [], joined;
  const refresh = () => { days.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.exchange < b.exchange ? 1 : -1)); joined = joinCompanies(bundle.companies, days); };
  const read = async () => {
    if (db) try { const t = db.transaction(["days", "flows"]); [days, flows] = await Promise.all([settle(t.objectStore("days").getAll()), settle(t.objectStore("flows").getAll())]); } catch { /* Kept in memory instead. */ }
    refresh();
  };
  const tell = () => { for (const fn of listeners) fn(); };
  await read();
  if (channel) channel.onmessage = async () => { await read(); tell(); };
  const save = async (store, items) => {
    if (!db) return false;
    try {
      const t = db.transaction(store, "readwrite"), finished = new Promise((done, fail) => { t.oncomplete = done; t.onerror = t.onabort = () => fail(t.error); });
      for (const x of items) t.objectStore(store).put(x);
      await finished;
      return true;
    } catch { return false; }
  };
  const companyOf = (key, isin) => (isin && joined.byIssuer.get(issuerOf(isin))) || joined.byKey.get(key) || null;
  /** One price per company and day. NSE wins when both exchanges have one. `days` is already newest first, NSE before BSE. */
  const walk = function* (wanted, limit) {
    let date = null, count = 0, seen = null;
    for (const day of days) {
      if (day.date !== date) { if (++count > limit) return; date = day.date; seen = new Set(); }
      for (const row of day.rows) {
        const c = companyOf(`${day.exchange}:${row[1]}`, row[0]);
        if (!c || seen.has(c.key) || (wanted && !wanted.has(c.key))) continue;
        seen.add(c.key);
        yield [c, day, row];
      }
    }
  };
  return {
    asOf: bundle.asOf, sources: bundle.sources,
    companies: () => joined.list,
    groups: () => bundle.groups,
    find: (key) => joined.byKey.get(key) ?? null,
    dates: () => [...new Set(days.map((d) => d.date))],
    files: () => days.map(({ date, exchange, rows }) => ({ date, exchange, count: rows.length })),
    flows: () => flows.toSorted((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.who < b.who ? 1 : -1)),
    /** Newest price of each company: Map of key to { date, price, previousClose, change, changePercent, volume, exchange }. */
    quotes() {
      const out = new Map();
      for (const [c, day, r] of walk(null, Infinity)) if (!out.has(c.key)) out.set(c.key, { date: day.date, exchange: day.exchange, open: r[3], high: r[4], low: r[5], price: r[6], previousClose: r[7], volume: r[8],
        change: r[7] === null ? null : Math.round((r[6] - r[7]) * 100) / 100, changePercent: percentChange(r[6], r[7]) });
      return out;
    },
    /** Contract records for function 01, newest first. `instruments` are company keys; `days` counts trading days. */
    records({ instruments = null, days: limit = Infinity } = {}) {
      const wanted = instruments && new Set(instruments.map((k) => joined.byKey.get(k)?.key ?? k)), out = [];
      for (const [c, { date, exchange }, r] of walk(wanted, limit)) out.push({ uid: `eod-${date}`, instrument: c.key, at: `${date}T15:30:00+05:30`, source: { name: `${exchange} bhavcopy, loaded by you` }, quality: "eod",
        price: r[6], ...(r[7] === null ? {} : { previousClose: r[7] }), ...(r[8] === null ? {} : { volume: r[8] }), open: r[3], high: r[4], low: r[5], span: "day" });
      return out;
    },
    /** Reads .zip and .csv files. Returns { loaded: [{ date, exchange, count }], flows, problems: [{ file, message }], saved }. */
    async importFiles(files) {
      const result = { loaded: [], flows: 0, problems: [], saved: true }, newDays = new Map(), newFlows = new Map();
      for (const file of files) {
        try {
          if (file.size > MAX_FILE) throw bad("This file is too large to be an end-of-day file");
          const buffer = await file.arrayBuffer(), zipped = buffer.byteLength > 3 && new DataView(buffer).getUint32(0, true) === 0x04034b50;
          for (const part of zipped ? await unzip(buffer) : [{ text: new TextDecoder().decode(buffer) }]) {
            const table = parseCSV(part.text), prices = readPrices(table), money = prices ? null : readFlows(table);
            if (!prices && !money) throw bad("This is not an end-of-day share file from NSE or BSE");
            for (const day of prices ?? []) {
              if (!day.rows.length) throw bad("This file has no ordinary shares with a price");
              newDays.set(`${day.date} ${day.exchange}`, { id: `${day.date} ${day.exchange}`, date: day.date, exchange: day.exchange, rows: day.rows });
              result.loaded.push({ date: day.date, exchange: day.exchange, count: day.rows.length, skipped: day.skipped });
            }
            for (const f of money ?? []) { newFlows.set(`${f.date} ${f.who}`, { id: `${f.date} ${f.who}`, ...f }); result.flows += 1; }
          }
        } catch (error) { result.problems.push({ file: file.name, message: error instanceof BloomError ? error.message : "This file could not be read" }); }
      }
      if (!newDays.size && !newFlows.size) return result;
      days = [...days.filter((d) => !newDays.has(d.id)), ...newDays.values()];
      flows = [...flows.filter((f) => !newFlows.has(f.id)), ...newFlows.values()];
      refresh();
      result.saved = await save("days", newDays.values()) && await save("flows", newFlows.values());
      tell(); channel?.postMessage("changed");
      return result;
    },
    async clear() {
      if (db) { const t = db.transaction(["days", "flows"], "readwrite"); await Promise.all([settle(t.objectStore("days").clear()), settle(t.objectStore("flows").clear())]); }
      days = []; flows = []; refresh(); tell(); channel?.postMessage("changed");
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
