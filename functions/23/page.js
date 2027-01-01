import { BloomError, formatIST, formatNumber, formatQuarter, safeUrl, toUTC, fromIST } from "../../shared/bloom-core.js";
import { clear, connectFrame, errorText, h, mountPage, notice, storage, toast } from "./ui.js";
import { checkAnswer, createIndex, evidencePack, KINDS } from "./index.js";
import { fromText } from "./documents.js";
import { words } from "./words.js";

const LISTS = ["news", "research", "events", "statements", "documents"];
const EXAMPLES = ["chip design", "Triva profit Q2 FY27", "When are Koshi results?", "सौर संयंत्र"];
const framed = true;
const main = mountPage({
  title: "Research",
  description: "Ask in English or Hindi. Bloom finds the passages that answer, and shows where each one came from.",
});

let sampleSet = null, live = null;
let own = storage.get("research.own", { news: [], research: [], events: [], statements: [], documents: [], instruments: [] });
const hasOwn = () => LISTS.some((k) => own[k]?.length);
let useOwn = hasOwn() && !framed;
let index = null, result = null;

const message = h("div", { "aria-live": "polite" });
const query = h("input", { type: "search", maxlength: 500, autocomplete: "off", enterkeyhint: "search", placeholder: "A company, a topic or a question" });
const kind = h("select", { onchange: () => search() }, h("option", { value: "" }, "Everything"), Object.entries(KINDS).map(([k, v]) => h("option", { value: k }, v)));
const company = h("select", { onchange: () => search() });
const from = h("input", { type: "date", onchange: () => search() });
const to = h("input", { type: "date", onchange: () => search() });
const missingBox = h("div", { "aria-live": "polite" });
const output = h("div", { class: "stack", style: { gap: "20px" } });
const assistant = h("div");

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

/* ---------------------------------------------------------------- search */

function rebuild() {
  if (live) live.documents = own.documents ?? [];
  const data = live ?? (useOwn ? { ...own, instruments: own.instruments?.length ? own.instruments : [] } : sampleSet);
  index = createIndex(data);
  const before = company.value, keys = new Set(LISTS.flatMap((k) => (data[k] ?? []).map((r) => r.instrument)).filter(Boolean));
  const names = new Map((data.instruments ?? []).map((i) => [i.key, i.name]));
  clear(company, h("option", { value: "" }, "Every company"), [...keys].sort().map((k) => h("option", { value: k }, names.get(k) ?? k)));
  company.value = keys.has(before) ? before : "";
  main.setSample(LISTS.some((k) => (data[k] ?? []).some((r) => r.quality === "sample")));
  drawLibrary();
}
function search() {
  clear(message);
  if (!query.value.trim()) { result = null; clear(output, examples()); clear(assistant); return; }
  try {
    const options = {
      query: query.value, limit: 20,
      ...(kind.value ? { kinds: [kind.value] } : {}),
      ...(company.value ? { instrument: company.value } : {}),
      ...(from.value ? { from: toUTC(fromIST(from.value)) } : {}),
      ...(to.value ? { to: toUTC(fromIST(to.value, "23:59")) } : {}),
    };
    result = index.search(options);
    // The dashboard chooses a company by itself, so a question about something else must still find its answer.
    if (company.value && !result.answer) {
      const wider = index.search({ ...options, instrument: null });
      if (wider.answer) result = { ...wider, notes: [`Nothing about ${company.selectedOptions[0].textContent} answers this, so every company was searched.`, ...wider.notes] };
    }
    draw();
  } catch (error) {
    clear(message, notice(errorText(error), "error"));
  }
}
const examples = () => (live || useOwn ? null : h("div", { class: "try" }, h("span", { class: "muted small", style: { "align-self": "center" } }, "Try:"), EXAMPLES.map((q) => h("button", { type: "button", onclick: () => { query.value = q; search(); } }, q))));

/** The text with the words that matched marked, built from text nodes only. */
function marked(text, matched) {
  const want = new Set(matched.flatMap((m) => words(m).map((w) => w.word)));
  const out = [];
  let at = 0;
  for (const w of words(text)) if (want.has(w.word)) { out.push(text.slice(at, w.start), h("mark", {}, text.slice(w.start, w.end))); at = w.end; }
  out.push(text.slice(at));
  return out;
}
const sourceLink = (s) => { const url = safeUrl(s.url); return url ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, s.name) : h("span", {}, s.name); };
function draw() {
  const { records, answer, notes, summary } = result;
  const go = (n) => { const el = document.getElementById(`source-${n}`); el.scrollIntoView({ block: "center" }); el.focus({ preventScroll: true }); };
  clear(output,
    answer ? h("section", { class: "panel" }, h("header", {}, h("h2", {}, answer.length === 1 ? "Best match" : "Best matches")), h("div", { class: "answer" }, answer.map((a) =>
      h("div", {}, h("h3", { translate: "no" }, a.title), h("p", {}, a.text === a.title ? null : marked(a.text, records[a.source - 1].matched), " ", h("a", { class: "cite", href: `#source-${a.source}`, "aria-label": `Go to source ${a.source}`, onclick: (e) => { e.preventDefault(); go(a.source); } }, `[${a.source}]`)))))) : null,
    notes.length ? h("div", { class: "stack", style: { gap: "8px" } }, notice(notes.join(" "), answer ? "" : "warn")) : null,
    records.length ? h("section", { class: "panel" },
      h("header", {}, h("h2", {}, "Sources"), h("span", { class: "muted small" }, `${formatNumber(summary.matches)} of ${formatNumber(summary.indexed)} records match${summary.matches > summary.shown ? `, best ${summary.shown} shown` : ""}`)),
      h("div", {}, records.map((r) => h("article", { class: "result", id: `source-${r.rank}`, tabindex: "-1" },
        h("span", { class: "number" }, `[${r.rank}]`),
        h("div", {}, h("h3", { translate: "no" }, marked(r.title, r.matched)), r.excerpt === r.title ? null : h("p", { translate: "no" }, marked(r.excerpt, r.matched)),
          r.eventAt ? h("p", {}, h("strong", {}, "When: "), formatIST(r.eventAt)) : null,
          h("p", { class: "meta muted small" }, h("span", {}, KINDS[r.kind]), sourceLink(r.source), h("span", {}, formatIST(r.at)), r.text === "figures" ? h("span", {}, "Figures laid out by Bloom") : null),
          r.comparedWith ? h("p", { class: "meta muted small" }, h("span", {}, `Compared with ${formatQuarter(r.comparedWith.period)}:`), sourceLink(r.comparedWith.source), h("span", {}, formatIST(r.comparedWith.at))) : null))))) : null);
  drawAssistant();
}

/* ------------------------------------------------------- AI assistant tools */

function drawAssistant() {
  if (!result.records.length) return clear(assistant);
  const kept = result, asked = query.value;
  const box = h("textarea", { rows: 6, placeholder: "Paste the assistant's answer here" });
  const report = h("div", { "aria-live": "polite" });
  const packText = h("textarea", { rows: 8, readonly: true, hidden: true, "aria-label": "Sources to copy" });
  clear(assistant, h("section", { class: "panel" }, h("header", {}, h("h2", {}, "Use these sources with an AI assistant")), h("div", { class: "body stack" },
    h("p", { class: "muted" }, "Copy the question and its sources into any AI assistant, then paste the answer back. Bloom checks each sentence for a real source, and for numbers and quotations that are in it."),
    h("div", {}, h("button", { type: "button", onclick: async () => {
      const text = evidencePack(asked, kept);
      try { await navigator.clipboard.writeText(text); toast("Copied"); } catch {
        packText.hidden = false; packText.value = text; packText.focus(); packText.select();
        toast("Copy the selected text");
      }
    } }, "Copy question and sources")), packText,
    h("label", {}, "Answer to check", box),
    h("div", {}, h("button", { type: "button", onclick: () => {
      try {
        const r = checkAnswer(box.value, kept);
        clear(report, notice(r.ok ? `All ${r.checked} ${r.checked === 1 ? "sentence passes" : "sentences pass"}. Still read the sources: this check cannot judge meaning.` : `${r.failed} of ${r.checked} ${r.checked === 1 ? "sentence needs" : "sentences need"} a second look.`, r.ok ? "" : "warn"),
          r.checks.map((c) => h("div", { class: "verdict" }, h("p", {}, c.sentence), h("p", { class: `small ${c.ok ? "up" : "down"}` }, c.ok ? "✓ Found in the source" : `✗ ${c.problems.join(". ")}`))));
      } catch (error) { clear(report, notice(errorText(error), "error")); }
    } }, "Check the answer")), report)));
}

/* --------------------------------------------------------------- library */

const library = h("div", { class: "stack" });
function drawLibrary() {
  if (framed) {
    const n = own.documents?.length ?? 0;
    if (live) live.documents = own.documents ?? [];
    return clear(library, h("p", { class: "muted" }, n ? `${formatNumber(n)} parts of your own documents are searched too. They stay on this device.` : "Add your own notes, articles or annual reports to search them together with everything else."),
      n ? h("div", {}, h("button", { type: "button", onclick: () => { own.documents = []; storage.remove("research.own"); drawLibrary(); rebuild(); search(); toast("Your documents were removed from this device"); } }, "Remove my documents")) : null);
  }
  const counts = LISTS.filter((k) => own[k]?.length).map((k) => `${formatNumber(own[k].length)} ${{ news: "news", research: "research", events: "events", statements: "results", documents: "parts of your documents" }[k]}`);
  clear(library,
    h("p", { class: "muted" }, useOwn ? `Searching your own sources: ${counts.join(", ")}. They stay on this device.` : "Searching made-up sample data. Add your own sources to search those instead."),
    hasOwn() ? h("div", { class: "row" },
      h("button", { type: "button", onclick: () => { useOwn = !useOwn; rebuild(); search(); } }, useOwn ? "Search the sample data" : "Search my sources"),
      h("button", { type: "button", onclick: () => { if (!removeReady) { removeReady = true; drawLibrary(); setTimeout(() => { removeReady = false; drawLibrary(); }, 6000); return; } removeReady = false; storage.remove("research.own"); own = { news: [], research: [], events: [], statements: [], documents: [], instruments: [] }; useOwn = false; rebuild(); search(); toast("Your sources were removed from this device"); } }, removeReady ? "Press again to remove them" : "Remove my sources")) : null);
}
let removeReady = false;
function addRecords(next) {
  const merged = { ...own };
  for (const k of [...LISTS, "instruments"]) {
    const seen = new Map((own[k] ?? []).map((r) => [r.key ?? JSON.stringify([r.instrument ?? null, r.uid]), r]));
    for (const r of next[k] ?? []) seen.set(r.key ?? JSON.stringify([r.instrument ?? null, r.uid]), r);
    merged[k] = [...seen.values()];
  }
  createIndex(merged); // refuses bad records before they replace good ones
  own = merged;
  useOwn = true;
  if (!storage.set("research.own", own)) toast("Too large to save here. It stays until you close the page");
  rebuild();
  search();
}
const file = h("input", { type: "file", accept: ".txt,.md,.json", multiple: true, onchange: async () => {
  clear(message);
  let count = 0;
  for (const f of file.files) {
    try {
      if (f.size > 20 * 1024 * 1024) throw new BloomError("TOO_LARGE", "Choose files smaller than 20 MB");
      const text = await f.text();
      if (/\.json$/i.test(f.name)) {
        let data;
        try { data = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { throw new BloomError("INVALID_INPUT", "This is not valid JSON"); }
        if (!LISTS.some((k) => Array.isArray(data?.[k]))) throw new BloomError("INVALID_INPUT", `Name the lists inside it: ${LISTS.join(", ")}`);
        addRecords(data);
      } else addRecords({ documents: fromText(text, { id: `file-${f.name.replace(/[^\w.-]/g, "_").slice(0, 50)}`, title: f.name.replace(/\.\w+$/, ""), source: f.name, at: new Date(f.lastModified || Date.now()).toISOString() }) });
      count++;
    } catch (error) { clear(message, notice(`${f.name}: ${errorText(error)}`, "error")); message.scrollIntoView({ block: "nearest" }); }
  }
  if (count) toast(`Added ${count} ${count === 1 ? "file" : "files"}`);
  file.value = "";
} });
const noteTitle = h("input", { maxlength: 200, required: true }), noteSource = h("input", { maxlength: 120, required: true, placeholder: "Who published it" }), noteText = h("textarea", { rows: 6, required: true }), noteDate = h("input", { type: "date", required: true });
const noteForm = formOf({ class: "stack", style: { "margin-top": "16px" } }, () => {
  try {
    addRecords({ documents: fromText(noteText.value, { id: `note-${Date.now().toString(36)}`, title: noteTitle.value.trim(), source: noteSource.value.trim(), at: toUTC(fromIST(noteDate.value, "12:00")) }) });
    noteForm.reset();
    toast("Added");
  } catch (error) { toast(errorText(error)); }
}, h("div", { class: "form-grid" }, h("label", {}, "Title", noteTitle), h("label", {}, "Source", noteSource), h("label", {}, "Date published", noteDate)), h("label", {}, "Text", noteText), h("div", {}, h("button", { type: "button", "data-go": true }, "Add this text")));

main.append(...[
  formOf({ class: "ask", role: "search" }, () => { search(); query.blur(); }, h("label", {}, "What do you want to know?", query), h("button", { class: "primary", type: "button", "data-go": true }, "Search")),
  h("details", {}, h("summary", { class: "button" }, "Narrow the search"), h("div", { class: "form-grid", style: { "margin-top": "12px" } }, h("label", {}, "Kind", kind), h("label", {}, "Company", company), h("label", {}, "From", from), h("label", {}, "To", to))),
  message, missingBox, output, assistant,
  h("section", { class: "panel" }, h("header", {}, h("h2", {}, "Your documents")), h("div", { class: "body stack" }, library,
    h("label", {}, "Add text files, or a JSON file of Bloom records", file),
    h("details", {}, h("summary", { class: "button" }, "Paste an article or a note"), noteForm)))].filter(Boolean));

sampleSet = await (await fetch(new URL("./sample.json", import.meta.url))).json();
rebuild();
search();
connectFrame(({ input, context }) => {
  live = { news: input.news ?? [], research: input.research ?? [], events: input.events ?? [], statements: input.statements ?? [], instruments: input.instruments ?? [] };
  const missing = (context.missing ?? []).map((k) => KINDS[k]?.toLowerCase()).filter(Boolean);
  clear(missingBox, missing.length ? notice(`Not connected in the dashboard, so not searched: ${missing.join(", ")}.`, "warn") : null);
  const before = company.value;
  try { rebuild(); } catch (error) { return clear(message, notice(errorText(error), "error")); }
  if (context.instrument && !before && [...company.options].some((o) => o.value === context.instrument)) company.value = context.instrument;
  search();
});

