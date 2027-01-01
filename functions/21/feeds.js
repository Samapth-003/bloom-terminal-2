// Reads price, news and event feeds: Bloom v2 views, plain JSON lists, simple CSV price
// lists and the NSE/BSE end-of-day "bhavcopy" CSV. Nothing here contacts an exchange.
import { BloomError, isInstrument, parseTime } from "../../shared/bloom-core.js";

const MAX_BYTES = 30 * 1024 * 1024;
const MAX_RECORDS = 100000;
function need(ok, message) {
  if (!ok) throw new BloomError("INVALID_INPUT", message);
}

export function parseCSV(text) {
  const out = [];
  let row = [],
    cell = "",
    quoted = false,
    wasQuoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') ((cell += '"'), i++);
      else quoted = false;
    } else if (c === '"' && cell === "" && !wasQuoted)
      quoted = wasQuoted = true;
    else if (c === "," || c === "\n" || c === "\r") {
      row.push(cell.trim());
      cell = "";
      wasQuoted = false;
      if (c !== ",") {
        if (c === "\r" && s[i + 1] === "\n") i++;
        if (row.some(Boolean)) out.push(row);
        row = [];
      }
    } else cell += c;
  }
  need(!quoted, "The CSV has an unclosed quote");
  row.push(cell.trim());
  if (row.some(Boolean)) out.push(row);
  return out;
}

const ALIASES = {
  symbol: [
    "instrument",
    "tckrsymb",
    "symbol",
    "tradingsymbol",
    "stock",
    "scrip",
  ],
  price: ["clspric", "price", "ltp", "last", "lastprice", "close"],
  previousClose: [
    "prvsclsgpric",
    "previousclose",
    "prevclose",
    "prevcloseprice",
  ],
  dayVolume: ["ttltradgvol", "volume", "dayvolume", "tottrdqty"],
  averageVolume: ["averagevolume", "avgvolume"],
  high52w: ["high52w", "52whigh", "52weekhigh", "52wh"],
  low52w: ["low52w", "52wlow", "52weeklow", "52wl"],
  bandPct: ["bandpct", "priceband", "band"],
  upperCircuit: ["uppercircuit", "upperband"],
  lowerCircuit: ["lowercircuit", "lowerband"],
  at: ["at", "time", "timestamp"],
  day: ["traddt"],
  series: ["sctysrs", "series"],
  exchange: ["src", "exchange"],
  code: ["fininstrmid"],
  kind: ["fininstrmtp"],
};
const EQUITY_SERIES = ["EQ", "BE", "BZ", "SM", "ST", "SZ"];

export function pricesFromCSV(text, now) {
  const [head, ...body] = parseCSV(text);
  need(head && body.length, "The CSV has no price rows");
  const keys = head.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const column = {};
  for (const [field, names] of Object.entries(ALIASES)) {
    const name = names.find((n) => keys.includes(n));
    if (name) column[field] = keys.indexOf(name);
  }
  for (const field of ["symbol", "price"])
    need(
      column[field] !== undefined,
      "The CSV needs columns for symbol and price",
    );
  const records = [];
  body.forEach((row, index) => {
    const cell = (f) => (column[f] === undefined ? "" : row[column[f]] || "");
    // A bhavcopy also lists bonds, funds and other series under the same symbols.
    if (cell("kind") && cell("kind") !== "STK") return;
    if (
      cell("series") &&
      cell("exchange") !== "BSE" &&
      !EQUITY_SERIES.includes(cell("series"))
    )
      return;
    const bhavcopy = column.day !== undefined;
    // BSE lists by scrip code. Plain symbols are read as NSE.
    const exchange = (cell("exchange") || "NSE").toUpperCase();
    const symbol = (
      bhavcopy && exchange === "BSE" ? cell("code") : cell("symbol")
    ).toUpperCase();
    const instrument = symbol.includes(":") ? symbol : exchange + ":" + symbol;
    need(
      isInstrument(instrument),
      "CSV row " + (index + 2) + " has no usable symbol",
    );
    const at =
      cell("at") || (cell("day") ? cell("day") + "T15:30:00+05:30" : now);
    const record = {
      uid: "csv-" + parseTime(at) + "-" + index,
      instrument,
      at,
      source: {
        name: bhavcopy ? exchange + " bhavcopy" : "Imported price list",
      },
      quality: instrument.startsWith("SAMPLE:")
        ? "sample"
        : bhavcopy
          ? "eod"
          : "user",
    };
    for (const f of [
      "price",
      "previousClose",
      "dayVolume",
      "averageVolume",
      "high52w",
      "low52w",
      "bandPct",
      "upperCircuit",
      "lowerCircuit",
    ]) {
      const raw = cell(f).replace(/[₹,%\s]/g, "");
      if (raw === "" || raw === "-") continue;
      need(
        Number.isFinite(+raw),
        "CSV row " + (index + 2) + ": " + cell(f) + " is not a number",
      );
      record[f] = +raw;
    }
    if (!record.price) return;
    // A share's first day has a previous close of zero.
    if (!record.previousClose) delete record.previousClose;
    records.push(record);
  });
  need(records.length, "The CSV has no usable equity prices");
  return records;
}

// Returns { records, sample, more }.
export function parseFeed(text, { kind = "quotes", now } = {}) {
  need(text.trim(), "The feed is empty");
  if (!/^\s*[[{]/.test(text.replace(/^\uFEFF/, ""))) {
    need(kind === "quotes", "News and events must be JSON");
    return { records: pricesFromCSV(text, now), sample: false, more: false };
  }
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new BloomError("INVALID_INPUT", "The feed is not valid JSON");
  }
  const records = Array.isArray(data) ? data : (data.records ?? data[kind]);
  need(Array.isArray(records), "The feed has no list of records");
  return {
    records,
    sample: data.mode === "sample" || data.sample === true,
    more: data.more === true,
  };
}

export async function fetchFeed(url, { kind, now, token, fetcher } = {}) {
  const base = new URL(url, globalThis.location?.href);
  need(/^https?:$/.test(base.protocol), "A feed address starts with https://");
  const all = [];
  let sample = false;
  for (;;) {
    const page = new URL(base);
    if (all.length) page.searchParams.set("offset", all.length);
    const response = await (fetcher || fetch)(page.href, {
      headers: token ? { Authorization: "Bearer " + token } : {},
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    need(response.ok, "The feed answered with error " + response.status);
    const text = await response.text();
    need(text.length <= MAX_BYTES, "The feed is too large");
    const part = parseFeed(text, { kind, now });
    sample ||= part.sample;
    need(
      !part.more || part.records.length,
      "The feed sent an empty page but says there is more",
    );
    for (const r of part.records) all.push(r);
    need(all.length <= MAX_RECORDS, "The feed has too many records");
    if (!part.more) return { records: all, sample };
  }
}
