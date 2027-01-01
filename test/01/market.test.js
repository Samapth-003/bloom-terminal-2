import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import { createDirectory, parseBatch } from "../../shared/bloom-core.js";
import { record } from "../../functions/01/index.js";
import { joinCompanies, openMarket, readFlows, readPrices, unzip } from "../../functions/01/market.js";

const bundle = JSON.parse(readFileSync(new URL("../../functions/01/companies.json", import.meta.url), "utf8"));
const HEAD = "TradDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,PrvsClsgPric,TtlTradgVol";
const nse = (isin, symbol, close, { date = "2026-12-31", series = "EQ" } = {}) => `${date},CM,NSE,STK,1,${isin},${symbol},${series},NAME OF ${symbol},100,120,90,${close},100,5000`;
const bse = (isin, code, close, date = "2026-12-31") => `${date},CM,BSE,STK,${code},${isin},X,A,NAME OF ${code},100,120,90,${close},100,70`;
const file = (name, content) => new File([content], name);
const csv = (...lines) => [HEAD, ...lines].join("\n");
const small = { asOf: "2027-01-01", sources: [], groups: [{ id: "NIFTY BANK", name: "Bank Nifty", members: ["NSE:SBIN"] }], companies: [{ key: "NSE:SBIN", name: "State Bank of India", isin: "INE062A01020", listings: ["NSE:SBIN"] }] };
const open = () => openMarket({ load: async () => structuredClone(small) });
function zip(name, text) {
  const data = Buffer.from(text), packed = deflateRawSync(data), n = Buffer.from(name), local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(n.length, 26);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(packed.length, 20); central.writeUInt16LE(n.length, 28);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + n.length + packed.length, 16);
  return Buffer.concat([local, n, packed, central, n, end]);
}

test("the company list has no duplicate company, listing or ISIN", () => {
  createDirectory(bundle.companies); // Throws on a repeated listing or ISIN.
  assert.ok(bundle.companies.length > 2300);
  const issuers = bundle.companies.map((c) => c.isin.slice(0, 7));
  assert.equal(new Set(issuers).size, issuers.length);
});
test("the three groups are complete and every member is in the list", () => {
  const keys = new Set(bundle.companies.map((c) => c.key));
  assert.deepEqual(Object.fromEntries(bundle.groups.map((g) => [g.id, new Set(g.members).size])), { "NIFTY BANK": 14, BANKS: 41, "NIFTY 50": 50, SENSEX: 30 });
  for (const g of bundle.groups) for (const k of g.members) assert.ok(keys.has(k), `${g.id} ${k}`);
});
test("one company on two exchanges is one company with one price, the NSE one", async () => {
  const m = await open();
  const r = await m.importFiles([file("b.csv", csv(bse("INE062A01020", "500112", 110), bse("INE002A01018", "500325", 105))), file("n.csv", csv(nse("INE062A01020", "SBIN", 111), nse("INE002A01018", "RELIANCE", 106)))]);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(m.companies().map((c) => [c.key, c.listings]), [["NSE:SBIN", ["NSE:SBIN", "BSE:500112"]], ["NSE:RELIANCE", ["NSE:RELIANCE", "BSE:500325"]]]);
  assert.deepEqual([...m.quotes()].map(([k, q]) => [k, q.price, q.changePercent]), [["NSE:SBIN", 111, 11], ["NSE:RELIANCE", 106, 6]]);
  const records = parseBatch(record, m.records({ instruments: ["BSE:500112"] }));
  assert.deepEqual(records.map((x) => [x.instrument, x.price, x.quality]), [["NSE:SBIN", 111, "eod"]]);
});
test("a split changes the ISIN but not the company", () => {
  const { list } = joinCompanies(small.companies, [{ date: "2027-01-05", exchange: "NSE", rows: [["INE062A01038", "SBIN", "STATE BANK"]] }]);
  assert.equal(list.length, 1);
});
test("a renamed company keeps its key and shows its present symbol and name", () => {
  const rows = [["INE062A01020", "SBINEW", "STATE BANK NEW LTD"]];
  const [c] = joinCompanies(small.companies, [{ date: "2027-01-05", exchange: "NSE", rows }]).list;
  assert.deepEqual([c.key, c.symbol, c.name, c.formerly], ["NSE:SBIN", "SBINEW", "State Bank New Ltd", "SBIN, State Bank of India"]);
  const [same] = joinCompanies(small.companies, [{ date: "2027-01-05", exchange: "NSE", rows: [...rows, ["INE062A01020", "SBIN", "X"]] }]).list;
  assert.equal(same.symbol, undefined);
});
test("a company found only on BSE is added, and funds and bonds are not", async () => {
  const m = await open();
  await m.importFiles([file("b.csv", csv(bse("INE04BE01011", "544001", 110), bse("INF204KB14I2", "590103", 100), bse("INE002A08534", "900001", 100)))]);
  assert.deepEqual(m.companies().map((c) => c.key), ["NSE:SBIN", "BSE:544001"]);
});
test("zip files, several days and NSE's full bhavcopy are read", async () => {
  const m = await open();
  const full = "SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY\nSBIN, EQ, 29-Dec-2026, 100.00, 101.00, 104.00, 99.00, 103.00, 103.50, 102, 900";
  const r = await m.importFiles([file("d.zip", zip("d.csv", csv(nse("INE062A01020", "SBIN", 111)))), file("full.csv", full), file("e.csv", csv(nse("INE062A01020", "SBIN", 107, { date: "2026-12-30" })))]);
  assert.deepEqual([r.problems, m.dates()], [[], ["2026-12-31", "2026-12-30", "2026-12-29"]]);
  assert.deepEqual(m.records({ days: 2 }).map((x) => x.price), [111, 107]);
  assert.equal(m.records().length, 3);
});
test("wrong and damaged files are named and change nothing", async () => {
  const m = await open();
  const r = await m.importFiles([file("x.csv", "a,b\n1,2"), file("y.zip", Buffer.concat([zip("d.csv", "a").subarray(0, 40)])), file("fo.csv", csv(nse("INE062A01020", "SBIN", 111)).replace(",CM,", ",FO,")), file("none.csv", csv(nse("INE062A01020", "SBIN", 0)))]);
  assert.deepEqual(r.problems.map((p) => p.file), ["x.csv", "y.zip", "fo.csv", "none.csv"]);
  assert.deepEqual([m.dates(), r.loaded], [[], []]);
  await assert.rejects(unzip(new ArrayBuffer(4)), { code: "INVALID_INPUT" });
});
test("the trading series most people use wins, and impossible prices are left out", () => {
  const [day] = readPrices([nse("INE062A01020", "SBIN", 105, { series: "BE" }), nse("INE062A01020", "SBIN", 111), nse("INE002A01018", "RELIANCE", 500)].map((l) => Object.fromEntries(l.split(",").map((v, i) => [HEAD.split(",")[i], v]))));
  assert.deepEqual([day.rows.length, day.rows[0][6], day.skipped], [1, 111, 2]);
});
test("FII and DII figures become rupees, and a wrong total is refused", () => {
  const row = (who, net) => ({ "CATEGORY ": who, "DATE ": "31-Dec-2026", "BUY VALUE(₹ Crores) ": "10,000.50", "SELL VALUE (₹ Crores) ": "12,000.25", "NET VALUE (₹ Crores) ": net });
  assert.deepEqual(readFlows([row("FII/FPI *", "-1,999.75")]), [{ date: "2026-12-31", who: "FII", buy: 100005000000, sell: 120002500000, net: -19997500000 }]);
  assert.throws(() => readFlows([row("DII **", "5")]), { code: "INVALID_INPUT" });
});
