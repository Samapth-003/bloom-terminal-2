import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBatch } from "../../shared/bloom-core.js";
import { classify, record, repeats, search, summarize } from "../../functions/02/index.js";
import { feedTime, readFeed } from "../../functions/02/sources.js";

const s = (uid, title, more = {}) => ({ uid, instrument: "NSE:INFY", at: "2026-12-31T10:00:00+05:30", source: { name: "A" }, quality: "user", title, category: "Company", country: "IN", ...more });
const now = "2027-01-01T08:00:00Z";

test("two companies may share a story id, and repeats are found", () => {
  const rows = parseBatch(record, [s("1", "Plant opens!"), s("1", "Plant opens", { instrument: "NSE:TCS" }), s("2", "Plant opens", { at: "2026-12-20T10:00:00+05:30" })]);
  assert.equal(rows.length, 3);
  assert.equal(repeats(rows)[0].records.length, 2);
  assert.equal(summarize(rows).byInstrument["NSE:INFY"], 2);
});
test("search needs every word and works in Hindi", () => {
  const rows = parseBatch(record, [s("1", "ब्याज दरें बढ़ीं", { language: "hi" }), s("2", "Solar plant in Gujarat", { body: "First stage" })]);
  assert.equal(search(rows, { query: "ब्याज दरें" }).length, 1);
  assert.equal(search(rows, { query: "stage solar" })[0].uid, "2");
  assert.equal(search(rows, { query: "solar Kerala" }).length, 0);
  assert.equal(search(rows, { query: "  !! " }).length, 2);
});
test("summary counts are safe for odd names", () => {
  const out = summarize(parseBatch(record, [s("1", "x", { source: { name: "__proto__" } }), s("2", "x", { source: { name: "constructor" } })]));
  assert.equal(out.bySource.constructor, 1);
});
test("categories come from plain keywords", () => {
  assert.equal(classify("RBI keeps repo rate at 6%"), "Monetary policy");
  assert.equal(classify("Adjudication order in the matter of ABC"), "Regulation");
  assert.equal(classify("Bankim Chandra birth anniversary"), "Other");
});
test("feed dates are read as Indian time unless they say otherwise", () => {
  assert.equal(feedTime("Thu, 31 Dec 2026 18:15:00"), "2026-12-31T12:45:00.000Z");
  assert.equal(feedTime("Thu, 31 Dec 2026 18:15:00 GMT"), "2026-12-31T18:15:00.000Z");
  assert.equal(feedTime("31 Dec, 2026 +0530"), "2026-12-30T18:30:00.000Z");
  assert.equal(feedTime("31 Feb 2026 10:00:00"), null);
  assert.equal(feedTime("soon"), null);
});
test("a feed gives clean headlines, safe links and stable ids", () => {
  const xml = `<?xml version="1.0"?><rss version="2.0"><channel><item><title><![CDATA[Repo rate &amp; <b>growth</b>]]></title><description>long text</description><link>https://rbi.org.in/a?x=1&amp;y=2</link><pubDate>Thu, 31 Dec 2026 18:15:00</pubDate></item>
  <item><title>Undated &#8377;500</title><link>javascript:alert(1)</link></item><item><title></title></item><item><title>Far future</title><pubDate>Thu, 31 Dec 2099 10:00:00</pubDate></item></channel></rss>`;
  const rows = parseBatch(record, readFeed(xml, { publisher: "RBI", now }));
  assert.equal(rows.length, 3);
  const first = rows.find((r) => r.title === "Repo rate & growth");
  assert.equal(first.source.url, "https://rbi.org.in/a?x=1&y=2");
  assert.equal(first.body, undefined);
  const undated = rows.find((r) => r.title === "Undated ₹500");
  assert.equal(undated.source.url, undefined);
  assert.equal(undated.at, "2027-01-01T08:00:00.000Z");
  assert.ok(rows.every((r) => r.at <= "2027-01-01T08:00:00.000Z"));
  const known = new Set(rows.map((r) => r.uid));
  assert.equal(readFeed(xml, { publisher: "RBI", now: "2027-01-02T08:00:00Z", has: (_, uid) => known.has(uid) }).length, 1, "undated stories keep the time they were first seen");
  assert.throws(() => readFeed("<html>Request Rejected</html>", { publisher: "RBI", now }), /did not return/);
});
