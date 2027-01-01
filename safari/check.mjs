import { execSync } from "node:child_process"; import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const device = process.argv[2], W = "http://localhost:4444", z = (t) => new Promise((r) => setTimeout(r, t)), B = "http://localhost:8320/";
const cap = { browserName: "safari" }; if (device !== "mac") Object.assign(cap, { platformName: "iOS", "safari:useSimulator": true, "safari:deviceUDID": process.env.UDID });
const rq = async (m, p, b) => { const r = await fetch(W + p, { method: m, body: b && JSON.stringify(b), headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(240000) }); const j = await r.json(); if (j.value?.error) throw new Error(j.value.error + " " + j.value.message); return j.value; };
let S; for (let i = 0; i < 8 && !S; i++) try { S = await rq("POST", "/session", { capabilities: { alwaysMatch: cap } }); } catch (e) { console.log("session", e.message); await z(8000); }
if (!S) process.exit(1);
console.log(JSON.stringify(S.capabilities).slice(0, 300));
const s = "/session/" + S.sessionId, go = (url) => rq("POST", s + "/url", { url }), js = (f, ...args) => rq("POST", s + "/execute/sync", { script: `return (${f})(...arguments)`, args }), later = (f, ...args) => rq("POST", s + "/execute/async", { script: `const done = arguments[arguments.length - 1]; (${f})(...[...arguments].slice(0, -1)).then((v) => done({ v }), (e) => done({ e: String(e?.stack ?? e) }))`, args });
await rq("POST", s + "/timeouts", { script: 120000 }).catch(() => {});
const shot = async (n) => { try { writeFileSync(`/tmp/out/${n}.png`, Buffer.from(await rq("GET", s + "/screenshot"), "base64")); } catch (e) { console.log("shot", e.message.slice(0, 80)); } };
const settle = async () => { let a = -1, n = 0; for (let i = 0; i < 25 && n < 2; i++) { await z(300); const b = await js(() => document.querySelector("#main")?.innerText.length ?? 0); n = b === a && b > 30 ? n + 1 : 0; a = b; } };
const listen = () => js(() => { if (window.__e) return; window.__e = []; addEventListener("error", (e) => __e.push(String(e.message))); addEventListener("unhandledrejection", (e) => __e.push(String(e.reason?.stack ?? e.reason))); const c = console.error; console.error = (...a) => { __e.push(a.map(String).join(" ")); c(...a); }; });
const look = () => js(() => { const w = document.documentElement.clientWidth, seen = (e) => e.offsetParent && getComputedStyle(e).visibility !== "hidden", scrolls = (e) => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true; return false; };
  return { w, over: document.documentElement.scrollWidth - w, text: document.querySelector("#main").innerText.length,
    out: [...document.querySelectorAll("#app *")].filter((e) => seen(e) && e.getBoundingClientRect().right > w + 1 && !scrolls(e)).slice(0, 4).map((e) => e.tagName + "." + e.className + " " + Math.round(e.getBoundingClientRect().right)),
    date: [...document.querySelectorAll("#main input,#main select")].filter((e) => seen(e) && e.parentElement.getBoundingClientRect().right + 1 < e.getBoundingClientRect().right).slice(0, 3).map((e) => e.type),
    zoom: [...new Set([...document.querySelectorAll("input,select,textarea")].filter((e) => seen(e) && !/checkbox|radio|file|range/.test(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.tagName + " " + getComputedStyle(e).fontSize))],
    bad: (document.querySelector("#main").innerText.match(/Invalid Date|\bNaN\b|undefined|\[object|could not be (opened|shown)/g) ?? []).slice(0, 3), errors: window.__e.splice(0).filter((e) => !/ResizeObserver loop|bloom-world-events/.test(e)).slice(0, 4) }; });
let wrong = 0;
const tell = (n, r) => { const no = r.over > 0 || r.out.length || r.date.length || (device === "iPhone" && r.zoom.length) || r.bad.length || r.errors.length || r.text < 60; wrong += no ? 1 : 0; console.log((no ? "!! " : "ok ") + n + " " + JSON.stringify(r)); };
const open = async (hash, name = hash, pic) => { try { await js((h) => { location.hash = h; }, hash); await settle(); tell(name, await look()); if (pic) await shot(pic); } catch (e) { wrong++; console.log("!! " + name + " " + e.message); } };
const tabs = async (name) => { const q = '#main [role="tab"]', c = await js((q) => document.querySelectorAll(q).length, q); for (let i = 1; i < c; i++) { const t = await js((q, i) => { const e = document.querySelectorAll(q)[i]; e.click(); return e.innerText; }, q, i); await settle(); tell(`${name} > ${t}`, await look()); } };
const mode = async (o) => { await js((o) => { for (const k in o) localStorage.setItem("bloom2." + k, JSON.stringify(o[k])); }, o); await go(B + "?" + Math.random()); await settle(); await listen(); };
const FN = "01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24".split(" ");
try {
  await go(B); await settle(); await listen(); tell("live home, empty", await look());
  // Test prices, generated here. Zipped the way NSE zips them.
  mkdirSync("/tmp/csv", { recursive: true }); const names = [["SBIN", "INE062A01020"], ["HDFCBANK", "INE040A01034"], ["CANBK", "INE476A01022"], ["RELIANCE", "INE002A01018"]], close = {}; let n = 0;
  for (let d = Date.parse("2025-12-01"); d <= Date.parse("2026-12-31"); d += 864e5) { const D = new Date(d), day = D.toISOString().slice(0, 10); if ([0, 6].includes(D.getUTCDay())) continue; n++;
    writeFileSync(`/tmp/csv/${day}.csv`, "TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,PrvsClsgPric,TtlTradgVol\n" + names.map(([k, isin], i) => { const before = close[k] ?? 500 + i * 100, half = k === "CANBK" && day === "2026-12-01" ? 0.5 : 1, c = before * half * (1 + Math.sin(n * (i + 1.3)) * 0.012); close[k] = c; const o = before * half; return [day, day, "CM", "NSE", "STK", i + 1, isin, k, "EQ", k + " Test", o, Math.max(o, c) * 1.004, Math.min(o, c) * 0.996, c, before, 100000 + n].map((x) => (typeof x === "number" && x % 1 ? x.toFixed(2) : x)).join(","); }).join("\n")); }
  execSync("cd /tmp/csv && zip -q ../all.zip *.csv");
  const r = await later(async (b64) => { const { openMarket } = await import("/functions/01/market.js"), m = await openMarket(), f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "all.zip"); const t = Date.now(), r = await m.importFiles([f]); return { days: r.loaded.length, problems: r.problems, saved: r.saved, ms: Date.now() - t }; }, readFileSync("/tmp/all.zip").toString("base64"));
  console.log("import", JSON.stringify(r)); if (r.e || !r.v.days || !r.v.saved) wrong++;
  await mode({}); tell("live home", await look()); await shot("home-live");
  await open("#/banks", "live banks", "banks-live"); await open("#/options", "live options"); await open("#/shock", "live shock"); await open("#/tester", "live tester"); await open("#/settings", "live settings", "settings-live"); await open("#/c/NSE%3ACANBK", "live split question");
  await js(() => document.querySelector(".t-step button.primary").click()); await settle(); const fixed = await js(() => document.querySelector("#main").innerText.includes("Older prices are corrected")); console.log((fixed ? "ok" : "!!") + " split corrected"); wrong += fixed ? 0 : 1;
  await open("#/c/NSE%3ASBIN", "live company"); await open("#/f/20", "live PLAN", "plan-live"); console.log("plan", (await js(() => document.querySelector("#main").innerText.replace(/\s+/g, " ").slice(200, 620))));
  await open("#/f/04", "live TA"); await open("#/f/24", "live OIL"); await open("#/f/05", "live SCR"); await open("#/companies", "live companies"); await open("#/settings", "live settings");
  await mode({ mode: "sample" }); for (const id of FN) { await open("#/f/" + id, "sample " + id, id); await tabs(id); } await open("#/", "sample home"); await open("#/banks", "sample banks", "banks"); await open("#/options", "sample options", "options"); await open("#/tester", "sample tester", "tester");
  await mode({ lang: "hi", theme: "light" }); for (const h of ["", "banks", "companies", "functions", "settings", "options", "shock", "tester", "f/20", "f/21", "f/17", "f/07"]) await open("#/" + h, "hindi " + (h || "home"));
} catch (e) { wrong++; console.log("!! stopped " + e.message); await shot("home-live"); }
await rq("DELETE", s).catch(() => {});
console.log(wrong + " to look at"); process.exit(wrong ? 1 : 0);
