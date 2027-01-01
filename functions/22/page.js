import { BloomError, formatINR, formatIST, formatDate, formatNumber, formatPercent } from "../../shared/bloom-core.js";
import { clear, connectFrame, download, errorText, h, mountPage, notice, storage, table, toast } from "./ui.js";
import { fetchAll } from "./api.js";
import { fromJSON, open, save } from "./convert.js";
import { DATASETS, FORMATS, flatten, gridToRecords, run } from "./index.js";

const MAX_FILE = 50 * 1024 * 1024;
const NAMES = { quotes: "Prices", news: "News", statements: "Results", economy: "Economy", ownership: "Ownership", research: "Research", supplyChain: "Supply chain", events: "Events" };

const state = { sheets: [], active: 0, source: "", together: true };
const main = mountPage({
  title: "Excel and API",
  description: "Open a file or a data address, choose the columns, and save a clean Excel, CSV or JSON file. Files stay on this device.",
  sample: false,
});
const message = h("div", { "aria-live": "polite" });
const work = h("div", { class: "stack", style: { gap: "20px" } });

function use(sheets, source) {
  state.sheets = sheets.map((s) => ({ ...s, columns: null }));
  state.active = 0;
  state.source = source;
  clear(message);
  draw();
}
async function attempt(button, task) {
  button.disabled = true;
  try {
    await task();
  } catch (error) {
    clear(message, notice(errorText(error), "error"));
    message.scrollIntoView({ block: "nearest" });
  } finally {
    button.disabled = false;
  }
}

/**
 * A form that also works in the dashboard, where a sandboxed frame may not submit forms.
 * The button marked data-go and the Enter key both call `act`.
 */
function formOf(props, act, ...children) {
  const form = h("form", { ...props, onsubmit: (e) => e.preventDefault(), onkeydown: (e) => {
    if (e.key !== "Enter" || e.isComposing || e.target.tagName !== "INPUT" || e.target.type === "checkbox") return;
    e.preventDefault();
    go();
  } }, ...children);
  const go = () => { if (props.novalidate || form.reportValidity()) act(); };
  form.addEventListener("click", (e) => { if (e.target.closest("[data-go]")) go(); });
  return form;
}

/* ---------------------------------------------------------------- source */

const file = h("input", { type: "file", accept: ".xlsx,.xlsm,.csv,.tsv,.json", onchange: () => attempt(file, async () => {
  const [f] = file.files;
  if (!f) return;
  if (f.size > MAX_FILE) return clear(message, notice("Choose a file smaller than 50 MB", "error"));
  use(await open(f.name, new Uint8Array(await f.arrayBuffer())), f.name);
  file.value = "";
}) });
const address = h("input", { type: "url", inputmode: "url", placeholder: "https://…/v2/view", value: storage.get("excel.address", ""), autocomplete: "off" });
const key = h("input", { type: "password", autocomplete: "off", placeholder: "Only if it needs one" });
const pasted = h("textarea", { rows: 5, placeholder: '[{ "symbol": "…", "price": 100 }]' });
const loadAddress = h("button", { type: "button", "data-go": true }, "Get data");
const sampleButton = h("button", { type: "button", onclick: () => attempt(sampleButton, async () => {
  const response = await fetch(new URL("./sample.json", import.meta.url));
  use(fromJSON(await response.text()), "Bloom sample data");
}) }, "Try with sample data");

const source = h("section", { class: "panel" },
  h("header", {}, h("h2", {}, "Choose the data"), sampleButton),
  h("div", { class: "body stack" },
    h("label", {}, "Excel, CSV or JSON file", file),
    h("details", {}, h("summary", { class: "button" }, "Get it from an address"),
      formOf({ class: "form-grid", novalidate: true, style: { "margin-top": "16px" } }, () => {
        attempt(loadAddress, async () => {
          const result = await fetchAll(address.value.trim(), { key: key.value.trim() });
          storage.set("excel.address", address.value.trim());
          use([{ name: "Data", records: result.records }], new URL(address.value.trim()).host);
        });
      }, h("label", {}, "Address", address), h("label", {}, "Key (not saved)", key), loadAddress)),
    h("details", {}, h("summary", { class: "button" }, "Paste JSON"),
      h("div", { class: "stack", style: { "margin-top": "16px" } }, h("label", {}, "JSON", pasted),
        h("div", {}, h("button", { type: "button", onclick: (e) => attempt(e.target, async () => use(fromJSON(pasted.value), "Pasted data")) }, "Use this"))))));

/* --------------------------------------------------------------- columns */

const shown = (column, value) => {
  if (value === null) return "–";
  if (typeof value === "number") {
    if (column.format === "rupees") return formatINR(value);
    if (column.format === "number") return formatNumber(value, Number.isInteger(value) ? 0 : 2);
    if (column.format === "percent") return formatPercent(value, { plus: false });
    return String(value);
  }
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (column.type === "time") return formatIST(value);
  if (column.type === "date") return formatDate(value);
  return value;
};

function draw() {
  const sheet = state.sheets[state.active];
  if (!sheet) return clear(work);
  let full;
  try {
    full = run({ records: sheet.records });
  } catch (error) {
    return clear(work, tabs(), notice(errorText(error), "error"));
  }
  sheet.columns ??= full.columns.map((c) => ({ ...c, on: true }));
  main.setSample(full.summary.sample > 0);
  clear(work, tabs(), savePanel(), previewPanel(sheet), columnPanel(sheet));
}
function tabs() {
  if (state.sheets.length < 2) return null;
  return h("div", { class: "tabs", role: "group", "aria-label": "Sheets" }, state.sheets.map((s, i) =>
    h("button", { type: "button", "aria-pressed": String(i === state.active), onclick: () => { state.active = i; draw(); work.querySelector(".tabs [aria-pressed=true]").focus(); } }, s.name)));
}
function columnPanel(sheet) {
  const list = h("div", { class: "columns-list" });
  const count = h("span", { class: "muted small" });
  const update = () => { count.textContent = `${sheet.columns.filter((c) => c.on).length} of ${sheet.columns.length} chosen`; refresh(sheet); };
  const rows = (focus) => {
    clear(list, sheet.columns.map((c, i) => {
      const move = (by) => {
        sheet.columns.splice(i + by, 0, ...sheet.columns.splice(i, 1));
        rows([i + by, by]);
        refresh(sheet);
      };
      const arrow = (by, text) => h("button", { type: "button", class: "plain icon", "data-by": by, disabled: i + by < 0 || i + by >= sheet.columns.length, "aria-label": `Move ${c.label} ${text}`, onclick: () => move(by) }, by < 0 ? "↑" : "↓");
      const kind = { time: "Time, shown in IST", date: "Date", boolean: "True or false", empty: "Empty", text: "Text" }[c.type];
      return h("div", { class: "column" },
        h("label", { class: "tap" }, h("input", { type: "checkbox", checked: c.on, "aria-label": `Include ${c.label}`, onchange: (e) => { c.on = e.target.checked; update(); } })),
        h("input", { value: c.label, maxlength: 120, "aria-label": `Name for ${c.key}`, oninput: (e) => { c.label = e.target.value; refresh(sheet); } }),
        c.type === "number"
          ? h("select", { class: "kind", "aria-label": `Format for ${c.label}`, onchange: (e) => { c.format = e.target.value; refresh(sheet); } }, Object.entries(FORMATS).map(([k, v]) => h("option", { value: k, selected: k === c.format }, v)))
          : h("span", { class: "kind muted small" }, kind),
        h("span", { class: "moves" }, arrow(-1, "up"), arrow(1, "down")));
    }));
    if (focus) {
      const row = list.children[focus[0]];
      const wanted = row.querySelector(`[data-by="${focus[1]}"]`);
      (wanted.disabled ? row.querySelector(`[data-by="${-focus[1]}"]`) : wanted).focus();
    }
  };
  rows();
  queueMicrotask(update);
  const header = sheet.grid
    ? h("label", { style: { "max-width": "220px" } }, "Column names are in row", h("input", { type: "number", min: 1, max: sheet.grid.length, value: sheet.header + 1, onchange: (e) => {
      const n = Number(e.target.value) - 1;
      if (!Number.isInteger(n) || n < 0 || n >= sheet.grid.length) { e.target.value = sheet.header + 1; return toast("Choose a row that exists in the sheet"); }
      try { sheet.records = gridToRecords(sheet.grid, n); } catch (error) { return toast(errorText(error)); }
      sheet.header = n;
      sheet.columns = null;
      draw();
    } }))
    : null;
  const all = (on) => { sheet.columns.forEach((c) => { c.on = on; }); rows(); update(); };
  return h("section", { class: "panel" },
    h("header", {}, h("h2", {}, "Change the columns"), count),
    h("div", { class: "body stack" }, header,
      h("div", { class: "row" }, h("button", { type: "button", onclick: () => all(true) }, "Choose all"), h("button", { type: "button", onclick: () => all(false) }, "Clear")), list));
}

let previewBox, timer;
const chosen = (sheet) => sheet.columns.filter((c) => c.on).map(({ key: k, label, format, type }) => ({ key: k, label, ...(type === "number" ? { format } : {}) }));
function refresh(sheet) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const columns = sheet.columns.filter((c) => c.on);
    if (!columns.length) return clear(previewBox, h("div", { class: "empty" }, "Choose at least one column."));
    clear(previewBox, table({
      caption: "Preview",
      step: 10,
      rows: sheet.records.slice(0, 50).map(flatten),
      columns: columns.map((c) => ({ label: c.label || c.key, right: c.type === "number", cell: (r) => shown(c, r[c.key] ?? null) })),
    }));
  }, 60);
}
function previewPanel(sheet) {
  previewBox = h("div", { class: "preview" });
  const n = sheet.records.length;
  return h("section", { class: "panel" }, h("header", {}, h("h2", {}, "Preview"), h("span", { class: "muted small" }, `${formatNumber(n)} ${n === 1 ? "row" : "rows"}${n > 50 ? ", first 50 shown" : ""}`)), previewBox);
}
function savePanel() {
  const many = state.sheets.length > 1;
  const button = (type, label, primary) => {
    const b = h("button", { type: "button", class: primary ? "primary" : null, onclick: () => attempt(b, async () => {
      const list = type === "xlsx" && many && state.together ? state.sheets : [state.sheets[state.active]];
      const ready = list.map((s) => {
        const columns = s.columns ? chosen(s) : undefined;
        if (columns && !columns.length) throw new BloomError("INVALID_INPUT", `Choose at least one column for ${s.name}`);
        return { name: s.name, records: s.records, columns };
      });
      const out = await save(type, ready, { source: state.source, now: Date.now() });
      const name = (many && list.length > 1 ? "Bloom" : list[0].name).replace(/[^\p{L}\p{M}\p{N} _-]+/gu, " ").trim().slice(0, 60) || "Bloom";
      download(`${name}.${type}`, out.body, out.type);
      toast(`${name}.${type} is ready`);
    }) }, label);
    return b;
  };
  return h("section", { class: "panel" }, h("header", {}, h("h2", {}, "Save")), h("div", { class: "body stack" },
    many ? h("label", { class: "check" }, h("input", { type: "checkbox", checked: state.together, onchange: (e) => { state.together = e.target.checked; } }), "Put all sheets in one Excel file") : null,
    h("div", { class: "row" }, button("xlsx", "Save Excel", true), button("csv", "Save CSV"), button("json", "Save JSON")),
    h("p", { class: "muted small" }, "CSV and JSON save the sheet you are looking at.")));
}

const missingBox = h("div", { "aria-live": "polite" });
main.append(source, message, missingBox, work);
connectFrame(({ input, context }) => {
  const missing = (context.missing ?? []).map((k) => NAMES[k]?.toLowerCase()).filter(Boolean);
  clear(missingBox, missing.length ? notice(`Not connected in the dashboard, so not listed: ${missing.join(", ")}.`, "warn") : null);
  const sheets = DATASETS.filter((d) => input[d]?.length).map((d) => ({ name: NAMES[d], records: input[d] }));
  if (input.records?.length) sheets.unshift({ name: "Data", records: input.records });
  // A refresh from the dashboard must not undo column choices or replace an opened file.
  if (!sheets.length || (state.source && state.source !== "Bloom")) return;
  const old = new Map(state.sheets.map((s) => [s.name, s.columns]));
  const active = state.sheets[state.active]?.name;
  const unchanged = JSON.stringify(sheets.map((s) => s.records)) === JSON.stringify(state.sheets.map((s) => s.records));
  if (unchanged) return;
  state.source = "Bloom";
  state.sheets = sheets.map((s) => {
    const columns = old.get(s.name);
    if (!columns) return { ...s, columns: null };
    const kept = new Map(columns.map((c) => [c.key, c]));
    const fresh = run({ records: s.records }).columns;
    return { ...s, columns: [...columns.filter((c) => fresh.some((f) => f.key === c.key)), ...fresh.filter((f) => !kept.has(f.key)).map((c) => ({ ...c, on: true }))] };
  });
  state.active = Math.max(0, state.sheets.findIndex((s) => s.name === active));
  draw();
});

