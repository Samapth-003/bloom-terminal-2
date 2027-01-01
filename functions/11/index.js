import { defineRecord, f } from "../../shared/bloom-core.js";

/** A research abstract you wrote or may lawfully keep. It holds no rating or target price. */
export const record = defineRecord({
  title: f.text(300),
  abstract: f.text(5000),
  author: f.text(120),
  tags: f.list(f.text(40), 12, 1),
  registration: f.optional(f.pattern(/^INH\d{9}$/, "use a SEBI research analyst number: INH and nine digits")),
  disclosure: f.optional(f.text(2000)),
  language: f.optional(f.pattern(/^[a-z]{2,3}$/, "use a language code such as en or hi")),
});
export const identity = (r) => [r.title, r.author, r.at];

const fold = (text) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** Counts that ignore letter case but show the spelling used most recently. */
function tally(lists) {
  const n = new Map();
  for (const list of lists) {
    for (const [key, label] of new Map(list.map((x) => [fold(x), x]))) {
      const row = n.get(key) ?? n.set(key, { name: label, count: 0 }).get(key);
      row.count += 1;
    }
  }
  return [...n.values()].sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1));
}

export function summarize(records) {
  return {
    total: records.length,
    latest: records[0]?.at ?? null,
    authors: tally(records.map((r) => [r.author])),
    topics: tally(records.map((r) => r.tags)),
    instruments: tally(records.map((r) => [r.instrument])),
    sources: tally(records.map((r) => [r.source.name])),
    withoutRegistration: records.filter((r) => !r.registration).length,
  };
}

/** Every word must match. Title and topic matches come before matches in the text. */
export function search(records, { query = "", author, tag, instrument } = {}) {
  const words = fold(query).split(" ").filter(Boolean);
  const scored = [];
  for (const r of records) {
    if (author && fold(r.author) !== fold(author)) continue;
    if (tag && !r.tags.some((t) => fold(t) === fold(tag))) continue;
    if (instrument && r.instrument !== instrument) continue;
    const fields = [[fold(r.title), 5], [fold(r.tags.join(" ")), 4], [fold(`${r.author} ${r.instrument} ${r.source.name}`), 2], [fold(r.abstract), 1]];
    let score = 0;
    const all = words.every((w) => {
      const s = fields.reduce((sum, [text, weight]) => sum + (text.includes(w) ? weight : 0), 0);
      score += s;
      return s > 0;
    });
    if (all) scored.push({ r, score });
  }
  return scored.sort((a, b) => b.score - a.score || Date.parse(b.r.at) - Date.parse(a.r.at) || (a.r.uid < b.r.uid ? -1 : 1)).map((x) => x.r);
}
