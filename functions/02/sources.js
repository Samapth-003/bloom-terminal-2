import { parseTime, safeUrl, toUTC } from "../../shared/bloom-core.js";
import { makeId } from "../../shared/import.js";
import { MARKET, classify } from "./index.js";

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—" };
const decode = (text) => text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, d, x, name) => {
  const code = d ? Number(d) : x ? parseInt(x, 16) : null;
  if (code !== null) return code > 31 && code < 0x110000 && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : " ";
  return ENTITIES[name.toLowerCase()] ?? all;
});
/** Headlines are sometimes escaped twice, so decode, drop tags, and decode again. */
const clean = (text) => decode(decode(text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
const field = (item, name) => { const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(item); return m ? clean(m[1]) : ""; };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const ZONES = { gmt: "Z", ut: "Z", utc: "Z", z: "Z", ist: "+05:30" };
/** Feed dates vary: "Thu, 31 Dec 2026 18:15:00", "31 Dec, 2026 +0530". Without a zone they are Indian time. Null when unreadable. */
export function feedTime(text) {
  const m = /(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*([+-]\d{2}:?\d{2}|[a-z]+)?/i.exec(text);
  const p = (x) => String(x).padStart(2, "0");
  try {
    if (!m) return toUTC(text.trim());
    const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
    const zone = !m[7] ? "+05:30" : ZONES[m[7].toLowerCase()] ?? (/^[+-]/.test(m[7]) ? `${m[7].slice(0, 3)}:${m[7].slice(-2)}` : "+05:30");
    return toUTC(`${m[3]}-${p(month)}-${p(m[1])}T${p(m[4] ?? 0)}:${m[5] ?? "00"}:${m[6] ?? "00"}${zone}`);
  } catch { return null; }
}

const SCRIPTS = [["hi", /\p{Script=Devanagari}/u], ["bn", /\p{Script=Bengali}/u], ["gu", /\p{Script=Gujarati}/u], ["pa", /\p{Script=Gurmukhi}/u], ["ta", /\p{Script=Tamil}/u], ["te", /\p{Script=Telugu}/u], ["kn", /\p{Script=Kannada}/u], ["ml", /\p{Script=Malayalam}/u], ["or", /\p{Script=Oriya}/u]];
/** Judged by script alone, so Marathi is marked as Hindi. It only guides fonts and screen readers. */
const languageOf = (text) => SCRIPTS.find(([, re]) => re.test(text))?.[0] ?? "en";

/** RSS text to records. `has(instrument, uid)` lets undated items keep the time they were first seen. */
export function readFeed(xml, { publisher, now, has = () => false, instrument = MARKET, country = "IN" }) {
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(xml)) throw new Error(`${publisher} did not return a news feed`);
  const out = new Map();
  for (const [, item] of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const title = field(item, "title").slice(0, 300).trim(), link = safeUrl(field(item, "link") || field(item, "guid"));
    if (!title) continue;
    const uid = makeId([publisher, link ?? title]);
    let at = feedTime(field(item, "pubDate") || field(item, "dc:date"));
    // A clock that runs ahead must not pin a story to the top for ever.
    if (at && parseTime(at) > parseTime(now) + 86400000) at = null;
    if (!at) { if (has(instrument, uid)) continue; at = toUTC(now); }
    if (!out.has(uid)) out.set(uid, { uid, instrument, at, source: { name: publisher, ...(link ? { url: link } : {}) }, quality: "reported", title, category: classify(title), country, language: languageOf(title) });
  }
  return [...out.values()];
}

const feed = (id, name, publisher, url, terms) => ({ id, name, terms, minMinutes: 10,
  fetch: async ({ get, now, has }) => readFeed(await get(url), { publisher, now, has }) });

/** Headlines, dates and links only. Full text stays with the publisher. */
export const SOURCES = [
  feed("pib", "Press Information Bureau", "Press Information Bureau", "https://www.pib.gov.in/RssMain.aspx?ModId=6&Lang=1&reg=3", "Government press releases. They may be reproduced free of charge if they are accurate and the source is named. The feed has no dates, so a story gets the time it was first seen."),
  feed("pib-hindi", "Press Information Bureau, Hindi", "Press Information Bureau", "https://www.pib.gov.in/RssMain.aspx?ModId=6&Lang=2&reg=48", "Government press releases. They may be reproduced free of charge if they are accurate and the source is named. The feed has no dates, so a story gets the time it was first seen."),
  feed("rbi", "Reserve Bank of India press releases", "Reserve Bank of India", "https://rbi.org.in/pressreleases_rss.xml", "Official feed, listed at https://www.rbi.org.in/rss. It answered with an error on 1 January 2027, after the bank changed its website. This function keeps headlines and links."),
  feed("sebi", "SEBI updates", "SEBI", "https://www.sebi.gov.in/sebirss.xml", "Official feed. SEBI allows links without permission and asks for permission by email before its text is reproduced, so only headlines and links are kept."),
];
