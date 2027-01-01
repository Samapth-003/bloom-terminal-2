/** Settings and small saved values. Never throws: a browser that blocks storage keeps them for the visit. */
const memory = new Map(), START = "bloom2.";
export const prefs = {
  get(key, fallback = null) {
    try { const v = localStorage.getItem(START + key); if (v !== null) return JSON.parse(v); } catch { /* blocked or damaged */ }
    return memory.has(key) ? memory.get(key) : fallback;
  },
  set(key, value) { memory.set(key, value); try { localStorage.setItem(START + key, JSON.stringify(value)); return true; } catch { return false; } },
  remove(key) { memory.delete(key); try { localStorage.removeItem(START + key); } catch { /* blocked */ } },
  all() {
    const out = {};
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(START)) out[k.slice(START.length)] = JSON.parse(localStorage.getItem(k)); } } catch { /* blocked */ }
    return out;
  },
};
/** "sample" shows invented companies. "live" shows real companies and only real figures. The two never mix. */
export const mode = prefs.get("mode") === "sample" ? "sample" : "live";
export const theme = () => document.documentElement.dataset.theme;
export function setTheme(next) {
  document.documentElement.dataset.theme = next; prefs.set("theme", next);
  const bar = document.querySelector('meta[name="theme-color"]'); if (bar) bar.content = next === "light" ? "#ffffff" : "#12142b";
}
