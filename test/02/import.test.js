import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseBatch } from "../../shared/bloom-core.js";
import { parseCSV, toCSV } from "../../shared/ui.js";
import { flatten, importRows, readInstrument, readNumber, readTime, toRecord } from "../../shared/import.js";
import * as rules from "../../functions/02/index.js";

const sample = JSON.parse(readFileSync(new URL("../../functions/02/sample.json", import.meta.url), "utf8"));

test("Indian dates, numbers and symbols are understood", () => {
  assert.equal(readTime("31/12/2026 15:30"), "2026-12-31T15:30:00+05:30");
  assert.equal(readTime("1-2-2027"), "2027-02-01T00:00:00+05:30");
  assert.equal(readTime("2026-12-31T09:15"), "2026-12-31T09:15:00+05:30");
  assert.equal(readTime("31/02/2026"), "31/02/2026", "an impossible date stays as typed, and is then rejected");
  assert.equal(readNumber("₹12,34,567.50"), 1234567.5);
  assert.equal(readNumber("(1,250)"), -1250);
  assert.equal(readNumber("\u22123.5%"), -3.5);
  assert.equal(readNumber("12 or so"), "12 or so");
  assert.equal(readNumber("1,2"), "1,2", "a comma that is not a thousands mark is not guessed at");
  assert.equal(readInstrument("m&m"), "NSE:M&M");
  assert.equal(readInstrument("500325"), "BSE:500325");
});

test("a downloaded CSV can be imported again without changing anything", () => {
  const columns = Object.keys(rules.record.schema.properties).flatMap((k) => (k === "source" ? ["source", "sourceUrl"] : [k]));
  const before = parseBatch(rules.record, sample);
  const { rows } = importRows(rules, parseCSV(toCSV(columns, before.map(flatten))));
  assert.deepEqual(parseBatch(rules.record, rows), before);
});

test("the same row always gets the same id, and a misspelt column is reported", () => {
  const { uid, ...loose } = sample[0];
  assert.ok(uid);
  assert.equal(toRecord(rules, loose).uid, toRecord(rules, { ...loose }).uid);
  assert.throws(() => parseBatch(rules.record, [toRecord(rules, { ...loose, sorce: "x" })]), /Unknown field sorce/);
  assert.throws(() => importRows(rules, []), /no records/);
});
