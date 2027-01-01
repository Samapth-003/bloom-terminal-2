import test from "node:test";
import assert from "node:assert/strict";
import { findHeader, flatten, gridToRecords, labelFor, parseCSV, run, toCSV } from "../../functions/22/index.js";
import { columnName, readWorkbook, sheetNames, writeWorkbook } from "../../functions/22/xlsx.js";

const trip = async (records, options) => {
  const r = run({ records, ...options });
  const [sheet] = await readWorkbook(await writeWorkbook([{ name: "Data", ...r }]));
  return gridToRecords(sheet.grid, 0);
};

test("keeps every field of every record, nested ones as dotted columns", () => {
  const records = [{ a: 1, source: { name: "X", url: null } }, { b: [1, 2], a: null }];
  const copy = structuredClone(records);
  const r = run({ records });
  assert.deepEqual(r.columns.map((c) => c.key), ["a", "source.name", "source.url", "b"]);
  assert.deepEqual(r.records[1], { a: null, "source.name": null, "source.url": null, b: "[1,2]" });
  assert.deepEqual(records, copy);
  assert.equal(r.summary.empty, 5);
  assert.throws(() => flatten({ "a.b": 1, a: { b: 2 } }), /both called/);
});
test("empty, wrong and oversized input", () => {
  assert.deepEqual(run({ records: [] }).summary, { rows: 0, columns: 0, empty: 0, sample: 0 });
  for (const bad of [null, {}, { records: [1] }, { records: [{}], columns: [] }, { records: [{ a: 1 }], columns: [{ key: "z" }] }])
    assert.throws(() => run(bad), { code: "INVALID_INPUT" });
  assert.throws(() => run({ records: Array(100001).fill({}) }), /1,00,000/);
  const wide = Object.fromEntries(Array.from({ length: 501 }, (_, i) => ["c" + i, 1]));
  assert.throws(() => run({ records: [wide] }), /500/);
});
test("a field called __proto__ is only a field", () => {
  const r = run({ records: [JSON.parse('{"__proto__": {"x": 1}, "a": 2}')] });
  assert.equal({}.x, undefined);
  assert.equal(r.records[0].a, 2);
});
test("columns can be chosen, ordered, renamed and formatted", () => {
  const r = run({ records: [{ a: 1, b: 2 }], columns: [{ key: "b", label: "Value", format: "rupees" }, { key: "a" }] });
  assert.deepEqual(r.columns.map((c) => [c.label, c.format]), [["Value", "rupees"], ["A", "auto"]]);
  assert.throws(() => run({ records: [{ a: 1 }], columns: [{ key: "a", format: "x" }] }), /format/);
  assert.equal(labelFor("previousClose"), "Previous close");
  assert.equal(labelFor("high52w"), "52-week high");
});
test("types and rupee fields are recognised", () => {
  const r = run({ records: [{ price: 1, at: "2027-01-04T10:00:00Z", day: "2027-01-04", ok: true, mix: 1 }, { mix: "x" }] });
  assert.deepEqual(r.columns.map((c) => c.type), ["number", "time", "date", "boolean", "text"]);
  assert.equal(r.columns[0].format, "rupees");
});
test("sample data is counted and noted", () => {
  const r = run({ records: [{ quality: "sample" }] });
  assert.equal(r.summary.sample, 1);
  assert.match(r.notes[0], /sample data/);
});

test("Excel round trip keeps values exactly", async () => {
  const records = [
    { text: "  दो  spaces & <tags> \"q\" 😀", n: 0.1 + 0.2, big: 123456789012345, ok: false, day: "2027-02-28", at: "2027-01-04T15:30:05+05:30", code: "007" },
    { text: "line\r\none\ttab\u0001_x0041_", n: -5e-7, big: -1, ok: true, day: "1999-12-31", at: "1985-06-01T00:00:00+05:30", code: "=1+1" },
  ];
  const back = await trip(records);
  assert.deepEqual(back.map((r) => Object.values(r)), records.map((r) => Object.values(r)));
});
test("dates before Excel's calendar stay readable text", async () => {
  const [r] = await trip([{ day: "1899-01-01" }]);
  assert.equal(r.Day, "1899-01-01");
});
test("broken characters cannot break the file", async () => {
  const [r] = await trip([{ a: "x\uD800y\uDC00z\uFFFF" }]);
  assert.equal(r.A, "x\uFFFDy\uFFFDz\uFFFF");
});
test("text that looks like a formula is stored as text", async () => {
  const bytes = await writeWorkbook([{ name: "D", ...run({ records: [{ a: "=HYPERLINK(1)" }] }) }]);
  const [{ grid }] = await readWorkbook(bytes);
  assert.equal(grid[1][0], "=HYPERLINK(1)");
});
test("same input gives the same file", async () => {
  const go = () => writeWorkbook([{ name: "D", ...run({ records: [{ a: 1 }] }) }], { about: [["Rows", 1]] });
  assert.deepEqual(await go(), await go());
});
test("too much text for a cell is refused, not cut", async () => {
  const r = run({ records: [{ note: "x".repeat(32768) }] });
  await assert.rejects(writeWorkbook([{ name: "D", ...r }]), /Note in row 2/);
});
test("sheet names follow Excel's rules", () => {
  assert.deepEqual(sheetNames(["a/b", "A B", "", "History", "'q'", "x".repeat(40), "x".repeat(40)]), [
    "a b", "A B 2", "Sheet", "History 1", "q", "x".repeat(31), "x".repeat(29) + " 2",
  ]);
  assert.deepEqual([0, 25, 26, 701, 702].map(columnName), ["A", "Z", "AA", "ZZ", "AAA"]);
});
test("files that are not workbooks are refused plainly", async () => {
  const bytes = (...b) => new Uint8Array(b);
  await assert.rejects(readWorkbook(bytes(1, 2, 3)), /not an Excel/);
  await assert.rejects(readWorkbook(bytes(0xd0, 0xcf, 0x11, 0xe0, 0, 0)), /password/);
  const good = await writeWorkbook([{ name: "D", ...run({ records: [{ a: 1 }] }) }]);
  const hurt = good.slice();
  hurt.fill(7, 60, 400);
  await assert.rejects(readWorkbook(hurt), { code: "INVALID_INPUT" });
});

test("CSV is safe, complete and reads back", () => {
  const r = run({ records: [{ a: "=1+1", b: 'say "hi", ok', c: -5, d: "line\nbreak" }, { a: "-", b: " pad ", c: null, d: "नमस्ते" }] });
  const text = toCSV(r);
  assert.ok(text.startsWith("\uFEFF"));
  assert.match(text, /'=1\+1,"say ""hi"", ok",-5/);
  const back = gridToRecords(parseCSV(text));
  assert.deepEqual(back, [{ A: "=1+1", B: 'say "hi", ok', C: -5, D: "line\nbreak" }, { A: "-", B: " pad ", C: null, D: "नमस्ते" }]);
});
test("CSV finds its separator", () => {
  assert.deepEqual(parseCSV("a;b\n1,5;2"), [["a", "b"], ["1,5", "2"]]);
  assert.deepEqual(parseCSV("a\tb\r\n1\t"), [["a", "b"], ["1", ""]]);
  assert.throws(() => parseCSV('a\n"b'), /unclosed/);
});
test("Indian numbers and dates become real ones, codes stay text", () => {
  const grid = parseCSV('Symbol,Value,Date,Code,Mixed\nA,"₹12,34,567.50",31/12/2026,007,1\nB,"-1,00,000",1-Jan-2027,123,x\n');
  assert.deepEqual(gridToRecords(grid), [
    { Symbol: "A", Value: 1234567.5, Date: "2026-12-31", Code: "007", Mixed: "1" },
    { Symbol: "B", Value: -100000, Date: "2027-01-01", Code: "123", Mixed: "x" },
  ]);
});
test("month-first dates are left alone rather than misread", () => {
  assert.equal(gridToRecords(parseCSV("Date\n12/31/2026\n01/02/2026\n"))[0].Date, "12/31/2026");
});
test("titles above the header are skipped, and repeated headers are kept apart", () => {
  const grid = [["Holdings statement"], [], ["Client", "AB"], ["Symbol", "Qty", "Qty", null], ["X", 1, 2, 3]];
  assert.equal(findHeader(grid), 3);
  assert.deepEqual(gridToRecords(grid), [{ Symbol: "X", Qty: 1, "Qty 2": 2, "Column 4": 3 }]);
});
test("50,000 rows export and import in reasonable time", async () => {
  const records = Array.from({ length: 50000 }, (_, i) => ({ symbol: "S" + i, price: i * 100.5, at: "2027-01-04T10:00:00Z" }));
  const start = performance.now();
  const back = await trip(records);
  assert.equal(back.length, 50000);
  assert.equal(back[49999].Price, 49999 * 100.5);
  assert.ok(performance.now() - start < 15000, performance.now() - start + " ms");
});
