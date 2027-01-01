/**
 * English and Hindi. Every screen writes English; this puts Hindi on the page, and back, without a reload.
 * A key is the English text. {0} or {name} stands for an inserted value: "{0} rows" matches "1,240 rows".
 * Text in an element marked translate="no" (headlines, messages, names) is left as its author wrote it.
 */
import { prefs } from "./prefs.js";

import { createTranslator } from "./i18n-core.js";

let lang = prefs.get("lang") === "hi" ? "hi" : "en", hindi = null, english = (s) => s;
export const getLang = () => lang;
/** For text that is not in the page, such as the window title. */
export const say = (text) => (lang === "hi" && hindi ? hindi(text) : english(text));

const ATTRS = ["placeholder", "aria-label", "title", "data-l", "alt"];
const seen = new WeakMap(); // node -> { en, shown } or, for an element, { [attribute]: { en, shown } }
const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA"]);
const off = (el) => !el || SKIP.has(el.tagName) || el.closest('[translate="no"]');
function textNode(n) {
  let s = seen.get(n);
  if (!s || s.shown !== n.data) seen.set(n, (s = { en: n.data, shown: n.data }));
  const want = say(s.en);
  if (want !== n.data) { s.shown = want; n.data = want; }
}
function attributes(el) {
  for (const a of ATTRS) {
    const v = el.getAttribute(a); if (v === null) continue;
    let all = seen.get(el); if (!all) seen.set(el, (all = {}));
    let s = all[a]; if (!s || s.shown !== v) s = all[a] = { en: v, shown: v };
    const want = say(s.en);
    if (want !== v) { s.shown = want; el.setAttribute(a, want); }
  }
}
function walk(root) {
  if (root.nodeType === 3) { if (!off(root.parentElement)) textNode(root); return; }
  if (root.nodeType !== 1 || off(root)) return;
  attributes(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => (n.nodeType === 1 && (SKIP.has(n.tagName) || n.getAttribute("translate") === "no") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
  for (let n; (n = w.nextNode());) if (n.nodeType === 3) textNode(n); else attributes(n);
}
async function load() {
  const files = await (await fetch(new URL("./words/index.json", import.meta.url))).json();
  const all = await Promise.all(files.map(async (f) => { try { return await (await fetch(new URL(f, import.meta.url))).json(); } catch { return {}; } }));
  hindi = createTranslator(Object.assign({}, ...all.reverse()));
}
export async function startLanguage() {
  const plain = await (await fetch(new URL("./words/en.json", import.meta.url))).json();
  const fixed = Object.entries(plain).map(([a, b]) => { const at = a.indexOf("{0}"); return at < 0 ? [a, "", b] : [a.slice(0, at), a.slice(at + 3), b]; });
  english = (s) => { for (const [head, tail, to] of fixed) { const k = s.trim(); if (to.includes("{0}") ? k.startsWith(head) && k.endsWith(tail) : k === head) return s.replace(k, () => to.replace("{0}", () => k.slice(head.length, k.length - tail.length))); } return s; };
  if (lang === "hi") await load();
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "childList") m.addedNodes.forEach(walk);
      else if (m.type === "characterData") { if (!off(m.target.parentElement)) textNode(m.target); }
      else if (!off(m.target)) attributes(m.target);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  walk(document.body);
}
export async function setLang(next) {
  if (next === "hi" && !hindi) await load();
  lang = next; prefs.set("lang", next); document.documentElement.lang = next;
  walk(document.body); dispatchEvent(new Event("bloom:lang"));
}
