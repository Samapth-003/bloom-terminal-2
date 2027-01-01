import { BloomError, formatIST, toIST } from "./bloom-core.js";
import { badge, clear, download, errorText, h, notice, readFile, toCSV, toast } from "./ui.js";
import { flatten, importRows, templateColumns, toRecord } from "./import.js";

/** The page's view of its records. They live in the terminal, so every other function sees what is added here. */
function createWorkspace(ui) {
  const ws = new EventTarget();
  Object.assign(ws, { records: [], place: "empty",
    take(records, place) { ws.records = records; ws.place = place; ws.dispatchEvent(new Event("change")); },
    add: (rows) => ui.saveThroughDashboard(rows),
    reset: () => ui.removeMine() });
  return ws;
}

/* --------------------------------------------------------------------- forms */

const words = (name) => { const t = name.replace(/([A-Z])/g, " $1").toLowerCase(); return t[0].toUpperCase() + t.slice(1); };
let fieldId = 0;

/** A form made from the record's own rules. `fields` lists what to ask, with plain labels. */
export function recordForm({ rules, fields, defaults = {}, instruments = [], submit = "Add record", onsubmit }) {
  const { properties, required } = rules.record.schema;
  const inputs = new Map(), id = (fieldId += 1);
  const problem = h("div", { "aria-live": "polite" });
  const rows = Object.entries(fields).map(([name, given]) => {
    const f = typeof given === "string" ? { label: given } : given, rule = properties[name] ?? { type: "string" };
    const must = f.required ?? required.includes(name);
    const list = rule.description === "EXCHANGE:SYMBOL" && instruments.length ? `names-${id}` : null;
    const value = defaults[name] ?? "";
    const input = rule.enum ? h("select", { name, required: must }, must ? null : h("option", { value: "" }, "Not given"), rule.enum.map((x) => h("option", { value: x, selected: x === value }, f.names?.[x] ?? x)))
      : rule.type === "boolean" ? h("select", { name }, [["", "Not given"], ["yes", "Yes"], ["no", "No"]].map(([v, t]) => h("option", { value: v }, t)))
        : f.long ? h("textarea", { name, rows: 4, required: must, maxlength: rule.maxLength }, value)
          : h("input", { name, value, required: must, list, autocomplete: "off", maxlength: rule.maxLength ?? null,
            type: rule.format === "date-time" ? "datetime-local" : rule.format === "date" ? "date" : rule.format === "uri" ? "url" : "text",
            inputmode: rule.type === "number" || rule.type === "integer" ? ((rule.minimum ?? rule.exclusiveMinimum ?? -1) < 0 ? "text" : "decimal") : null,
            autocapitalize: list ? "characters" : null, placeholder: f.example ?? null });
    inputs.set(name, { input, f });
    return h("label", { style: f.long ? { "grid-column": "1 / -1" } : null }, h("span", {}, f.label ?? words(name), must ? null : h("span", { class: "muted" }, " (optional)")), input);
  });
  const button = h("button", { class: "primary", type: "submit" }, submit);
  const form = h("form", { class: "stack", novalidate: true, onsubmit: async (event) => {
    event.preventDefault();
    clear(problem);
    const row = {};
    for (const [name, { input, f }] of inputs) {
      input.removeAttribute("aria-invalid");
      if (input.value.trim() !== "") row[f.crore ? `${name} (crore)` : name] = input.value;
    }
    button.disabled = true;
    try {
      for (const [name, { input, f }] of inputs) if (input.required && !input.value.trim()) throw new BloomError("INVALID_INPUT", `${f.label ?? words(name)} is needed`, { field: name });
      await onsubmit(row);
      for (const [name, { input, f }] of inputs) if (!f.keep) input.value = defaults[name] ?? (input.tagName === "SELECT" ? input.options[0].value : "");
    } catch (error) {
      const bad = inputs.get(String(error.details?.field ?? "").replace(/\[.*/, ""))?.input;
      bad?.setAttribute("aria-invalid", "true");
      clear(problem, notice(errorText(error).replace(/^Record 1: /, ""), "error"));
      bad?.focus();
      if (!(error instanceof BloomError)) console.error(error);
    } finally { button.disabled = false; }
  } }, h("div", { class: "form-grid" }, rows), instruments.length ? h("datalist", { id: `names-${id}` }, instruments.map((x) => h("option", { value: x }))) : null, problem, h("div", {}, button));
  return form;
}

/* --------------------------------------------------------------- data section */

const PLACES = {
  sample: "You are looking at invented sample data. Real records you add here are kept apart from it.",
  official: "These records come with the terminal from public sources. Each one names its source and date.",
  device: "What you add is kept in this browser, on this device only, and every other tool can use it.",
  empty: "Nothing has been added yet. What you add here is kept on this device, and every other tool can use it.",
};

function dataPanel({ ws, manifest, rules, form, about, sources = [] }) {
  const status = h("div", { class: "stack" }), actions = h("div", { class: "row" }), result = h("div", { "aria-live": "polite" });
  const say = (r, note = "") => {
    const text = `${r.received} ${r.received === 1 ? "record" : "records"} read, ${r.changed} new or changed.${r.companies ? ` ${r.companies} new ${r.companies === 1 ? "company was" : "companies were"} added to your list.` : ""}${r.nowLive ? " The terminal now shows your real data." : ""} ${note}`.trim();
    clear(result, notice(text)); toast(text);
  };
  const picker = h("input", { type: "file", accept: ".csv,.json,text/csv,application/json", class: "sr", tabindex: "-1", "aria-hidden": "true", onchange: async () => {
    const [file] = picker.files;
    picker.value = "";
    if (!file) return;
    try {
      const { rows, note } = importRows(rules, await readFile(file), { now: null });
      say(await ws.add(rows), note);
    } catch (error) { clear(result, notice(errorText(error), "error")); if (!(error instanceof BloomError)) console.error(error); }
  } });
  const name = manifest.repository;
  const draw = () => {
    clear(status, h("p", {}, PLACES[ws.place]));
    clear(actions, h("button", { type: "button", onclick: () => picker.click() }, "Import CSV or JSON"),
      h("button", { type: "button", class: "plain", onclick: () => download(`${name}-template.csv`, toCSV(templateColumns(rules), []), "text/csv") }, "Blank CSV"),
      ws.records.length ? h("button", { type: "button", class: "plain", onclick: () => { const cols = Object.keys(rules.record.schema.properties).flatMap((k) => (k === "source" ? ["source", "sourceUrl"] : [k])); download(`${name}.csv`, toCSV(cols, ws.records.map(flatten)), "text/csv"); } }, "Download CSV") : null,
      ws.records.length ? h("button", { type: "button", class: "plain", onclick: () => download(`${name}.json`, JSON.stringify(ws.records, null, 1)) }, "Download JSON") : null,
      ws.hasMine ? h("button", { type: "button", class: "plain", onclick: remove }, "Delete my records") : null);
  };
  let armed = 0;
  const remove = async (event) => {
    if (Date.now() - armed > 6000) { armed = Date.now(); event.target.textContent = "Press again to delete"; return; }
    armed = 0;
    await ws.reset(); clear(result, notice("Your records were deleted from this browser."));
  };
  const formBox = form ? h("details", { class: "as-table" }, h("summary", {}, form.title ?? "Add a record by hand"), h("div", { style: { padding: "12px 0" } }, recordForm({ rules, ...form, onsubmit: async (row) => say(await ws.add([toRecord(rules, row, { now: toIST(Date.now()) })])) }))) : null;
  ws.addEventListener("change", draw);
  draw();
  return h("section", { class: "panel", "aria-label": "Your data" }, h("header", {}, h("h2", {}, "Your data")),
    h("div", { class: "body stack" }, status, actions, picker, result, formBox,
      about || sources.length ? h("details", { class: "as-table" }, h("summary", {}, "Where can real data come from?"), h("div", { class: "stack", style: { "padding-block": "8px" } }, about, sources.map((s) => h("p", {}, h("b", {}, `${s.name}. `), s.terms)))) : null));
}

/* ---------------------------------------------------------------------- page */

/** The page starter, tied to one function's place in the terminal. `draw(ws)` fills the page each time the records change. */
export function dataKit(ui, manifest) {
  function startPage({ rules, draw, form, about, sources }) {
    const main = ui.mountPage({ title: manifest.title, description: manifest.description });
    const body = h("div", { class: "stack", style: { gap: "20px" } }, h("p", { class: "muted" }, "Loading"));
    const ws = createWorkspace(ui);
    let context = {}, composing = false, waiting = false;
    main.append(body);
    /** Redraws without disturbing someone who is typing: same field, same cursor, and never in the middle of an Indic or other composed character. */
    const paint = () => {
      if (composing) { waiting = true; return; }
      const active = body.contains(document.activeElement) ? document.activeElement : null;
      const spot = active?.name ? { selector: `${active.tagName.toLowerCase()}[name="${CSS.escape(active.name)}"]`, start: active.selectionStart, end: active.selectionEnd } : null;
      try { clear(body, draw(ws, context)); } catch (error) { if (!(error instanceof BloomError)) console.error(error); clear(body, notice(errorText(error), "error")); }
      const again = spot && body.querySelector(spot.selector);
      if (!again) return;
      again.focus({ preventScroll: true });
      try { if (typeof spot.start === "number") again.setSelectionRange(spot.start, spot.end); } catch { /* Not a text field. */ }
    };
    body.addEventListener("compositionstart", () => { composing = true; });
    body.addEventListener("compositionend", () => { composing = false; if (waiting) { waiting = false; setTimeout(paint); } });
    ws.addEventListener("change", paint);
    main.append(dataPanel({ ws, manifest, rules, form, about, sources }));
    ui.connectFrame(({ input, context: next }) => { context = next; ws.hasMine = next.hasMine; ws.take(input.records ?? [], next.place); });
    return ws;
  }
  /** Keeps what the reader picked while records refresh around it. */
  const remember = (name, fallback) => ({ get: () => ui.storage.get(name, fallback), set: (v) => ui.storage.set(name, v) });
  return { startPage, remember };
}

/* -------------------------------------------------------------- small pieces */

export const symbol = (key) => key.slice(key.indexOf(":") + 1);
/** Instruments present in the records, most recent first use not needed: alphabetical is easier to scan. */
export const instrumentsOf = (records, pick = (r) => r.instrument) => [...new Set(records.map(pick))].sort();
export const panel = (title, body, { side, flush = false } = {}) => h("section", { class: "panel" }, h("header", {}, h("h2", {}, title), side ?? null), flush ? body : h("div", { class: "body" }, body));
export const choose = (label, options, value, onchange) => h("label", {}, label, h("select", { name: `choose ${label}`, onchange: (e) => onchange(e.target.value) }, options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h("option", { value: v, selected: v === value }, t); })));
export const facts = (pairs) => h("dl", { class: "facts" }, pairs.filter(Boolean).map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", { class: "num" }, v))));
export const sourceLine = (r) => h("p", { class: "small muted" }, "Source: ", sourceLink(r.source), `, ${formatIST(r.at)}`);
export const sourceLink = (source) => (source.url ? h("a", { href: source.url, target: "_blank", rel: "noopener noreferrer" }, source.name) : source.name);
/** A search box that keeps its focus: only `update` redraws, never the box. */
export const searchBox = (label, value, oninput) => h("label", {}, label, h("input", { type: "search", name: "search", value, autocomplete: "off", oninput: (e) => oninput(e.target.value) }));
export { badge, toCSV };
