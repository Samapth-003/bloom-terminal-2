import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { checkAnswer, createIndex, evidencePack, run } from "../../functions/23/index.js";
import { fromText } from "../../functions/23/documents.js";
import { sentences, words } from "../../functions/23/words.js";
import { parseManifest } from "../../shared/bloom-core.js";
import { createService, listen } from "../support/bloom-service.js";

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"));
const sample = read("../../functions/23/sample.json");
const index = createIndex(sample);
const ask = (query, o) => index.search({ query, ...o });
const story = (uid, title, body = "", extra = {}) => ({ uid, instrument: "NSE:AAA", at: "2026-12-01T10:00:00Z", source: { name: "Wire" }, quality: "reported", title, body, ...extra });
const over = (news, query, extra) => run({ news, query, ...extra });

test("finds the sample story and keeps its source, time and exact words", () => {
  const r = run(sample);
  const origin = sample.news.find((n) => n.uid === r.records[0].uid);
  assert.equal(r.records[0].source.name, origin.source.name);
  assert.equal(r.records[0].at, origin.at);
  assert.ok(origin.body.includes(r.records[0].excerpt));
  assert.equal(r.answer[0].source, 1);
});
test("every copied passage is an exact part of its record", () => {
  const all = new Map(["news", "research", "events"].flatMap((k) => sample[k].map((r) => [k + r.uid, [r.title, r.body, r.abstract, r.detail].filter(Boolean)])));
  for (const q of ["quarterly results", "solar expansion", "monitoring", "बैटरी", "सौर"])
    for (const r of ask(q, { limit: 50 }).records)
      if (r.text === "copied") assert.ok(all.get(r.kind + r.uid).some((t) => t.includes(r.excerpt)), q);
});
test("same input, same output, input untouched", () => {
  const copy = structuredClone(sample);
  assert.deepEqual(run(sample), run(sample));
  assert.deepEqual(sample, copy);
});
test("no match gives no answer and names the missing words", () => {
  const r = ask("quantum hotels");
  assert.equal(r.answer, null);
  assert.deepEqual(r.records, []);
  assert.match(r.notes.join(" "), /quantum, hotels/);
  assert.equal(ask("the and").answer, null);
  assert.equal(ask("").answer, null);
});
test("a partial match is shown but is not called an answer", () => {
  const r = ask("chip xylophone zebra");
  assert.ok(r.records.length);
  assert.equal(r.answer, null);
  assert.match(r.notes[0], /No source covers/);
});

test("quarter and company are read from the question", () => {
  for (const q of ["Triva profit Q2 FY27", "TRIVA profit q2 fy2027"]) {
    const r = ask(q);
    assert.deepEqual(r.records.map((x) => x.title), ["Triva Systems results, Q2 FY27, consolidated"]);
  }
  assert.equal(ask("Triva profit Q4 FY20").records.length, 0);
});
test("figures come from the filing, in crore, compared with the same basis a year earlier", () => {
  const base = { uid: "a", instrument: "NSE:AAA", at: "2026-10-30T10:00:00Z", source: { name: "Filing" }, period: "FY2027-Q2", basis: "consolidated", revenue: 1.1e9, profit: 9e7 };
  const old = { ...base, uid: "b", at: "2025-10-30T10:00:00Z", period: "FY2026-Q2", revenue: 1e9, profit: 1e8 };
  const go = (statements) => run({ statements, query: "profit Q2 FY27" }).records[0];
  const r = go([base, old]);
  assert.equal(r.excerpt, "Revenue ₹110.00 crore (+10.00% from a year earlier). Profit ₹9.00 crore (-10.00% from a year earlier).");
  assert.equal(r.text, "figures");
  assert.equal(r.comparedWith.uid, "b");
  assert.equal(go([base, { ...old, basis: "standalone" }]).comparedWith, undefined);
  assert.doesNotMatch(go([base, { ...old, profit: -5 }]).excerpt, /Profit[^.]*\.\d\d crore \(/);
});
test("newer figures come first when no quarter is named", () => {
  assert.match(ask("Navra revenue").records[0].title, /Q2 FY27/);
});
test("Hindi, romanised Hindi and English find the same things", () => {
  assert.equal(ask("सौर संयंत्र").records[0].source.name, "नमूना समाचार");
  assert.ok(ask("सौर").records.some((r) => /solar/.test(r.title)));
  assert.match(ask("Triva ka munafa kitna hai").records[0].title, /Triva Systems results/);
});
test("asking for the latest favours new records", () => {
  const news = [story("old", "Order win order win", "", { at: "2025-01-01T00:00:00Z" }), story("new", "Order win in Pune today")];
  assert.equal(over(news, "latest order win").records[0].uid, "new");
});
test("quotation marks need the exact phrase", () => {
  const news = [story("1", "Green bond issue"), story("2", "Bond for green plants")];
  assert.deepEqual(over(news, '"green bond"').records.map((r) => r.uid), ["1"]);
  assert.equal(over(news, "green bond").records.length, 2);
});
test("filters: company, kind and dates", () => {
  const r = ask("results", { instrument: "SAMPLE:KOSHI", kinds: ["events"], from: "2026-01-01T00:00:00Z", limit: 50 });
  assert.ok(r.records.length);
  assert.ok(r.records.every((x) => x.instrument === "SAMPLE:KOSHI" && x.kind === "events"));
  assert.ok(r.records.some((x) => x.eventAt));
  assert.equal(ask("results", { to: "2000-01-01T00:00:00Z" }).records.length, 0);
});
test("one story filed under two companies is one source", () => {
  const news = [story("1", "Joint venture signed"), story("2", "Joint venture signed", "", { instrument: "NSE:BBB" })];
  const r = over(news, "venture");
  assert.equal(r.records.length, 1);
  assert.deepEqual(r.records[0].instruments, ["NSE:AAA", "NSE:BBB"]);
  assert.equal(over(news, "venture", { instrument: "NSE:BBB" }).records.length, 1);
});
test("a headline without a body still works", () => {
  const r = over([story("1", "RBI holds the repo rate", undefined)], "repo rate");
  assert.equal(r.records[0].excerpt, "RBI holds the repo rate");
});
test("bad input is refused plainly", () => {
  for (const bad of [null, {}, { news: {} }, { news: [{}] }, { news: [story("1", "")] }, { news: [story("1", "x", "", { at: "yesterday" })] }, { news: [], kinds: ["x"] }, { news: [], query: 5 }, { news: [], limit: 0 }])
    assert.throws(() => run(bad), { code: "INVALID_INPUT" }, JSON.stringify(bad));
});

test("sentences keep abbreviations and decimals whole", () => {
  const t = "Profit was Rs. 4.5 crore. Tata Co. grew! क्या हुआ। ठीक";
  assert.deepEqual(sentences(t).map(([a, b]) => t.slice(a, b)), ["Profit was Rs. 4.5 crore.", "Tata Co. grew!", "क्या हुआ।", "ठीक"]);
  assert.deepEqual(words("M&M FY27 results").map((w) => w.word), ["m&m", "fy2027", "result"]);
});

test("the pack for an AI assistant carries numbered sources and rules", () => {
  const r = ask("chip design");
  const text = evidencePack("chip design", r);
  assert.match(text, /^Question: chip design/);
  assert.match(text, /\[1\] Sample Newswire, .*\(sample data\)/);
  assert.match(text, /only from the numbered sources/);
  assert.throws(() => evidencePack("x", ask("quantum")), /Search first/);
});
test("checking an AI answer catches invented sources, numbers, units and quotations", () => {
  const r = run({ statements: [{ uid: "a", instrument: "NSE:AAA", at: "2026-10-30T10:00:00Z", source: { name: "Filing" }, period: "FY2027-Q2", revenue: 1.1e9, profit: 9e7 }], query: "profit" });
  const verdict = (t) => checkAnswer(t, r).checks.map((c) => c.problems.join("; "));
  assert.deepEqual(verdict("Profit was ₹9 crore in Q2 FY27 [1]. Revenue was ₹110 crore. [1]"), ["", ""]);
  assert.match(verdict("Profit was ₹9 crore.")[0], /No source/);
  assert.match(verdict("Profit was ₹9 crore [4].")[0], /no source 4/);
  assert.match(verdict("Profit was ₹12 crore [1].")[0], /Not in that source: 12/);
  assert.match(verdict("Profit was ₹9 lakh [1].")[0], /does not say 9 lakh/);
  assert.match(verdict('It said "profits will double" [1].')[0], /quotation/);
  assert.deepEqual(verdict("The filing came on 30 October 2026 [1]."), [""]);
  assert.throws(() => checkAnswer(" ", r), /Paste/);
});

test("own text becomes searchable parts with a source", () => {
  const long = Array.from({ length: 30 }, (_, i) => `Paragraph ${i} about cement demand. ${"More words here. ".repeat(12)}`).join("\n\n");
  const documents = fromText(long, { id: "d1", title: "Notes", at: "2026-12-01T10:00:00Z" });
  assert.ok(documents.length > 3);
  assert.ok(documents.every((d) => d.body.length < 1900 && d.source.name === "Notes"));
  assert.match(run({ documents, query: "paragraph 17" }).records[0].excerpt, /Paragraph 17 /);
  const solid = fromText("x".repeat(5000), { id: "d2", title: "X", at: "2026-12-01T10:00:00Z" });
  assert.equal(solid.map((d) => d.body).join("").length, 5000);
  assert.throws(() => fromText(" \n"), /no text/);
  assert.throws(() => fromText("a\0b"), /not a text file/);
});
test("20,000 records index and search quickly", () => {
  const news = Array.from({ length: 20000 }, (_, i) => story("n" + i, `Company ${i} wins order number ${i}`, "The order covers supply and service for two years."));
  const start = performance.now();
  const big = createIndex({ news });
  const built = performance.now();
  big.search({ query: "order number 777" });
  const done = performance.now();
  assert.ok(built - start < 8000 && done - built < 800, `${built - start} ${done - built}`);
});
test("the manifest is valid and the service answers the gateway", async (t) => {
  const manifest = read("../../functions/23/bloom.json");
  parseManifest(manifest);
  const key = "k".repeat(40);
  const service = await createService({ manifest, rules: { run }, key });
  const port = await listen(service.server, 0);
  t.after(() => service.stop());
  const r = await fetch(`http://127.0.0.1:${port}/v2/run`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify(sample) });
  assert.equal((await r.json()).records[0].uid, run(sample).records[0].uid);
});
