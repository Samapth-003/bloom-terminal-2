/** The rules that turn English text into Hindi. No page, no storage, so it can be tested alone. */
const MONTH = { Jan: "जन", Feb: "फ़र", Mar: "मार्च", Apr: "अप्रैल", May: "मई", Jun: "जून", Jul: "जुल", Aug: "अग", Sep: "सित", Oct: "अक्टू", Nov: "नव", Dec: "दिस", Sept: "सित",
  January: "जनवरी", February: "फ़रवरी", March: "मार्च", April: "अप्रैल", June: "जून", July: "जुलाई", August: "अगस्त", September: "सितंबर", October: "अक्टूबर", November: "नवंबर", December: "दिसंबर" };
const DAY = { Mon: "सोम", Tue: "मंगल", Wed: "बुध", Thu: "गुरु", Fri: "शुक्र", Sat: "शनि", Sun: "रवि", Monday: "सोमवार", Tuesday: "मंगलवार", Wednesday: "बुधवार", Thursday: "गुरुवार", Friday: "शुक्रवार", Saturday: "शनिवार", Sunday: "रविवार" };
const UNIT = { "lakh crore": "लाख करोड़", crore: "करोड़", lakh: "लाख", cr: "करोड़", Cr: "करोड़", L: "लाख", "L Cr": "लाख करोड़" };
const M = Object.keys(MONTH).sort((a, b) => b.length - a.length).join("|"), D = Object.keys(DAY).sort((a, b) => b.length - a.length).join("|");
const DATE = new RegExp(`\\b(?:(${D}),? )?(\\d{1,2})( |-)(${M})\\b`, "g"), MONTH_YEAR = new RegExp(`\\b(${M})( '?\\d{2,4})\\b`, "g"), DAY_FIRST = new RegExp(`\\b(${D})\\b(?=,? \\d)`, "g");
const AMOUNT = /(\d)( ?)(lakh crore|crore|lakh|L Cr|Cr|cr|L)(?![\w])/g;
const ONLY_VALUES = /^[\s\d₹.,:%+\-−–—()/×x*▲▼↑↓★☆=<>'"]*$/;

/** Builds a translator from { "English": "हिन्दी" }. Pure, so it can be tested without a page. */
export function createTranslator(dictionary) {
  const exact = new Map(), first = new Map(), loose = [], cache = new Map();
  for (const [en, hi] of Object.entries(dictionary)) {
    if (!/\{\w+\}/.test(en)) { exact.set(en, hi); continue; }
    const names = [], literal = en.split(/\{\w+\}/), re = en.replace(/\{(\w+)\}|[.*+?^${}()|[\]\\]/g, (m, n) => (n !== undefined ? (names.push(n), "([\\s\\S]+?)") : `\\${m}`));
    const p = { re: new RegExp(`^${re}$`), names, hi, weight: literal.join("").length, hold: literal.reduce((a, b) => (b.trim().length > a.length ? b.trim() : a), "") };
    const head = /^(\S+)\s/.exec(literal[0])?.[1];
    if (head) (first.get(head) ?? first.set(head, []).get(head)).push(p); else loose.push(p);
  }
  for (const l of [loose, ...first.values()]) l.sort((a, b) => b.weight - a.weight);
  const values = (s) => s.replace(DATE, (_, d, n, gap, m) => `${d ? DAY[d] + ", " : ""}${n}${gap}${MONTH[m]}`).replace(MONTH_YEAR, (_, m, y) => MONTH[m] + y).replace(DAY_FIRST, (_, d) => DAY[d]).replace(AMOUNT, (_, n, gap, u) => `${n} ${UNIT[u]}`);
  const fill = (p, m, depth) => p.hi.replace(/\{(\w+)\}/g, (_, n) => { const v = m[p.names.indexOf(n) + 1] ?? ""; return find(v, depth + 1) ?? values(v); });
  // "{0} of {1}" would fit almost any sentence, so a pattern of a few letters only joins names, values and known text.
  const short = (v, depth) => v.split(/\s+/).length <= 4 && !/[.?!]\s/.test(v) && !/^(the|a|an|its|their|your|this|that|and|or)\s/i.test(v) || find(v, depth + 1) !== null && !/[.?!] /.test(v) && v.split(/\s+/).length <= 12;
  function find(s, depth = 0) {
    if (!s || ONLY_VALUES.test(s)) return s;
    const hit = exact.get(s); if (hit !== undefined) return hit;
    if (depth > 4) return null;
    for (const p of first.get(s.slice(0, (s.search(/\s/) + 1 || s.length + 1) - 1)) ?? []) { const m = p.re.exec(s); if (m) return fill(p, m, depth); }
    for (const p of loose) { if (!s.includes(p.hold)) continue; const m = p.re.exec(s); if (m && (p.weight > 12 || m.slice(1).every((v) => short(v, depth)))) return fill(p, m, depth); }
    const end = /^(.*[^.:,?!\s])([.:,])$/s.exec(s);
    if (end) { const a = find(end[1], depth + 1); if (a !== null) return a + (end[2] === "." ? "।" : end[2]); }
    for (const [cut, join] of [[/(?<=[.?!]) (?=\S)/, " "], ["\n", "\n"], [". ", "। "], ["; ", "; "], [", ", ", "]]) { // several sentences, or a list
      const parts = s.split(cut); if (parts.length < 2) continue;
      const done = parts.map((x) => find(x, depth + 1));
      if (done.some((x, i) => x !== null && x !== parts[i])) return done.map((x, i) => x ?? values(parts[i])).join(join);
    }
    const lower = s[0] >= "a" && s[0] <= "z" ? exact.get(s[0].toUpperCase() + s.slice(1)) : exact.get(s[0].toLowerCase() + s.slice(1));
    if (lower !== undefined) return lower;
    const v = values(s); return v === s ? null : v;
  }
  return (text) => {
    const [, before, s, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
    if (!s || ONLY_VALUES.test(s)) return text;
    let out = cache.get(s);
    if (out === undefined) { if (cache.size > 30000) cache.clear(); out = find(s) ?? s; cache.set(s, out); }
    return before + out + after;
  };
}

