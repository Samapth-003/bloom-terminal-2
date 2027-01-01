import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBatch } from "../../shared/bloom-core.js";
import { dateNotes, record, split, summarize, toCalendar } from "../../functions/17/index.js";

const ev = (uid, eventAt, more = {}) => ({ uid, instrument: "NSE:M&M", at: "2026-12-01T10:00:00+05:30", source: { name: "Notice" }, quality: "user", eventAt, kind: "Results", title: "Results", ...more });
const load = (...rows) => parseBatch(record, rows);

test("events are grouped by the day in India", () => {
  const { days } = summarize(load(ev("1", "2027-01-02T20:00:00Z"), ev("2", "2027-01-02T10:00:00Z")));
  assert.deepEqual(Object.keys(days), ["2027-01-02", "2027-01-03"]);
  assert.equal(days["2027-01-03"][0].time, "01:30");
});
test("an all-day event lasts until its day ends in India", () => {
  const rows = load(ev("1", "2027-01-05T00:00:00+05:30", { allDay: true }), ev("2", "2027-01-05T09:00:00+05:30"));
  assert.deepEqual(split(rows, "2027-01-05T12:00:00+05:30").upcoming.map((r) => r.uid), ["1"]);
  assert.equal(split(rows, "2027-01-05T18:31:00Z").upcoming.length, 0);
});
test("dates that look wrong are pointed out", () => {
  assert.equal(dateNotes(load(ev("1", "2027-01-26T00:00:00+05:30", { exDate: "2027-01-26", recordDate: "2027-01-27" }))[0]).length, 1);
  assert.deepEqual(dateNotes(load(ev("1", "2030-01-26T00:00:00+05:30", { exDate: "2030-01-26" }))[0]), []);
  assert.throws(() => load(ev("1", "2027-01-26T00:00:00+05:30", { exDate: "2027-01-28", recordDate: "2027-01-27" })), /ex-date/);
});
test("the calendar file is valid for phones", () => {
  const ics = toCalendar(load(ev("1", "2027-01-14T16:00:00+05:30", { title: "Results; call, and webcast", detail: "पहली पंक्ति\nदूसरी ".repeat(12), status: "tentative" }), ev("2", "2026-12-31T00:00:00+05:30", { allDay: true, status: "cancelled" })));
  assert.ok(ics.includes("DTSTART:20270114T103000Z\r\n"));
  assert.ok(ics.includes("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n"));
  assert.ok(ics.includes("SUMMARY:M&M: Results\\; call\\, and webcast"));
  assert.ok(ics.includes("STATUS:CANCELLED") && ics.includes("STATUS:TENTATIVE"));
  assert.ok(ics.split("\r\n").every((line) => new TextEncoder().encode(line).length <= 75));
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 2);
  assert.ok(ics.replaceAll("\r\n ", "").includes("पहली पंक्ति\\nदूसरी"));
});
