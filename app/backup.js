/**
 * One file with everything a person added: settings, lists, price files, options and broker history. Never the keys of a broker or Telegram.
 * The file is compressed lines of JSON, [list, key, value], so a large one never has to fit in memory as one text.
 */
import { BloomError } from "../shared/bloom-core.js";
const damaged = () => new BloomError("INVALID_INPUT", "This backup is damaged or incomplete. Nothing was changed");
export const canPack = () => typeof CompressionStream === "function" && typeof DecompressionStream === "function";

/** rows: any iterable of [list, key, value]. Returns a Blob. */
export async function pack(about, rows) {
  const text = new TextEncoder(), list = rows[Symbol.iterator](); let begun = false, ended = false, count = 0;
  const source = new ReadableStream({ pull(c) {
    if (!begun) { begun = true; c.enqueue(text.encode(JSON.stringify({ app: "bloom-terminal", format: 2, ...about }) + "\n")); return; }
    let out = ""; while (out.length < 262144) { const { done, value } = list.next(); if (done) { ended = true; break; } out += JSON.stringify(value) + "\n"; count++; }
    if (ended) out += JSON.stringify({ end: count }) + "\n"; c.enqueue(text.encode(out)); if (ended) c.close();
  } });
  return new Response(source.pipeThrough(new CompressionStream("gzip"))).blob();
}
/** Reads a packed file. Checks that it is whole before returning [[list, key, value], ...]. */
export async function unpack(file) {
  const rows = []; let left = "", head = null, whole = false;
  const take = (line) => { if (!line) return; const v = JSON.parse(line); if (!head) { if (v?.app !== "bloom-terminal" || v.format !== 2) throw new BloomError("INVALID_INPUT", "This is not a backup from this terminal"); head = v; } else if (Array.isArray(v)) rows.push(v); else if (v.end === rows.length) whole = true; else throw damaged(); };
  try {
    const reader = file.stream().pipeThrough(new DecompressionStream("gzip")).pipeThrough(new TextDecoderStream()).getReader();
    for (;;) { const { done, value } = await reader.read(); if (done) break; const lines = (left + value).split("\n"); left = lines.pop(); for (const l of lines) take(l); }
    take(left);
  } catch (e) { throw e instanceof BloomError ? e : damaged(); }
  if (!whole) throw damaged();
  return { head, rows };
}
