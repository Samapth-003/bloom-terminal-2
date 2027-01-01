// Reads and writes Excel .xlsx files with no library. Works in browsers and Node.
import { BloomError, parseTime, toIST } from "../../shared/bloom-core.js";

function need(ok, message) {
  if (!ok) throw new BloomError("INVALID_INPUT", message);
}
const encoder = new TextEncoder();
const MAX_CELL = 32767; // Excel's limit for one cell
const MAX_UNPACKED = 400 * 1024 * 1024;
const DAY = 86400000;
const EPOCH = Date.UTC(1899, 11, 30);

/* ------------------------------------------------------------------- zip */

const CRC = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});
function crc32(bytes) {
  let c = ~0;
  for (let i = 0; i < bytes.length; i++)
    c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}
async function through(bytes, stream, limit = Infinity) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      need(false, "The file is too large when unpacked");
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
async function zip(files) {
  const parts = [],
    central = [];
  let offset = 0;
  for (const [name, text] of files) {
    const raw = encoder.encode(text);
    let body = raw,
      method = 0;
    try {
      body = await through(raw, new CompressionStream("deflate-raw"));
      method = 8;
    } catch {
      // An older browser cannot compress. An uncompressed workbook is still valid.
    }
    const title = encoder.encode(name);
    const head = new DataView(new ArrayBuffer(30));
    const entry = new DataView(new ArrayBuffer(46));
    head.setUint32(0, 0x04034b50, true);
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    // The same block of fields sits at byte 4 of one header and byte 6 of the other.
    for (const [v, at] of [
      [head, 4],
      [entry, 6],
    ]) {
      v.setUint16(at, 20, true);
      v.setUint16(at + 2, 0x800, true); // names are UTF-8
      v.setUint16(at + 4, method, true);
      v.setUint16(at + 8, 0x21, true); // fixed date, so equal input gives equal files
      v.setUint32(at + 10, crc32(raw), true);
      v.setUint32(at + 14, body.length, true);
      v.setUint32(at + 18, raw.length, true);
      v.setUint16(at + 22, title.length, true);
    }
    entry.setUint32(42, offset, true);
    parts.push(head, title, body);
    central.push(entry, title);
    offset += 30 + title.length + body.length;
  }
  const size = central.reduce((n, p) => n + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Uint8Array(
    await new Blob([...parts, ...central, end]).arrayBuffer(),
  );
}

async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  need(
    bytes.length < 4 || view.getUint32(0) !== 0xd0cf11e0,
    "This is an old .xls file or has a password. Save it as .xlsx without a password",
  );
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  need(end >= 0, "This is not an Excel .xlsx file");
  const files = new Map();
  let at = view.getUint32(end + 16, true);
  let left = MAX_UNPACKED;
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    need(
      at + 46 <= bytes.length && view.getUint32(at, true) === 0x02014b50,
      "The Excel file is damaged",
    );
    const flags = view.getUint16(at + 8, true),
      method = view.getUint16(at + 10, true),
      packed = view.getUint32(at + 20, true),
      nameLength = view.getUint16(at + 28, true),
      local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(
      bytes.subarray(at + 46, at + 46 + nameLength),
    );
    at +=
      46 +
      nameLength +
      view.getUint16(at + 30, true) +
      view.getUint16(at + 32, true);
    need(!(flags & 1), "The Excel file has a password");
    // Open a part only when it is asked for. Pictures and macros are never unpacked.
    files.set(name.replace(/^\//, ""), async () => {
      need(local + 30 <= bytes.length, "The Excel file is damaged");
      const start =
        local +
        30 +
        view.getUint16(local + 26, true) +
        view.getUint16(local + 28, true);
      const body = bytes.subarray(start, start + packed);
      need(
        method === 0 || method === 8,
        "The Excel file uses an unknown compression",
      );
      let out = body;
      if (method === 8)
        try {
          out = await through(
            body,
            new DecompressionStream("deflate-raw"),
            left,
          );
        } catch (error) {
          if (error instanceof BloomError) throw error;
          need(false, "The Excel file is damaged");
        }
      left -= out.length;
      return new TextDecoder().decode(out);
    });
  }
  return files;
}

/* ----------------------------------------------------------------- write */

// Half an emoji becomes the replacement character when the text is encoded.
const xml = (s) =>
  s
    .replace(/_x[0-9A-Fa-f]{4}_/g, (m) => "_x005F" + m)
    .replace(
      // eslint-disable-next-line no-control-regex
      /[\u0000-\u0008\u000B\u000C\u000D\u000E-\u001F\uFFFE\uFFFF]/g,
      (c) =>
        "_x" +
        c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0") +
        "_",
    )
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const attribute = xml;

export function columnName(n) {
  let s = "";
  for (n++; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// Excel groups digits by the computer's region, so lakh and crore commas are spelled out.
// Each section fits one size of number. A negative gets a single section, because Excel
// adds the minus sign by itself only there.
function indianFormat(value, symbol, decimals) {
  const tail = decimals ? "." + "0".repeat(decimals) : "";
  const unit = symbol ? '"' + symbol + '"' : "";
  const section = (pairs) =>
    unit + (pairs ? "##\\,".repeat(pairs) + "##0" : "#,##0") + tail;
  const size = (v) => {
    const digits = Math.floor(v).toString().length;
    return digits <= 5 ? 0 : Math.ceil((digits - 3) / 2);
  };
  const pairs = Math.min(8, size(Math.abs(value)));
  if (value < 0) return section(pairs);
  const top = Math.max(3, pairs);
  return (
    "[>=1" +
    "0".repeat(2 * top + 1) +
    "]" +
    section(top) +
    ";[>=1" +
    "0".repeat(2 * top - 1) +
    "]" +
    section(top - 1) +
    ";" +
    section(top > 3 ? top - 2 : 0)
  );
}

function styles() {
  const formats = new Map(),
    looks = new Map(),
    numFmts = [],
    xfs = [];
  const format = (code) => {
    if (code === "General") return 0;
    if (!formats.has(code)) {
      formats.set(code, 164 + formats.size);
      numFmts.push(
        '<numFmt numFmtId="' +
          formats.get(code) +
          '" formatCode="' +
          attribute(code) +
          '"/>',
      );
    }
    return formats.get(code);
  };
  const use = (
    code = "General",
    extra = "",
    inner = "",
    font = 0,
    fill = 0,
  ) => {
    const key = [code, extra, inner, font, fill].join("|");
    if (!looks.has(key)) {
      looks.set(key, xfs.length);
      xfs.push(
        '<xf numFmtId="' +
          format(code) +
          '" fontId="' +
          font +
          '" fillId="' +
          fill +
          '" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" ' +
          extra +
          (inner ? ' applyAlignment="1">' + inner + "</xf>" : "/>"),
      );
    }
    return looks.get(key);
  };
  use();
  return {
    use,
    xml: () =>
      HEAD +
      '<styleSheet xmlns="' +
      MAIN +
      '">' +
      (numFmts.length
        ? '<numFmts count="' +
          numFmts.length +
          '">' +
          numFmts.join("") +
          "</numFmts>"
        : "") +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF12463B"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="' +
      xfs.length +
      '">' +
      xfs.join("") +
      "</cellXfs>" +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  };
}
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006/";

/** Excel's rules for a tab name: 31 characters, none of []:*?/\ and no repeats. */
export function sheetNames(wanted) {
  const used = new Set();
  return wanted.map((raw) => {
    const base =
      String(raw ?? "")
        .replace(/[[\]:*?/\\\u0000-\u001F]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^'+|'+$/g, "") || "Sheet";
    const safe = /^history$/i.test(base) ? base + " 1" : base;
    let name = [...safe.slice(0, 31)]
      .join("")
      .replace(/[\uD800-\uDBFF]$/, "")
      .trim();
    for (let n = 2; used.has(name.toLowerCase()); n++)
      name = safe.slice(0, 30 - String(n).length).trim() + " " + n;
    used.add(name.toLowerCase());
    return name;
  });
}

function sheetXML({ columns, records }, style) {
  const header = style.use(
    "General",
    "",
    '<alignment vertical="center" wrapText="1"/>',
    1,
    2,
  );
  const text = style.use("@");
  const guarded = style.use("@", 'quotePrefix="1"');
  const date = style.use("dd\\-mmm\\-yyyy");
  const time = style.use("dd\\-mmm\\-yyyy\\ hh:mm:ss");
  const plain = style.use();
  const percent = style.use('0.00"%"');
  const string = (ref, value, where) => {
    need(
      value.length <= MAX_CELL,
      where +
        " has more text than an Excel cell can hold. Leave that column out or use CSV",
    );
    const s = /^[=+\-@]/.test(value) ? guarded : text;
    return (
      '<c r="' +
      ref +
      '" s="' +
      s +
      '" t="inlineStr"><is><t xml:space="preserve">' +
      xml(value) +
      "</t></is></c>"
    );
  };
  const letters = columns.map((_, i) => columnName(i));
  const widths = columns.map((c) => Math.min(40, c.label.length + 3));
  const rows = [
    '<row r="1" ht="22" customHeight="1">' +
      columns
        .map(
          (c, i) =>
            '<c r="' +
            letters[i] +
            '1" s="' +
            header +
            '" t="inlineStr"><is><t xml:space="preserve">' +
            xml(c.label + (c.type === "time" ? " (IST)" : "")) +
            "</t></is></c>",
        )
        .join("") +
      "</row>",
  ];
  records.forEach((record, index) => {
    const r = index + 2;
    let out = "";
    columns.forEach((c, i) => {
      const v = record[c.key];
      if (v === null || v === undefined) return;
      const ref = letters[i] + r;
      let shown = 0;
      if (typeof v === "number") {
        let s = plain;
        if (c.format === "rupees") s = style.use(indianFormat(v, "₹", 2));
        else if (c.format === "number")
          s = style.use(indianFormat(v, "", Number.isInteger(v) ? 0 : 2));
        else if (c.format === "percent") s = percent;
        out += '<c r="' + ref + '" s="' + s + '"><v>' + v + "</v></c>";
        shown = Math.max(12, Math.ceil(v.toFixed(2).length * 1.3) + 4);
      } else if (typeof v === "boolean")
        out += '<c r="' + ref + '" t="b"><v>' + +v + "</v></c>";
      else {
        // Dates are real Excel dates, in India time. Excel's calendar starts in March 1900.
        const day =
          c.type === "date" && v >= "1900-03-01"
            ? Date.parse(v + "T00:00:00Z")
            : null;
        const moment = c.type === "time" ? parseTime(v) + 330 * 60000 : null;
        const ms = day ?? (moment > Date.UTC(1900, 2, 1) ? moment : null);
        if (ms !== null) {
          out +=
            '<c r="' +
            ref +
            '" s="' +
            (day === null ? time : date) +
            '"><v>' +
            (ms - EPOCH) / DAY +
            "</v></c>";
          shown = day === null ? 22 : 13;
        } else {
          out += string(ref, v, c.label + " in row " + r);
          shown = Math.min(60, v.length + 2);
        }
      }
      if (shown > widths[i]) widths[i] = shown;
    });
    rows.push('<row r="' + r + '">' + out + "</row>");
  });
  const range = "A1:" + letters.at(-1) + (records.length + 1);
  return (
    HEAD +
    '<worksheet xmlns="' +
    MAIN +
    '"><dimension ref="' +
    range +
    '"/>' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="15"/><cols>' +
    widths
      .map(
        (w, i) =>
          '<col min="' +
          (i + 1) +
          '" max="' +
          (i + 1) +
          '" width="' +
          w +
          '" customWidth="1"/>',
      )
      .join("") +
    "</cols><sheetData>" +
    rows.join("") +
    "</sheetData>" +
    '<autoFilter ref="' +
    range +
    '"/></worksheet>'
  );
}

/**
 * Sheets are results of run() with a name: [{ name, columns, records }].
 * `about` is a list of [label, value] pairs for a last sheet that says where the data came from.
 */
export async function writeWorkbook(sheets, { about = [] } = {}) {
  need(Array.isArray(sheets) && sheets.length, "Choose at least one sheet");
  for (const s of sheets) need(s.columns?.length, "There is nothing to export");
  const all = [...sheets];
  if (about.length)
    all.push({
      name: "About this file",
      columns: [
        { key: "item", label: "Item", type: "text" },
        { key: "value", label: "Value", type: "text" },
      ],
      records: about.map(([item, value]) => ({
        item,
        value: String(value ?? ""),
      })),
    });
  const names = sheetNames(all.map((s) => s.name));
  const style = styles();
  const pages = all.map((s) => sheetXML(s, style));
  return zip([
    [
      "[Content_Types].xml",
      HEAD +
        '<Types xmlns="' +
        PACKAGE +
        'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        pages
          .map(
            (_, i) =>
              '<Override PartName="/xl/worksheets/sheet' +
              (i + 1) +
              '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
          )
          .join("") +
        "</Types>",
    ],
    [
      "_rels/.rels",
      HEAD +
        '<Relationships xmlns="' +
        PACKAGE +
        'relationships"><Relationship Id="rId1" Type="' +
        REL +
        '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ],
    [
      "xl/workbook.xml",
      HEAD +
        '<workbook xmlns="' +
        MAIN +
        '" xmlns:r="' +
        REL +
        '"><bookViews><workbookView/></bookViews><sheets>' +
        names
          .map(
            (n, i) =>
              '<sheet name="' +
              attribute(n) +
              '" sheetId="' +
              (i + 1) +
              '" r:id="rId' +
              (i + 1) +
              '"/>',
          )
          .join("") +
        "</sheets><definedNames>" +
        names
          .map(
            (n, i) =>
              '<definedName name="_xlnm._FilterDatabase" localSheetId="' +
              i +
              '" hidden="1">' +
              xml(
                "'" +
                  n.replaceAll("'", "''") +
                  "'!$A$1:$" +
                  columnName(all[i].columns.length - 1) +
                  "$" +
                  (all[i].records.length + 1),
              ) +
              "</definedName>",
          )
          .join("") +
        "</definedNames></workbook>",
    ],
    [
      "xl/_rels/workbook.xml.rels",
      HEAD +
        '<Relationships xmlns="' +
        PACKAGE +
        'relationships">' +
        names
          .map(
            (_, i) =>
              '<Relationship Id="rId' +
              (i + 1) +
              '" Type="' +
              REL +
              '/worksheet" Target="worksheets/sheet' +
              (i + 1) +
              '.xml"/>',
          )
          .join("") +
        '<Relationship Id="rId' +
        (names.length + 1) +
        '" Type="' +
        REL +
        '/styles" Target="styles.xml"/></Relationships>',
    ],
    ["xl/styles.xml", style.xml()],
    ...pages.map((p, i) => ["xl/worksheets/sheet" + (i + 1) + ".xml", p]),
  ]);
}

/* ------------------------------------------------------------------ read */

const ENTITY = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) =>
  s.replace(
    /&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g,
    (m, hex, dec, name) => {
      if (name) return ENTITY[name];
      const code = hex ? parseInt(hex, 16) : +dec;
      return code <= 0x10ffff ? String.fromCodePoint(code) : "\uFFFD";
    },
  );
const unescape = (s) =>
  decode(s).replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) =>
    String.fromCharCode(parseInt(h, 16)),
  );
const attr = (tag, name) => {
  const m = new RegExp(
    "(?:^|\\s)" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')",
  ).exec(tag);
  return m ? decode(m[1] ?? m[2]) : null;
};
// Every <name ...>inner</name> or <name .../>, whatever the namespace prefix.
function* elements(text, name) {
  const re = new RegExp(
    "<(?:\\w+:)?" +
      name +
      "((?:\\s(?:[^>\"']|\"[^\"]*\"|'[^']*')*?)?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?" +
      name +
      "\\s*>)",
    "g",
  );
  for (const m of text.matchAll(re))
    yield { tag: m[1] || "", inner: m[2] || "" };
}
// A cell's text may come in several styled runs. Phonetic hints are left out.
const textOf = (inner) =>
  [
    ...elements(
      inner.replace(/<(?:\w+:)?rPh[\s>][\s\S]*?<\/(?:\w+:)?rPh>/g, ""),
      "t",
    ),
  ]
    .map((t) => unescape(t.inner))
    .join("");

function dateKind(code) {
  const c = code
    .replace(/"[^"]*"|\\.|_.|\*./g, "")
    .replace(/\[(?![hms]+\])[^\]]*\]/gi, "")
    .split(";")[0];
  if (/\[[hms]+\]/i.test(c) || /General/i.test(c)) return null;
  const day = /[dy]/i.test(c);
  const clock = /[hs]/i.test(c);
  return day ? (clock ? "time" : "date") : null;
}
const BUILT_IN = { 14: "date", 15: "date", 16: "date", 17: "date", 22: "time" };

function excelDate(serial, kind, base1904) {
  if (serial < 0 || serial > 2958466) return null;
  let days = base1904 ? serial + 1462 : serial;
  if (!base1904 && serial < 60) days += 1; // Excel counts a 29 February 1900 that never was
  const ms = EPOCH + Math.round(days * DAY);
  const iso = new Date(ms).toISOString();
  return kind === "date" && ms % DAY === 0
    ? iso.slice(0, 10)
    : toIST(ms - 330 * 60000);
}

/** Returns [{ name, grid }]. Formulas give their last saved value and Excel errors give null. */
export async function readWorkbook(input) {
  const files = await unzip(
    input instanceof Uint8Array ? input : new Uint8Array(input),
  );
  const open = async (name) => (files.has(name) ? files.get(name)() : null);
  const rels = async (name) => {
    const slash = name.lastIndexOf("/") + 1;
    const text =
      (await open(
        name.slice(0, slash) + "_rels/" + name.slice(slash) + ".rels",
      )) ?? "";
    return [...elements(text, "Relationship")].map(({ tag }) => {
      const target = attr(tag, "Target") ?? "";
      const path = target.startsWith("/")
        ? target.slice(1)
        : name.slice(0, slash) + target;
      const parts = [];
      for (const p of path.split("/"))
        p === ".." ? parts.pop() : p !== "." && parts.push(p);
      return {
        id: attr(tag, "Id"),
        type: attr(tag, "Type") ?? "",
        path: parts.join("/"),
      };
    });
  };
  const main =
    (await rels("")).find((r) => r.type.endsWith("/officeDocument"))?.path ??
    "xl/workbook.xml";
  const book = await open(main);
  need(book, "This is not an Excel .xlsx file");
  const links = await rels(main);
  const part = async (type) => {
    const link = links.find((r) => r.type.endsWith("/" + type));
    return link ? ((await open(link.path)) ?? "") : "";
  };
  const shared = [...elements(await part("sharedStrings"), "si")].map((x) =>
    textOf(x.inner),
  );
  const css = await part("styles");
  const custom = {};
  for (const { tag } of elements(css, "numFmt"))
    custom[attr(tag, "numFmtId")] = dateKind(attr(tag, "formatCode") ?? "");
  const xfs =
    /<(?:\w+:)?cellXfs[\s>]([\s\S]*?)<\/(?:\w+:)?cellXfs>/.exec(css)?.[1] ?? "";
  const kinds = [...elements(xfs, "xf")].map(({ tag }) => {
    const id = attr(tag, "numFmtId");
    return id in custom ? custom[id] : (BUILT_IN[id] ?? null);
  });
  const base1904 = [...elements(book, "workbookPr")].some(({ tag }) =>
    /^(1|true)$/.test(attr(tag, "date1904") ?? ""),
  );
  const sheets = [];
  for (const { tag } of elements(book, "sheet")) {
    const link = links.find((r) => r.id === attr(tag, "(?:\\w+:)?id"));
    if (!link || !link.type.endsWith("/worksheet")) continue;
    const grid = [];
    const text = (await open(link.path)) ?? "";
    for (const row of elements(text, "row")) {
      const index = +(attr(row.tag, "r") ?? grid.length + 1) - 1;
      need(
        index >= grid.length - 1 && index < 1048576,
        "The Excel file is damaged",
      );
      // A far-away stray cell would otherwise create a million empty rows.
      while (grid.length < index && grid.length < 200000) grid.push([]);
      const cells = [];
      for (const cell of elements(row.inner, "c")) {
        const ref = /^[A-Z]{1,3}/.exec(attr(cell.tag, "r") ?? "")?.[0];
        const column = ref
          ? [...ref].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
          : cells.length;
        need(column < 16384, "The Excel file is damaged");
        while (cells.length < column) cells.push(null);
        const type = attr(cell.tag, "t") ?? "n";
        const raw = [...elements(cell.inner, "v")][0]?.inner ?? null;
        let value = null;
        if (type === "inlineStr") value = textOf(cell.inner);
        else if (raw === null) value = null;
        else if (type === "s") value = shared[+raw] ?? null;
        else if (type === "str" || type === "d") value = unescape(raw);
        else if (type === "b") value = raw.trim() === "1";
        else if (type === "n" && raw.trim() !== "" && Number.isFinite(+raw)) {
          const kind = kinds[+(attr(cell.tag, "s") ?? 0)];
          value = (kind && excelDate(+raw, kind, base1904)) ?? +raw;
        }
        cells[column] = value;
      }
      grid[grid.length] = cells;
      need(grid.length <= 200000, "The sheet has too many rows");
    }
    while (grid.length && !grid.at(-1).some((v) => v !== null && v !== ""))
      grid.pop();
    sheets.push({ name: attr(tag, "name") ?? "Sheet", grid });
  }
  need(sheets.length, "The Excel file has no sheets");
  return sheets;
}
