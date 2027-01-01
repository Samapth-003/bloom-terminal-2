// Opens JSON, CSV and XLSX bytes, and writes any of the three.
import { BloomError, formatIST } from "../../shared/bloom-core.js";
import { findHeader, gridToRecords, parseCSV, run, toCSV } from "./index.js";
import { readWorkbook, writeWorkbook } from "./xlsx.js";

const TYPES = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv;charset=utf-8",
  json: "application/json",
};
export const extension = (name) => /\.([a-z]+)$/i.exec(name)?.[1].toLowerCase() ?? "";

/** Returns [{ name, records, header? }], one entry per sheet or list found. */
export async function open(name, bytes) {
  const type = extension(name);
  let sheets;
  if (type === "xlsx" || type === "xlsm") sheets = await readWorkbook(bytes);
  else if (type === "csv" || type === "tsv" || type === "txt")
    sheets = [{ name: name.replace(/\.\w+$/, ""), grid: parseCSV(decode(bytes)) }];
  else if (type === "json") return fromJSON(decode(bytes), name.replace(/\.\w+$/, ""));
  else
    throw new BloomError(
      "INVALID_INPUT",
      type === "xls" ? "Save the old .xls file as .xlsx first" : "Choose an .xlsx, .csv or .json file",
    );
  const filled = sheets.filter((s) => s.grid.some((r) => r.some((v) => v !== null && v !== "")));
  if (!filled.length) throw new BloomError("INVALID_INPUT", "The file is empty");
  return filled.map((s) => {
    const header = findHeader(s.grid);
    return { name: s.name, grid: s.grid, header, records: gridToRecords(s.grid, header) };
  });
}
function decode(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Older Excel saves CSV in the Windows code page.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
export function fromJSON(text, name = "Data") {
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new BloomError("INVALID_INPUT", "This is not valid JSON");
  }
  const isList = (v) => Array.isArray(v) && v.length && v.every((x) => x && typeof x === "object" && !Array.isArray(x));
  if (isList(data)) return [{ name, records: data }];
  if (isList(data?.records)) return [{ name, records: data.records }];
  const lists = Object.entries(data ?? {}).filter(([, v]) => isList(v));
  if (!lists.length) throw new BloomError("INVALID_INPUT", "There is no list of records in this JSON");
  return lists.map(([key, records]) => ({ name: key, records }));
}

/** sheets: [{ name, records, columns? }]. CSV and JSON hold the first sheet. */
export async function save(type, sheets, { source = "", now = null } = {}) {
  const results = sheets.map((s) => ({ name: s.name, ...run(s) }));
  if (type === "csv") return { type: TYPES.csv, body: toCSV(results[0]) };
  if (type === "json") return { type: TYPES.json, body: JSON.stringify(results[0].records, null, 2) + "\n" };
  if (type !== "xlsx") throw new BloomError("INVALID_INPUT", "Choose xlsx, csv or json");
  const sample = results.some((r) => r.summary.sample);
  const about = [
    ["Rows", results.map((r) => r.name + ": " + r.summary.rows).join(", ")],
    ["Source", source || "Not given"],
    ...(now === null ? [] : [["Exported", formatIST(now)]]),
    ["Times", "India Standard Time"],
    ["Amounts", "Plain rupees unless a column says otherwise"],
    ...(sample ? [["Sample data", "Yes. These are not real figures."]] : []),
  ];
  return { type: TYPES.xlsx, body: await writeWorkbook(results, { about }) };
}
