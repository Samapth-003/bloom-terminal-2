/** Finds futures and options files among the ones a person opens, reads them and keeps them. The rest go on to the price store. */
import { BloomError } from "../shared/bloom-core.js";
import { parseCSV } from "../shared/ui.js";
import { unzip } from "../functions/01/market.js";
import { readDaily } from "../functions/13/read.js";
import { keepExtra, optionDays } from "./extra.js";
import { digest } from "./options-math.js";

/** True for the exchanges' common layout with the derivatives segment. */
export const isOptions = (text) => { const [head, row] = text.slice(0, 3000).split(/\r?\n/), at = head.replace(/^\ufeff/, "").split(",").map((x) => x.trim()).indexOf("Sgmt"); return at >= 0 && row?.split(",")[at]?.trim() === "FO" && /FinInstrmTp/.test(head) && /XpryDt/.test(head); };
export async function addOptions(files, directory) {
  const left = [], problems = [], made = new Map();
  for (const f of files) {
    if (f.size > 64 * 1048576) { left.push(f); continue; }
    try {
      const buffer = await f.arrayBuffer(), zipped = buffer.byteLength > 3 && new DataView(buffer).getUint32(0, true) === 0x04034b50; let parts;
      try { parts = zipped ? await unzip(buffer) : [{ text: new TextDecoder().decode(buffer) }]; } catch { left.push(f); continue; }
      const mine = parts.filter((p) => isOptions(p.text)); if (!mine.length) { left.push(f); continue; }
      for (const p of mine) {
        const rows = parseCSV(p.text), exchange = rows[0]?.Src?.trim() === "BSE" ? "BSE" : "NSE", by = new Map(); for (const c of readDaily(rows)) { const key = directory?.resolve(c.underlying)?.key ?? c.underlying; (by.get(c.at) ?? by.set(c.at, []).get(c.at)).push({ ...c, underlying: key }); }
        for (const list of by.values()) { const d = digest(list, exchange); made.set(d.id, d); await new Promise((done) => setTimeout(done)); }
      }
    } catch (e) { problems.push({ file: f.name, message: e instanceof BloomError ? e.message : "This file could not be read" }); }
  }
  if (made.size) {
    const all = new Map(optionDays().map((d) => [d.id, d])); for (const [k, d] of made) all.set(k, d);
    const newest = [...new Set([...all.values()].map((d) => d.date))].sort().at(-1), pairs = [];
    for (const [k, d] of all) { const full = d.date === newest; if (made.has(k) || (!full && Object.keys(d.all).length)) pairs.push([k, full ? d : { ...d, all: {} }]); }
    await keepExtra("options", pairs);
  }
  return { left, problems, days: made.size };
}
