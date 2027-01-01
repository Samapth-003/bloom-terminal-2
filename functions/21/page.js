import {
  BloomError, formatINR, formatIST, formatNumber, formatPercent, istDate, parseInstrument, percentChange, safeUrl,
} from "../../shared/bloom-core.js";
import { change, clear, connectFrame, download, errorText, h, mountPage, notice, storage, table, toast, unreadAlerts } from "./ui.js";
import { fetchFeed, parseFeed } from "./feeds.js";
import { checkRule, conditions, inQuietHours, run } from "./index.js";

const KINDS = ["Results", "Board meeting", "Dividend", "Bonus", "Split", "Rights", "Buyback", "AGM", "EGM", "Merger", "Listing"];
const TYPES = { price: "Price or volume", text: "Words in news and notices", event: "Reminder before a company event", breaker: "Index circuit breaker" };
const REPEAT = { daily: "At most once a day", once: "Only once", always: "Every time, 30 minutes apart" };
const FEEDS = { quotes: "Prices", news: "News", events: "Company events" };
const framed = true;

const main = mountPage({
  title: "Alerts",
  description: "Get told when a price, a price band, trading volume, a headline or a company event matches your rule.",
  segment: "equity",
});

/* ----------------------------------------------------------------- state */

let sampleSet = null;
const blank = () => ({ rules: [], state: {}, seen: [], inbox: [] });
const settings = { feeds: {}, every: 60, quiet: null, ...storage.get("alerts.settings", {}) };
let own = { ...blank(), ...storage.get("alerts.own", {}) };
let sampleBook = blank();
// "sample" shows made-up data. "own" uses the person's files and addresses.
let mode = storage.get("alerts.mode", "sample");
let data = { quotes: [], news: [], events: [], instruments: [] };
let loaded = {}; // from files, kept for this visit
let last = null;
let held = [];
let missing = []; // feeds the dashboard has not connected
let key = "";
const book = () => (mode === "sample" ? sampleBook : own);
function keep() {
  if (mode !== "own") { if (framed) storage.set("alerts.sample", sampleBook); return; }
  own.seen = own.seen.slice(-20000);
  own.inbox = own.inbox.slice(0, 300);
  if (!storage.set("alerts.own", own) && !framed) say("This browser is not letting Bloom save. Rules last until you close the page.", "warn");
}
const saveSettings = () => storage.set("alerts.settings", settings);
const now = () => (mode === "sample" && !framed ? sampleSet.now : new Date().toISOString());

/* ------------------------------------------------------------- page parts */

const message = h("div", { "aria-live": "polite" });
const say = (text, kind = "") => clear(message, text ? notice(text, kind) : null);
const inboxBox = h("div", { class: "alerts" });
const inboxCount = h("span", { class: "muted small" });
const rulesBox = h("div");
const healthBox = h("div", { class: "stack" });
const quotesBox = h("div");
const checkButton = h("button", { class: "primary", type: "button", onclick: () => check(true) }, "Check now");
const readAll = h("button", { type: "button", onclick: () => { book().inbox.forEach((a) => { a.read = true; }); keep(); drawInbox(); } }, "Mark all read");
const names = () => new Map((data.instruments ?? []).map((i) => [i.key, i.name]));
const nameOf = (i) => names().get(i) ?? i ?? "Whole market";

function drawInbox() {
  const list = book().inbox, unread = list.filter((a) => !a.read).length;
  inboxCount.textContent = list.length ? `${formatNumber(unread)} unread` : "";
  readAll.hidden = !unread;
  unreadAlerts(unread);
  if (!list.length) return clear(inboxBox, h("div", { class: "empty" }, book().rules.length ? "No alerts yet. Bloom will add them here when a rule matches." : "Add a rule to start getting alerts."));
  clear(inboxBox, list.slice(0, 100).map((a) => {
    const url = safeUrl(a.url);
    return h("article", { class: `alert${a.read ? " read" : ""}` },
      h("div", { class: "text" },
        h("h3", {}, a.urgent ? h("span", { class: "urgent" }, "Urgent: ") : null, h("span", a.url ? { translate: "no" } : {}, a.title)),
        a.message ? h("p", {}, sentence(a.message)) : null,
        h("p", { class: "meta muted small" },
          h("span", {}, a.ruleName), h("span", {}, formatIST(a.at)), a.source ? h("span", {}, url ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, a.source) : a.source) : null)),
      a.read ? null : h("button", { class: "plain", type: "button", "aria-label": `Mark read: ${a.title}`, onclick: () => { a.read = true; keep(); drawInbox(); } }, "Mark read"));
  }));
}
const PHRASES = {
  price_above: (v) => `Price at or above ${formatINR(v)}`,
  price_below: (v) => `Price at or below ${formatINR(v)}`,
  rise_pct: (v) => `Up ${v}% from previous close`,
  fall_pct: (v) => `Down ${v}% from previous close`,
  move_pct: (v) => `Up or down ${v}% from previous close`,
  near_upper_band: (v) => `Within ${v}% of the upper price band`,
  near_lower_band: (v) => `Within ${v}% of the lower price band`,
  volume_above: (v) => `${formatNumber(v)} shares traded today`,
  volume_times_average: (v) => `Volume ${v}× the average day`,
};
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);
function daysText(days) {
  const before = days.filter(Boolean).sort((a, b) => b - a);
  const list = new Intl.ListFormat("en-IN", { type: "conjunction" }).format(before.map(String));
  return [before.length ? `${list} trading ${list === "1" ? "day" : "days"} before` : null, days.includes(0) ? "on the day" : null].filter(Boolean).join(" and ");
}
function describe(r) {
  const where = r.instruments?.length ? r.instruments.map(nameOf).join(", ") : "Every company";
  const value = (c) => PHRASES[c.is]?.(c.value) ?? conditions[c.is].label;
  const what = r.type === "price" ? r.conditions.map(value).join(r.match === "any" ? ", or " : ", and ")
    : r.type === "text" ? [r.any?.length ? `any of: ${r.any.join(", ")}` : null, r.all?.length ? `all of: ${r.all.join(", ")}` : null, r.none?.length ? `without: ${r.none.join(", ")}` : null].filter(Boolean).join("; ") || "any headline"
      : r.type === "event" ? `${r.kinds?.length ? r.kinds.join(", ") : "Any event"}, ${daysText(r.daysBefore ?? [1, 0])}`
        : "10%, 15% and 20% levels";
  return `${where}. ${sentence(what)}.`;
}
function drawRules() {
  const b = book();
  if (!b.rules.length) return clear(rulesBox, h("div", { class: "empty" }, "No rules yet."));
  clear(rulesBox, b.rules.map((r, i) => h("div", { class: "rule" },
    h("div", {}, h("h3", { translate: "no" }, r.name || r.id), h("p", { class: "muted small" }, describe(r))),
    h("div", { class: "row" },
      h("label", { class: "check" }, h("input", { type: "checkbox", checked: r.enabled !== false, onchange: (e) => { r.enabled = e.target.checked; keep(); } }), h("span", {}, "On", h("span", { class: "sr" }, `: ${r.name}`))),
      h("button", { class: "plain", type: "button", "aria-label": `Edit ${r.name}`, onclick: () => edit(r) }, "Edit"),
      h("button", { class: "plain", type: "button", "aria-label": `Delete ${r.name}`, onclick: () => {
        b.rules.splice(i, 1);
        keep(); drawRules();
        toast(`Deleted ${r.name}`);
      } }, "Delete")))));
}
function drawHealth() {
  const parts = [];
  if (last) {
    const ruleName = (id) => book().rules.find((r) => r.id === id)?.name ?? id;
    if (last.stale.length) parts.push(notice(`Old prices: ${last.stale.slice(0, 5).map((s) => `${nameOf(s.instrument)} (${formatNumber(s.minutes)} min)`).join(", ")}${last.stale.length > 5 ? ` and ${last.stale.length - 5} more` : ""}.`, "warn"));
    for (const u of last.unavailable.slice(0, 5)) parts.push(notice(`"${ruleName(u.rule)}" cannot be checked${u.instrument ? ` for ${nameOf(u.instrument)}` : ""}. ${u.reason}.`, "warn"));
  }
  if (missing.length) parts.unshift(notice(`Not connected in the dashboard: ${missing.join(", ")}. Rules that need them cannot be checked.`, "warn"));
  clear(healthBox, parts);
  healthBox.hidden = !parts.length;
}
function drawQuotes() {
  const latest = new Map();
  for (const q of data.quotes) { const o = latest.get(q.instrument); if (!o || Date.parse(q.at) >= Date.parse(o.at)) latest.set(q.instrument, q); }
  clear(quotesBox, table({
    caption: "Latest prices", step: 20, empty: "No prices loaded.",
    rows: [...latest.values()],
    columns: [
      { label: "Company", sort: (q) => nameOf(q.instrument), cell: (q) => nameOf(q.instrument) },
      { label: "Price", right: true, sort: (q) => q.price, cell: (q) => formatINR(q.price) },
      { label: "Change", right: true, sort: (q) => percentChange(q.price, q.previousClose), cell: (q) => { const p = percentChange(q.price, q.previousClose); return p === null ? "–" : change(p, formatPercent(p)); } },
      { label: "Time", cell: (q) => formatIST(q.at, "short") },
    ],
  }));
}

/* -------------------------------------------------------------- checking */

async function gather(at) {
  const problems = [];
  const next = { ...data };
  for (const kind of Object.keys(FEEDS)) {
    const address = settings.feeds[kind];
    if (!address) { next[kind] = loaded[kind] ?? []; continue; }
    try {
      next[kind] = (await fetchFeed(address, { kind, now: at, token: key })).records;
    } catch (error) {
      // The last good list stays in use. Old prices are flagged by their own time.
      problems.push(`${FEEDS[kind]}: ${error instanceof BloomError ? error.message : "could not reach that address, or it does not allow this page to read it"}`);
    }
  }
  data = next;
  return problems;
}
let busy = false, timer;
async function check(asked = false) {
  if (busy) return;
  busy = true;
  checkButton.disabled = true;
  try {
    const at = now(), running = mode;
    const problems = mode === "own" && !framed ? await gather(at) : [];
    if (running !== mode) return;
    const b = book();
    const result = run({ ...data, rules: b.rules, state: b.state, seen: b.seen, now: at });
    last = result;
    b.state = result.state;
    b.seen = result.seen;
    b.inbox.unshift(...result.records.map((r) => ({ ...r, read: false })));
    keep();
    drawInbox(); drawHealth(); drawQuotes();
    say(problems.join(". "), "error");
    if (asked && !problems.length) toast(result.records.length ? `${result.records.length} new ${result.records.length === 1 ? "alert" : "alerts"}` : "Checked. Nothing new");
    if (mode === "own") await tell(result.records);
  } catch (error) {
    say(errorText(error), "error");
  } finally {
    busy = false;
    checkButton.disabled = false;
    plan();
  }
}
function plan() {
  clearTimeout(timer);
  if (mode === "own" && !framed && Object.values(settings.feeds).some(Boolean)) timer = setTimeout(check, Math.max(15, settings.every) * 1000);
}
// Phones suspend a page in the background, so check as soon as it is seen again.
document.addEventListener("visibilitychange", () => { if (!document.hidden && mode === "own" && !framed && Object.values(settings.feeds).some(Boolean)) check(); });

/* --------------------------------------------------------- notifications */

const canNotify = () => "Notification" in window && "serviceWorker" in navigator && isSecureContext;
async function show(title, body, tag) {
  const ready = await navigator.serviceWorker.ready;
  await ready.showNotification(title, { body, tag, icon: "icon-192.png" });
}
async function tell(records) {
  if (!canNotify() || Notification.permission !== "granted") return;
  const quiet = inQuietHours(Date.now(), settings.quiet);
  const go = quiet ? records.filter((r) => r.urgent) : [...held, ...records];
  held = quiet ? [...held, ...records.filter((r) => !r.urgent)] : [];
  try {
    if (go.length > 3) await show(`${go.length} new alerts`, go.slice(0, 4).map((r) => r.title).join("\n"), "bloom-many");
    else for (const r of go) await show(r.title, r.message, r.id);
  } catch { /* the alert is still in the list */ }
}
const notifyText = h("p", { class: "muted small" });
const notifyButton = h("button", { type: "button", onclick: async () => {
  const answer = await Notification.requestPermission();
  drawNotify();
  if (answer === "granted") await show("Notifications are on", "Bloom alerts will look like this.", "bloom-test").catch(() => {});
} }, "Turn on notifications");
function drawNotify() {
  const state = canNotify() ? Notification.permission : "none";
  notifyButton.hidden = state !== "default";
  notifyText.textContent = {
    granted: "Notifications are on. They arrive while this page is open, also in the background on most computers.",
    denied: "Notifications are blocked for this page. You can allow them in your browser's site settings.",
    default: "Notifications arrive while this page is open.",
    none: /iPhone|iPad/.test(navigator.userAgent) ? "On iPhone and iPad, first add this page to your Home Screen from the Share menu, then open it from there." : "This browser cannot show notifications here. Alerts still appear in the list.",
  }[state];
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

/* ------------------------------------------------------------- rule form */

const split = (text) => text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
function toInstrument(text) {
  const t = text.toUpperCase();
  const known = (data.instruments ?? []).find((i) => i.key === t || i.key.split(":")[1] === t || i.name.toUpperCase() === t);
  const k = known?.key ?? (t.includes(":") ? t : `${mode === "sample" ? "SAMPLE" : "NSE"}:${t}`);
  try { return parseInstrument(k).key; } catch { throw new BloomError("INVALID_INPUT", `"${text}" is not a symbol Bloom knows. Write it like INFY or BSE:500209`); }
}
function edit(rule = null) {
  const r = structuredClone(rule ?? { type: "price", conditions: [{ is: "price_above", value: null }] });
  const problem = h("div", { "aria-live": "assertive" });
  const input = (props) => h("input", { autocomplete: "off", ...props });
  const name = input({ value: r.name ?? "", maxlength: 80, placeholder: "For example: Triva above ₹1,500" });
  const companies = input({ value: (r.instruments ?? []).join(", "), placeholder: mode === "sample" ? "TRIVA, NAVRA" : "INFY, TCS, BSE:500209", autocapitalize: "characters", spellcheck: "false" });
  const type = h("select", { onchange: () => { r.type = type.value; fields(); } }, Object.entries(TYPES).map(([k, v]) => h("option", { value: k, selected: k === r.type }, v)));
  const urgent = h("input", { type: "checkbox", checked: r.urgent === true });
  const area = h("div", { class: "stack" }), companyLabel = h("span");
  let read;
  const fields = () => {
    companyLabel.textContent = r.type === "breaker" ? "Index, such as NIFTY 50" : "Companies, or leave empty for all";
    urgent.closest("label").hidden = r.type === "breaker";
    if (r.type === "price") {
      r.conditions ??= [{ is: "price_above", value: null }];
      const match = h("select", {}, h("option", { value: "all", selected: r.match !== "any" }, "All of these are true"), h("option", { value: "any", selected: r.match === "any" }, "Any of these is true"));
      const repeat = h("select", {}, Object.entries(REPEAT).map(([k, v]) => h("option", { value: k, selected: k === (r.repeat ?? "daily") }, v)));
      const rows = h("div", { class: "stack" }), matchLabel = h("label", {}, "Alert when", match);
      const add = h("button", { type: "button", onclick: () => { r.conditions.push({ is: "rise_pct", value: null }); draw(); rows.lastChild.querySelector("select").focus(); } }, "Add a condition");
      const draw = () => {
        matchLabel.hidden = r.conditions.length < 2;
        add.hidden = r.conditions.length >= 4;
        clear(rows, r.conditions.map((c, i) => {
          const unit = conditions[c.is].unit;
          return h("div", { class: "condition" },
            h("label", {}, `Condition ${i + 1}`, h("select", { onchange: (e) => { c.is = e.target.value; if (!conditions[c.is].unit) c.value = null; draw(); rows.children[i].querySelector("select").focus(); } }, Object.entries(conditions).map(([k, v]) => h("option", { value: k, selected: k === c.is }, v.label)))),
            unit ? h("label", {}, unit === "₹" ? "Rupees" : unit === "%" ? "Percent" : unit === "×" ? "Times" : "Shares", input({ type: "number", step: "any", min: 0, inputmode: "decimal", required: true, value: c.value ?? "", oninput: (e) => { c.value = e.target.value === "" ? null : Number(e.target.value); } })) : h("span"),
            h("button", { type: "button", class: "plain icon", "aria-label": `Remove condition ${i + 1}`, disabled: r.conditions.length < 2, onclick: () => { r.conditions.splice(i, 1); draw(); add.focus(); } }, "×"));
        }));
      };
      draw();
      clear(area, matchLabel, rows, h("div", {}, add), h("label", {}, "Repeat", repeat));
      read = () => ({ conditions: r.conditions.map((c) => (conditions[c.is].unit ? c : { is: c.is })), match: match.value, repeat: repeat.value });
    } else if (r.type === "text") {
      const any = input({ value: (r.any ?? []).join(", "), placeholder: "order win, railway" }), all = input({ value: (r.all ?? []).join(", ") }), none = input({ value: (r.none ?? []).join(", ") });
      clear(area, h("label", {}, "Any of these words or phrases, with commas between", any), h("label", {}, "Must also have all of these", all), h("label", {}, "Leave out if it has", none), h("p", { class: "muted small" }, "Whole words match, in any language. Put * at the end to match a beginning, such as merg*."));
      read = () => ({ any: split(any.value), all: split(all.value), none: split(none.value) });
    } else if (r.type === "event") {
      const boxes = KINDS.map((k) => h("input", { type: "checkbox", value: k, checked: (r.kinds ?? ["Results"]).includes(k) }));
      const days = input({ value: (r.daysBefore ?? [5, 1, 0]).join(", "), inputmode: "numeric", required: true });
      clear(area, h("fieldset", { class: "choices" }, h("legend", {}, "Events, or none for every kind"), boxes.map((b) => h("label", { class: "check" }, b, b.value))), h("label", {}, "Trading days before, 0 for the day itself", days));
      read = () => ({ kinds: boxes.filter((b) => b.checked).map((b) => b.value), daysBefore: split(days.value).map(Number) });
    } else {
      clear(area, h("p", { class: "muted small" }, "Tells you when the index reaches the 10%, 15% or 20% level, and what the exchange rules say about a halt at that time."));
      read = () => ({});
    }
  };
  const close = () => dialog.close();
  const form = formOf({ class: "stack", novalidate: true }, () => {
    try {
      const made = {
        id: rule?.id ?? `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        type: r.type, enabled: rule?.enabled ?? true, urgent: urgent.checked,
        instruments: split(companies.value).map(toInstrument), ...read(),
      };
      made.name = name.value.trim() || describe(made).slice(0, 80);
      checkRule(made);
      const b = book();
      if (rule) b.rules[b.rules.indexOf(rule)] = made; else b.rules.push(made);
      keep(); drawRules(); close();
      check(true);
    } catch (error) {
      clear(problem, notice(errorText(error).replace(/^Rule "[^"]*": /, "").replace(/^./, (c) => c.toUpperCase()), "error"));
    }
  }, h("h2", { id: "rule-title" }, rule ? "Edit rule" : "New rule"), h("label", {}, "Alert me about", type), h("label", {}, companyLabel, companies), area, h("label", {}, "Name (optional)", name), h("label", { class: "check" }, urgent, "Urgent: notify me in quiet hours too"), problem,
  h("div", { class: "row" }, h("button", { class: "primary", type: "button", "data-go": true }, "Save rule"), h("button", { type: "button", onclick: close }, "Cancel")));
  fields();
  const dialog = h("dialog", { "aria-labelledby": "rule-title", onclose: () => dialog.remove() }, form);
  main.append(dialog);
  dialog.showModal();
}

/* ------------------------------------------------------------- data panel */

function setMode(next) {
  mode = next;
  storage.set("alerts.mode", mode);
  last = null;
  data = mode === "sample" ? { ...sampleSet } : { quotes: loaded.quotes ?? [], news: loaded.news ?? [], events: loaded.events ?? [], instruments: [] };
  main.setSample(mode === "sample");
  sampleNote.hidden = mode !== "sample";
  ownButton.hidden = mode !== "sample";
  sampleButton.hidden = mode === "sample";
  drawRules(); drawInbox(); drawHealth(); drawQuotes();
}
const sampleNote = notice("You are looking at made-up companies and prices, as of 30 December 2026. Add your own prices below, or press Use my own data, to start real alerts.");
const ownButton = h("button", { type: "button", onclick: () => { setMode("own"); check(); } }, "Use my own data");
const sampleButton = h("button", { type: "button", onclick: () => { sampleBook = { ...blank(), rules: structuredClone(sampleSet.rules) }; setMode("sample"); check(); } }, "Show sample data");

const fileKind = h("select", {}, Object.entries(FEEDS).map(([k, v]) => h("option", { value: k }, v)));
const file = h("input", { type: "file", accept: ".json,.csv", onchange: async () => {
  const [f] = file.files;
  if (!f) return;
  try {
    if (f.size > 30 * 1024 * 1024) throw new BloomError("TOO_LARGE", "Choose a file smaller than 30 MB");
    const kind = fileKind.value, { records } = parseFeed(await f.text(), { kind, now: new Date(f.lastModified || Date.now()).toISOString() });
    run({ [kind]: records, rules: [] }); // refuses unusable records before they replace good ones
    loaded[kind] = records;
    settings.feeds[kind] = "";
    addresses[kind].value = "";
    saveSettings();
    setMode("own");
    await check();
    toast(`Loaded ${formatNumber(records.length)} ${FEEDS[kind].toLowerCase()} records`);
  } catch (error) { say(errorText(error), "error"); message.scrollIntoView({ block: "nearest" }); }
  file.value = "";
} });
const addresses = Object.fromEntries(Object.keys(FEEDS).map((k) => [k, h("input", { type: "url", value: settings.feeds[k] ?? "", placeholder: "https://…", autocomplete: "off" })]));
const keyInput = h("input", { type: "password", autocomplete: "off" });
const every = h("select", {}, [[15, "15 seconds"], [60, "1 minute"], [300, "5 minutes"], [900, "15 minutes"]].map(([v, t]) => h("option", { value: v, selected: v === settings.every }, t)));
const quietOn = h("input", { type: "checkbox", checked: !!settings.quiet, onchange: () => saveQuiet() });
const quietFrom = h("input", { type: "time", value: settings.quiet?.from ?? "22:00", onchange: () => saveQuiet() });
const quietTo = h("input", { type: "time", value: settings.quiet?.to ?? "07:00", onchange: () => saveQuiet() });
function saveQuiet() {
  settings.quiet = quietOn.checked && quietFrom.value && quietTo.value ? { from: quietFrom.value.slice(0, 5), to: quietTo.value.slice(0, 5) } : null;
  quietTimes.hidden = !quietOn.checked;
  saveSettings();
}
const quietTimes = h("div", { class: "form-grid", hidden: !settings.quiet }, h("label", {}, "From", quietFrom), h("label", {}, "To (India time)", quietTo));
const rulesFile = h("input", { type: "file", accept: ".json", class: "sr", tabindex: "-1", "aria-hidden": "true", onchange: async () => {
  try {
    const list = JSON.parse(await rulesFile.files[0].text()).rules;
    if (!Array.isArray(list)) throw new BloomError("INVALID_INPUT", "This file has no Bloom rules");
    list.forEach(checkRule);
    const b = book(), have = new Set(b.rules.map((r) => r.id));
    const fresh = list.filter((r) => !have.has(r.id));
    b.rules.push(...fresh);
    keep(); drawRules();
    toast(`Added ${fresh.length} ${fresh.length === 1 ? "rule" : "rules"}`);
  } catch (error) { say(error instanceof BloomError ? error.message : "This file is not valid JSON", "error"); }
  rulesFile.value = "";
} });
const section = (title, aside, ...body) => h("section", { class: "panel" }, h("header", {}, h("h2", {}, title), aside), ...body);

main.append(...[
  sampleNote, message,
  section("Your alerts", h("div", { class: "row" }, inboxCount, readAll, checkButton), inboxBox),
  healthBox,
  section("Rules", h("button", { type: "button", onclick: () => edit() }, "Add a rule"), rulesBox,
    h("div", { class: "row", style: { padding: "12px var(--pad)", "border-top": "1px solid var(--line)" } },
      h("button", { class: "plain", type: "button", onclick: () => download(`bloom-rules-${istDate(Date.now())}.json`, JSON.stringify({ rules: book().rules }, null, 2)) }, "Save rules to a file"),
      h("button", { class: "plain", type: "button", onclick: () => rulesFile.click() }, "Add rules from a file"), rulesFile)),
  section("Latest prices", null, quotesBox),
  framed ? null : section("Prices, news and events", h("div", { class: "row" }, ownButton, sampleButton), h("div", { class: "body stack" },
    h("p", { class: "muted" }, "Load a price list or an exchange end-of-day bhavcopy as CSV, or connect an address you are allowed to use. Bloom does not include an exchange feed."),
    h("div", { class: "form-grid" }, h("label", {}, "This file has", fileKind), h("label", {}, "CSV or JSON file", file)),
    h("details", {}, h("summary", { class: "button" }, "Connect addresses that update"),
      formOf({ class: "stack", novalidate: true, style: { "margin-top": "16px" } }, () => {
        for (const k of Object.keys(FEEDS)) settings.feeds[k] = addresses[k].value.trim();
        settings.every = Number(every.value);
        key = keyInput.value.trim();
        saveSettings();
        setMode("own");
        check(true);
      }, h("div", { class: "form-grid" }, Object.entries(FEEDS).map(([k, v]) => h("label", {}, v, addresses[k])), h("label", {}, "Key, not saved", keyInput), h("label", {}, "Check every", every)), h("div", {}, h("button", { type: "button", "data-go": true }, "Connect")))))),
  section("Notifications", null, h("div", { class: "body stack" }, notifyText, h("div", {}, notifyButton), h("label", { class: "check" }, quietOn, "Quiet hours"), quietTimes,
    h("p", { class: "muted small" }, "For alerts when this page is closed, run the Bloom watcher on a computer that stays on. It can send to Telegram. The steps are in the project's README.")))].filter(Boolean));

/* ----------------------------------------------------------------- start */

drawNotify();
sampleSet = await (await fetch(new URL("./sample.json", import.meta.url))).json();
sampleBook = { ...blank(), rules: structuredClone(sampleSet.rules), ...(framed ? storage.get("alerts.sample", {}) : {}) };
setMode(framed ? "sample" : mode);
connectFrame(({ input, context }) => {
  const next = context.mode === "live" ? "own" : "sample";
  if (next !== mode) setMode(next);
  data = { instruments: input.instruments ?? [], quotes: input.quotes ?? [], news: input.news ?? [], events: input.events ?? [] };
  ownButton.hidden = sampleButton.hidden = true;
  sampleNote.hidden = true;
  missing = (context.missing ?? []).map((k) => FEEDS[k]?.toLowerCase()).filter(Boolean);
  check();
});
if (!framed) check();
