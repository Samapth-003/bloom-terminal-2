// Bloom 22, Excel and API. Turns any list of records into clean, typed rows. Pure rules.
import { BloomError, isDate, parseTime, toIST } from "../../shared/bloom-core.js";

const isObject = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v);
function need(ok, message) {
  if (!ok) throw new BloomError("INVALID_INPUT", message);
}

/** Names of the lists the dashboard sends, in bloom.json order. */
export const DATASETS = [
  "quotes",
  "news",
  "statements",
  "economy",
  "ownership",
  "research",
  "supplyChain",
  "events",
];
export const MAX_ROWS = 100000;
export const MAX_COLUMNS = 500;
export const FORMATS = {
  auto: "As is",
  rupees: "₹ with lakh and crore commas",
  number: "Number with lakh and crore commas",
  percent: "Percent",
};
// Fields the Bloom contract defines as rupees or percent. Anything else stays as it is.
const RUPEES = new Set([
  "price",
  "previousClose",
  "open",
  "high",
  "low",
  "close",
  "revenue",
  "profit",
  "debt",
  "equity",
  "upperCircuit",
  "lowerCircuit",
  "high52w",
  "low52w",
]);

const LABELS = { high52w: "52-week high", low52w: "52-week low", eps: "EPS" };
/** "previousClose" and "source.name" become "Previous close" and "Source name". */
export function labelFor(key) {
  if (Object.hasOwn(LABELS, key)) return LABELS[key];
  const words = key
    .replace(/[._]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, (_, a, b) => a + " " + b.toLowerCase())
    .trim();
  const text = words
    .replace(/\bpct\b/gi, "%")
    .replace(/\b(url|isin|uid)\b/gi, (w) => w.toUpperCase());
  return text ? text[0].toUpperCase() + text.slice(1) : key;
}

/** Nested objects become dotted columns. Lists become JSON text. */
export function flatten(record) {
  const out = {};
  const walk = (value, prefix, depth) => {
    for (const [k, v] of Object.entries(value)) {
      const key = prefix + k;
      if (isObject(v) && Object.keys(v).length && depth < 8) {
        walk(v, key + ".", depth + 1);
        continue;
      }
      need(
        !Object.hasOwn(out, key),
        'Two fields are both called "' + key + '"',
      );
      Object.defineProperty(out, key, {
        value: clean(v),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  };
  walk(record, "", 0);
  return out;
}
function clean(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "bigint") return String(v);
  return JSON.stringify(v) ?? null;
}

const isTime = (v) => {
  if (v.length < 17 || v[10] !== "T") return false;
  try {
    parseTime(v);
    return true;
  } catch {
    return false;
  }
};
/** number, boolean, date, time, text, or empty. Mixed columns are text, cell by cell. */
function typeOf(rows, key) {
  let type = null;
  for (const row of rows) {
    const v = row[key];
    if (v === null || v === undefined) continue;
    const t =
      typeof v !== "string"
        ? typeof v
        : isDate(v)
          ? "date"
          : isTime(v)
            ? "time"
            : "text";
    if (type === null) type = t;
    else if (type !== t) return "text";
    if (type === "text") return type;
  }
  return type ?? "empty";
}

/**
 * { records, columns?: [{ key, label?, format? }] } becomes
 * { summary, records, columns: [{ key, label, type, format }] }.
 * Without `columns`, every field found in any record is kept, in first-seen order.
 */
export function run(input) {
  need(isObject(input), "Expected an input object");
  // The dashboard sends one list per function. `dataset` picks one, else the first filled.
  if (input.records === undefined) {
    const name =
      input.dataset ??
      DATASETS.find((d) => Array.isArray(input[d]) && input[d].length) ??
      DATASETS.find((d) => Array.isArray(input[d]));
    need(DATASETS.includes(name), "Provide records to export");
    input = { ...input, records: input[name] };
  }
  need(
    Array.isArray(input.records) && input.records.every(isObject),
    "records must be a list of records",
  );
  need(input.records.length <= MAX_ROWS, "Choose 1,00,000 rows or fewer");
  const all = input.records.map(flatten);
  const found = new Set();
  for (const row of all) for (const key in row) found.add(key);
  need(found.size <= MAX_COLUMNS, "Choose 500 columns or fewer");
  let chosen = [...found].map((key) => ({ key }));
  if (input.columns !== undefined) {
    need(
      Array.isArray(input.columns) &&
        input.columns.length &&
        input.columns.every((c) => isObject(c) && typeof c.key === "string"),
      "columns must be a list, each with a key",
    );
    for (const c of input.columns) {
      need(
        !all.length || found.has(c.key),
        'No record has a field called "' + c.key + '"',
      );
      need(
        c.format === undefined || Object.hasOwn(FORMATS, c.format),
        'Unknown format for "' + c.key + '"',
      );
    }
    need(
      new Set(input.columns.map((c) => c.key)).size === input.columns.length,
      "A column is listed twice",
    );
    chosen = input.columns;
  }
  const columns = chosen.map(({ key, label, format }) => {
    const type = typeOf(all, key);
    const last = key.slice(key.lastIndexOf(".") + 1);
    return {
      key,
      label: String(label ?? "").trim() || labelFor(key),
      type,
      format:
        type !== "number"
          ? "auto"
          : (format ??
            (RUPEES.has(last)
              ? "rupees"
              : /volume$/i.test(last)
                ? "number"
                : /Pct$/.test(last)
                  ? "percent"
                  : "auto")),
    };
  });
  const records = all.map((row) =>
    Object.fromEntries(columns.map(({ key }) => [key, row[key] ?? null])),
  );
  const sample = input.records.filter((r) => r.quality === "sample").length;
  return {
    summary: {
      rows: records.length,
      columns: columns.length,
      empty: records.reduce(
        (n, r) => n + columns.filter((c) => r[c.key] === null).length,
        0,
      ),
      sample,
    },
    records,
    columns,
    notes: sample ? ["Contains sample data. These are not real figures."] : [],
  };
}

/* ------------------------------------------------------------------- CSV */

const RISKY = /^[=+\-@\t\r]/;
/**
 * CSV that opens correctly in Excel, Hindi and other scripts included. Text that a
 * spreadsheet would run as a formula gets a leading apostrophe.
 */
export function toCSV(result) {
  const cell = (v, type) => {
    if (v === null || v === undefined) return "";
    if (typeof v !== "string") return String(v);
    let s = type === "time" ? toIST(v) : v;
    if (RISKY.test(s)) s = "'" + s;
    return /[",\r\n]|^\s|\s$/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
  };
  const lines = [result.columns.map((c) => cell(c.label)).join(",")];
  for (const r of result.records)
    lines.push(result.columns.map((c) => cell(r[c.key], c.type)).join(","));
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

/** Any CSV, TSV or semicolon file to a grid of text. */
export function parseCSV(text) {
  const s = text.replace(/^\uFEFF/, "");
  const first = s.slice(0, s.search(/[\r\n]|$/)).replace(/"[^"]*"/g, "");
  const count = (c) => first.split(c).length;
  const separator = [",", "\t", ";"].reduce((a, b) =>
    count(b) > count(a) ? b : a,
  );
  const grid = [];
  let row = [],
    cell = "",
    quoted = false,
    was = false;
  const end = () => {
    row.push(
      !was || !/^'[=+\-@\t\r]/.test(cell)
        ? cell.replace(/^'(?=[=+\-@])/, "")
        : cell.slice(1),
    );
    cell = "";
    was = false;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell.trim() && !was) {
      cell = "";
      quoted = was = true;
    } else if (c === separator) end();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      end();
      grid.push(row);
      row = [];
    } else cell += c;
  }
  need(!quoted, "The CSV has an unclosed quote");
  if (cell || row.length || was) {
    end();
    grid.push(row);
  }
  return grid;
}

/* ------------------------------------------------ spreadsheet to records */

const MONTH = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const pad = (n) => String(n).padStart(2, "0");
/** 31/12/2026, 31-12-2026 and 31-Dec-2026, day first as written in India. */
function indianDate(text) {
  const m = /^(\d{1,2})[-/. ](\d{1,2}|[A-Za-z]{3})[-/. ](\d{4})$/.exec(text);
  if (!m) return null;
  const month = /\d/.test(m[2]) ? +m[2] : MONTH.indexOf(m[2].toLowerCase()) + 1;
  const date = m[3] + "-" + pad(month) + "-" + pad(m[1]);
  return isDate(date) ? date : null;
}
// 12,34,567.50 or 1,234,567.50, with an optional ₹. Codes such as 007 stay text.
function plainNumber(text) {
  const t = text.replace(/^(-?)\s*(?:₹|Rs\.?|INR)\s*/i, "$1");
  if (!/^-?(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{2,3})*,\d{3})(?:\.\d+)?$/.test(t))
    return null;
  const digits = t.replace(/[,-]/g, "");
  return digits.replace(".", "").length > 15
    ? null
    : Number(t.replaceAll(",", ""));
}

/** The header is the first row that is mostly filled with text. Broker files put titles above it. */
export function findHeader(grid) {
  const filled = (row) => row.filter((v) => v !== null && v !== "").length;
  const width = grid.slice(0, 200).reduce((w, r) => Math.max(w, filled(r)), 0);
  const i = grid
    .slice(0, 200)
    .findIndex(
      (row) =>
        filled(row) >= Math.max(1, width * 0.6) &&
        row.every(
          (v) =>
            v === null || (typeof v === "string" && plainNumber(v) === null),
        ),
    );
  return Math.max(0, i);
}

/**
 * Rows under a header to records. In text grids, a column becomes numbers or dates only
 * when every filled cell in it reads that way.
 */
export function gridToRecords(grid, header = findHeader(grid)) {
  need(grid.length && grid[header], "The sheet is empty");
  const names = new Map();
  const width = grid.reduce((w, r) => Math.max(w, r.length), 0);
  const keys = Array.from({ length: width }, (_, i) => {
    const base =
      String(grid[header][i] ?? "")
        .replace(/\s+/g, " ")
        .trim() || "Column " + (i + 1);
    let name = base;
    for (let n = 2; names.has(name); n++) name = base + " " + n;
    names.set(name, i);
    return name;
  });
  const body = grid
    .slice(header + 1)
    .filter((row) => row.some((v) => v !== null && v !== ""));
  need(body.length <= MAX_ROWS, "The sheet has more than 1,00,000 rows");
  const used = keys
    .map((k, i) => i)
    .filter(
      (i) =>
        (grid[header][i] ?? "") !== "" || body.some((r) => (r[i] ?? "") !== ""),
    );
  const readers = keys.map((_, i) => {
    const values = body
      .map((r) => r[i])
      .filter((v) => v !== null && v !== undefined && v !== "");
    if (!values.length || values.some((v) => typeof v !== "string"))
      return null;
    for (const read of [plainNumber, indianDate])
      if (values.every((v) => read(v.trim()) !== null)) return read;
    return null;
  });
  return body.map((row) =>
    Object.fromEntries(
      used.map((i) => {
        const v = row[i];
        if (v === null || v === undefined || v === "") return [keys[i], null];
        return [keys[i], readers[i] ? readers[i](v.trim()) : v];
      }),
    ),
  );
}
