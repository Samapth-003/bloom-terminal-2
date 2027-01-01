import { BloomError, isDate, toUTC } from "./bloom-core.js";

/** Turns rows typed by people, or read from a CSV file, into contract records. Pure: no page, no network. */

const key = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const pad = (n) => String(n).padStart(2, "0");

/** Dates are read day first, as in India. A time without an offset is taken as IST. Anything unclear is returned unchanged and then rejected. */
export function readTime(text, dateOnly = false) {
  const t = String(text).trim();
  const m = /^(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}))(?:[T ]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
  if (!m) return t;
  const date = m[1] ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : `${m[6]}-${pad(m[5])}-${pad(m[4])}`;
  if (!isDate(date)) return t;
  return dateOnly ? date : `${date}T${pad(m[7] ?? 0)}:${m[8] ?? "00"}:${m[9] ?? "00"}+05:30`;
}

/** 12,34,567.50 and ₹340 are fine. Words are returned unchanged and then rejected. */
export function readNumber(text) {
  const t = String(text).replace(/[₹%\s]/g, "").replace(/\u2212/g, "-").replace(/^\((.+)\)$/, "-$1");
  const plain = /^[+-]?\d{1,3}(,\d{2,3})*(\.\d+)?$/.test(t) ? t.replaceAll(",", "") : t;
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(plain) ? Number(plain) : text;
}

/** RELIANCE becomes NSE:RELIANCE, and 500325 becomes BSE:500325. */
export function readInstrument(text) {
  const t = String(text).trim().toUpperCase();
  if (t.includes(":") || !t) return t;
  return /^\d{6}$/.test(t) ? `BSE:${t}` : `NSE:${t}`;
}

/** Scale a number of crore or lakh to rupees without adding floating-point dust. */
const scaled = (n, unit) => (typeof n === "number" ? Number(`${n}e${unit}`) : n);

function convert(rule, value, name) {
  if (typeof value !== "string") return value;
  const text = value.replace(/^'(?=[=+\-@])/, "");
  if (rule.description === "EXCHANGE:SYMBOL") return readInstrument(text);
  if (rule.type === "number" || rule.type === "integer") return readNumber(text);
  if (rule.type === "boolean") return /^(true|yes|y|1)$/i.test(text) ? true : /^(false|no|n|0)$/i.test(text) ? false : text;
  if (rule.type === "array") {
    try { const list = JSON.parse(text); if (Array.isArray(list)) return list; } catch { /* Plain text. */ }
    return text.split(";").map((x) => x.trim()).filter(Boolean);
  }
  if (rule.format === "date-time") return readTime(text);
  if (rule.format === "date") return readTime(text, true);
  if (rule.enum) return rule.enum.find((x) => key(String(x)) === key(text)) ?? text;
  if (name === "period") return text.toUpperCase().replace(/^Q([1-4])\s*FY\s*(?:20)?(\d{2})$/, "FY20$2-Q$1");
  return text;
}

/** A repeatable id, so importing the same file twice changes nothing. */
export function makeId(parts) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const ch of JSON.stringify(parts.map((x) => x ?? null))) {
    const c = ch.codePointAt(0);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `r-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/**
 * One loose row to one record. Columns match field names without regard to case, spaces or dashes.
 * "revenue (crore)" and "revenue (lakh)" are converted to rupees. Extra columns are an error, so a misspelt name is noticed.
 */
export function toRecord(rules, row, { now } = {}) {
  const props = rules.record.schema.properties;
  const names = new Map(Object.keys(props).map((k) => [key(k), k]));
  const out = {};
  let sourceName, sourceUrl;
  for (const [title, raw] of Object.entries(row)) {
    if (raw === "" || raw === null || raw === undefined) continue;
    const unit = /\((crores?|cr|lakhs?)\)\s*$/i.exec(title);
    const plain = key(unit ? title.slice(0, unit.index) : title);
    if (plain === "source" && typeof raw === "string") { sourceName = raw; continue; }
    if (plain === "sourcename") { sourceName = raw; continue; }
    if (plain === "sourceurl" || plain === "url" || plain === "link") { sourceUrl = raw; continue; }
    const name = names.get(plain) ?? (["symbol", "ticker", "company"].includes(plain) && props.instrument ? "instrument" : title);
    const value = props[name] ? convert(props[name], raw, name) : raw;
    out[name] = unit ? scaled(value, /^l/i.test(unit[1]) ? 5 : 7) : value;
  }
  if (!out.source) out.source = { name: sourceName ?? "Entered by you", ...(sourceUrl ? { url: sourceUrl } : {}) };
  if (!out.at && now) out.at = now;
  if (!out.quality) out.quality = String(out.instrument).startsWith("SAMPLE:") ? "sample" : "user";
  if (rules.record.subject === "country" && !out.country) out.country = "IN";
  if (!out.uid) {
    let at = out.at;
    try { at = toUTC(out.at); } catch { /* Reported by validation. */ }
    const plain = { ...out, at };
    out.uid = makeId([out.instrument ?? out.country, ...(rules.identity ? rules.identity(plain) : Object.entries(plain).sort(([a], [b]) => (a < b ? -1 : 1)).flat())]);
  }
  return out;
}

/** Rows from a file to records. An official file layout is recognised by its columns. */
export function importRows(rules, data, options = {}) {
  const rows = Array.isArray(data) ? data : data?.records;
  if (!Array.isArray(rows) || !rows.length) throw new BloomError("INVALID_INPUT", "The file has no records");
  if (rows.some((r) => r === null || typeof r !== "object" || Array.isArray(r))) throw new BloomError("INVALID_INPUT", "Every record must be an object");
  const special = rules.importers?.find((x) => x.matches(Object.keys(rows[0])));
  if (special) return special.read(rows);
  return { rows: rows.map((r) => toRecord(rules, r, options)), note: "" };
}

/** Column names for a blank CSV the user can fill in. */
export const templateColumns = (rules) => Object.keys(rules.record.schema.properties)
  .filter((k) => !["uid", "quality"].includes(k)).flatMap((k) => (k === "source" ? ["source", "sourceUrl"] : [k]));

/** Records to flat rows that importRows can read back. */
export const flatten = (r) => Object.fromEntries(Object.entries(r).flatMap(([k, v]) => (k === "source" ? [["source", v.name], ["sourceUrl", v.url ?? ""]]
  : [[k, Array.isArray(v) ? v.join("; ") : v]])));

