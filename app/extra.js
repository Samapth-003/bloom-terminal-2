/** Two more lists kept in this browser: futures and options by day, and price history from a broker. Both are answered from memory. */
import { mode } from "./prefs.js";

const settle = (q) => new Promise((done, fail) => { q.onsuccess = () => done(q.result); q.onerror = () => fail(q.error); });
let opened = null;
export const openExtra = () => (opened ??= new Promise((done) => {
  try {
    const q = indexedDB.open("bloom-extra", 1);
    q.onupgradeneeded = () => { q.result.createObjectStore("options"); q.result.createObjectStore("history"); };
    q.onsuccess = () => { q.result.onversionchange = () => q.result.close(); done(q.result); }; q.onerror = q.onblocked = () => done(null);
  } catch { done(null); }
}));
const held = { options: new Map(), history: new Map() };
async function read(name) {
  const d = await openExtra(); if (!d) return;
  try { const s = d.transaction(name).objectStore(name), [keys, values] = await Promise.all([settle(s.getAllKeys()), settle(s.getAll())]); held[name] = new Map(keys.map((k, i) => [k, values[i]])); } catch { /* kept in memory instead */ }
}
export const loadExtra = () => (mode === "live" ? Promise.all([read("options"), read("history")]) : Promise.resolve());
/** Saves several at once. A value of null removes that key. Returns false when the browser could not keep them. */
export async function keepExtra(name, pairs) {
  for (const [k, v] of pairs) if (v === null) held[name].delete(k); else held[name].set(k, v);
  const d = await openExtra(); if (!d) return false;
  try { const t = d.transaction(name, "readwrite"), s = t.objectStore(name), ready = new Promise((done, fail) => { t.oncomplete = done; t.onerror = t.onabort = () => fail(t.error); }); for (const [k, v] of pairs) if (v === null) s.delete(k); else s.put(v, k); await ready; return true; } catch { return false; }
}
export const clearExtra = async () => { for (const n of ["options", "history"]) await keepExtra(n, [...held[n].keys()].map((k) => [k, null])); };
export const reloadExtra = (name) => read(name);
/** Days of futures and options, newest first. */
export const optionDays = () => [...held.options.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.exchange < b.exchange ? 1 : -1));
/** { instrument: [[date, open, high, low, close, volume], ...] }, oldest first. */
export const history = () => held.history;
