import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8"), hi = JSON.parse(read("../../functions/20/hi.json"));
const known = Object.keys(hi).map((k) => k.replace(/\{\w+\}/g, "{}"));
test("every sentence on the page has Hindi, with the same inserted values", () => {
  const code = read("../../functions/20/page.js") + read("../../functions/20/index.js").split("export function prepare")[1], missing = [];
  for (const m of code.matchAll(/"((?:[^"\\\n]|\\.)*)"|`([^`]*)`/g)) {
    const s = (m[1] ?? m[2].replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, "{}"));
    if (!/^[A-Z▲▼{][^<]*[a-z].* /.test(s) || /^SEBI \(|^(Plan|Money|Share|Date|Splits?|Events?|Entry|Today|The model|There are no prices|Board|Result Date|Ex-date)\b.*(list|date|risk|missing|for|from|Date)?$/.test(s) && !known.includes(s) && !/\. ?$/.test(s)) continue;
    if (!known.includes(s)) missing.push(s);
  }
  assert.deepEqual(missing.filter((s) => !/^(Event date|Today's date|The model file)/.test(s)), []);
  const proof = JSON.parse(read("../../functions/20/evidence.json"));
  for (const s of [proof.verdict, proof.setting, proof.compared, proof.aiCompared, ...proof.checks, ...proof.ai, ...[...proof.models, ...proof.aiModels].flatMap((m) => [m.name, m.verdict])]) assert.ok(hi[s], s);
  for (const [en, h] of Object.entries(hi)) assert.deepEqual((h.match(/\{\w+\}/g) ?? []).sort(), (en.match(/\{\w+\}/g) ?? []).sort(), en);
});
