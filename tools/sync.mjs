/**
 * Brings a function's source from its own repository into the terminal.
 *   node tools/sync.mjs <folder holding the repositories> [id ...]
 * Each function keeps its own repository and still works alone. What the terminal changes is listed here, and a change
 * that no longer fits stops the script, so nothing is dropped silently.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scope } from "./scope-css.mjs";

const [from, ...only] = process.argv.slice(2);
if (!from) throw new Error("Give the folder that holds the function repositories");
const out = new URL("../functions/", import.meta.url).pathname;
const SHARED = ["kit.js", "kit.css", "lib.js", "import.js", "fundamentals.js", "charges.js"]; // one copy for the whole terminal
const PATCHES = {
  // Collected bond yields show their day, and world commodity prices are marked as such.
  "12": [["index.js", "rating: b.rating ?? null, coupon: b.coupon,", "rating: b.rating ?? null, yieldDate: b.yieldDate ?? null, coupon: b.coupon,"],
    ["page.js", "{ key: \"annualYieldPct\", label: \"Yearly yield\", format: pc }, { key: \"post\"", "{ key: \"annualYieldPct\", label: \"Yearly yield\", format: pc }, ...(r.records.some((x) => x.yieldDate) ? [{ key: \"yieldDate\", label: \"Yield set on\", format: (v) => (v ? C.showDate(v) : \"–\") }] : []), { key: \"post\""],
    ["page.js", "el(\"p\", { class: \"muted\" }, \"Yearly yield puts", "r.records.some((x) => x.yieldDate) && el(\"p\", { class: \"muted\" }, \"Each yield was set at the Reserve Bank's auction on the day shown. Market yields have moved since then, and prices here are worked out from those yields.\"), el(\"p\", { class: \"muted\" }, \"Yearly yield puts"]],
  "15": [["index.js", "[\"MCX\", \"NCDEX\", \"SAMPLE\"]", "[\"MCX\", \"NCDEX\", \"WORLD\", \"SAMPLE\"]"],
    ["index.js", "const last = b.at(-1), y = b.slice(-252), r = b.slice(-21)", "const last = b.at(-1), slow = b.length > 1 && daysBetween(b.at(-2).date, last.date) > 20, y = b.slice(slow ? -12 : -252), r = b.slice(slow ? -1 : -21)"],
    ["index.js", "changePct: back(b, 1), weekPct: back(b, 5), monthPct: back(b, 21), yearPct: back(b, 250), high: hi, low: lo, volatilityPct: vol", "changePct: slow ? null : back(b, 1), weekPct: slow ? null : back(b, 5), monthPct: back(b, slow ? 1 : 21), yearPct: back(b, slow ? 12 : 250), slow, high: hi, low: lo, volatilityPct: vol"],
    ["index.js", "if (skipped.length) notes", "if (records.some((r) => r.instrument.startsWith(\"WORLD:\"))) notes.push(`These are world prices turned into rupees, not prices of an Indian exchange. Gold and silver are monthly averages and include today's import duty of ${DUTY.at(-1).pct}%. Oil is US crude (WTI) and gas is Henry Hub. Add MCX prices in Market data to see those instead.`); if (skipped.length) notes"],
    ["page.js", ".slice(-s.span); return line({ title: x.name", ".slice(x.slow ? -Math.max(3, Math.round(s.span / 21)) : -s.span); return line({ title: x.name"]],
  "01": [["page.js", "await openMarket({ load: (name) => loadJson(`src/${name}`) })", "terminalMarket ?? { onChange() {}, find: () => null }"],
    ["page.js", `import { openMarket } from "./market.js";`, `import { market as terminalMarket } from "../../app/data.js";`],
    ["page.js", "const loadJson = async (path) => globalThis.BLOOM_FILES?.[path] ?? (await fetch(path)).json();\n", ""]],
  // With prices alone, start from companies that trade a lot: the quality filter needs results.
  "05": [["page.js", `{ query: PRESETS[0].query, sector: "", sort: "marketCap"`, `{ ...(ctx.data.input.statements?.length ? { query: PRESETS[0].query, sort: "marketCap" } : { query: "turnover > 5 cr", sort: "turnover" }), sector: ""`]],
  // The terminal sends it the index companies and the person's own list, not all 2,400.
  "20": [["page.js", "Every company you have loaded", "Index companies and your watchlist"]],
  "19": [["page.js", `"On its own, this page keeps messages on your device. To share rooms, run the service and give your team its address and key. Everyone with the key can read and write, and names are typed by the sender, so share the key only with people you trust."`, `"Messages are kept on this device. To pass a discussion on, download it below and send the file. The other person imports it in the same place."`],
    ["page.js", `,\n    h("p", {}, "Inside the Bloom dashboard the server adds the signed-in person's name."))`, `)`]],
  "21": [["page.js", `"For alerts when this page is closed, run the Bloom watcher on a computer that stays on. It can send to Telegram. The steps are in the project's README."`, `"For alerts on Telegram when the browser is closed, open Settings in the terminal on your own computer."`],
    ["page.js", "window.parent !== window", "true"], ["page.js", "isSecureContext && !framed;", "isSecureContext;"],
    ["page.js", `document.title = (unread ? \`(\${unread}) \` : "") + "Bloom: Alerts";`, "unreadAlerts(unread);"],
    ["page.js", `framed ? null : section("Notifications"`, `section("Notifications"`],
    ["page.js", `framed ? null : h("div", { class: "row", style: { padding: "12px`, `h("div", { class: "row", style: { padding: "12px`],
    ["page.js", "document.body.append(dialog)", "main.append(dialog)"],
    ["page.js", `if (canNotify()) navigator.serviceWorker.register("sw.js").catch(() => {});\n`, ""],
    ["page.js", "toast } from", "toast, unreadAlerts } from"]],
  "22": [["page.js", `if ("serviceWorker" in navigator && window.parent === window && isSecureContext) navigator.serviceWorker.register("sw.js").catch(() => {});`, ""]],
  "23": [["page.js", "window.parent !== window", "true"], ["page.js", `if ("serviceWorker" in navigator && !framed && isSecureContext) navigator.serviceWorker.register("sw.js").catch(() => {});`, ""],
    ["page.js", "const LISTS = [", "const OWN = { documents: [] };\nconst LISTS = ["],
    ["page.js", "if (framed) return;\n", `if (framed) {
    const n = own.documents?.length ?? 0;
    if (live) live.documents = own.documents ?? [];
    return clear(library, h("p", { class: "muted" }, n ? \`\${formatNumber(n)} parts of your own documents are searched too. They stay on this device.\` : "Add your own notes, articles or annual reports to search them together with everything else."),
      n ? h("div", {}, h("button", { type: "button", onclick: () => { own.documents = []; storage.remove("research.own"); drawLibrary(); rebuild(); search(); toast("Your documents were removed from this device"); } }, "Remove my documents")) : null);
  }
`],
    ["page.js", "const OWN = { documents: [] };\n", ""],
    ["page.js", `  framed ? null : h("section", { class: "panel" }, h("header", {}, h("h2", {}, "Your sources"))`, `  h("section", { class: "panel" }, h("header", {}, h("h2", {}, "Your documents"))`],
    ["page.js", "function rebuild() {\n", "function rebuild() {\n  if (live) live.documents = own.documents ?? [];\n"]],
};
/* What people wrote (headlines, messages, notes) is never translated. */
const AS_WRITTEN = {
  "02": [
    [
      "page.js",
      "h(\"h3\", {}, r.source.url ?",
      "h(\"h3\", { translate: \"no\" }, r.source.url ?"
    ],
    [
      "page.js",
      "h(\"p\", {}, r.body)",
      "h(\"p\", { translate: \"no\" }, r.body)"
    ],
    [
      "page.js",
      "h(\"li\", {}, x.title,",
      "h(\"li\", {}, h(\"span\", { translate: \"no\" }, x.title),"
    ]
  ],
  "11": [
    [
      "page.js",
      "h(\"h3\", {}, r.source.url ?",
      "h(\"h3\", { translate: \"no\" }, r.source.url ?"
    ],
    [
      "page.js",
      "h(\"p\", {}, r.abstract)",
      "h(\"p\", { translate: \"no\" }, r.abstract)"
    ]
  ],
  "17": [
    [
      "page.js",
      "h(\"h3\", {}, `${symbol(r.instrument)}: ${r.title}`)",
      "h(\"h3\", { translate: \"no\" }, `${symbol(r.instrument)}: ${r.title}`)"
    ],
    [
      "page.js",
      "h(\"p\", {}, r.detail)",
      "h(\"p\", { translate: \"no\" }, r.detail)"
    ]
  ],
  "18": [
    [
      "page.js",
      "el(\"h3\", { lang: x.language || null }",
      "el(\"h3\", { translate: \"no\", lang: x.language || null }"
    ],
    [
      "page.js",
      "el(\"p\", { lang: x.language || null }, x.body)",
      "el(\"p\", { translate: \"no\", lang: x.language || null }, x.body)"
    ]
  ],
  "19": [
    [
      "page.js",
      "h(\"p\", { class: \"text\" }, r.text)",
      "h(\"p\", { class: \"text\", translate: \"no\" }, r.text)"
    ],
    [
      "page.js",
      "h(\"b\", {}, r.author)",
      "h(\"b\", { translate: \"no\" }, r.author)"
    ]
  ],
  "21": [
    [
      "page.js",
      "a.urgent ? h(\"span\", { class: \"urgent\" }, \"Urgent: \") : null, a.title)",
      "a.urgent ? h(\"span\", { class: \"urgent\" }, \"Urgent: \") : null, h(\"span\", a.url ? { translate: \"no\" } : {}, a.title))"
    ],
    [
      "page.js",
      "h(\"div\", {}, h(\"h3\", {}, r.name || r.id)",
      "h(\"div\", {}, h(\"h3\", { translate: \"no\" }, r.name || r.id)"
    ]
  ],
  "23": [
    [
      "page.js",
      "h(\"h3\", {}, a.title)",
      "h(\"h3\", { translate: \"no\" }, a.title)"
    ],
    [
      "page.js",
      "h(\"h3\", {}, marked(r.title, r.matched))",
      "h(\"h3\", { translate: \"no\" }, marked(r.title, r.matched))"
    ],
    [
      "page.js",
      "h(\"p\", {}, marked(r.excerpt, r.matched))",
      "h(\"p\", { translate: \"no\" }, marked(r.excerpt, r.matched))"
    ]
  ],
  "24": [
    [
      "page.js",
      "el(\"li\", {}, link(n.title, n.source.url)",
      "el(\"li\", {}, el(\"span\", { translate: \"no\" }, link(n.title, n.source.url))"
    ]
  ]
};
for (const [id, list] of Object.entries(AS_WRITTEN)) (PATCHES[id] ??= []).push(...list);
const read = (f) => readFileSync(f, "utf8"), list = [];
for (const repo of readdirSync(from)) {
  const root = join(from, repo), file = join(root, "bloom.json");
  if (!existsSync(file)) continue;
  const manifest = JSON.parse(read(file)), { id } = manifest;
  if (only.length && !only.includes(id)) continue;
  const to = join(out, id), src = join(root, "src");
  rmSync(to, { recursive: true, force: true }); mkdirSync(to, { recursive: true });
  for (const name of readdirSync(src)) {
    if (SHARED.includes(name) || name === "start.js") continue; // start.js only sets the look of a page opened alone
    if (!/\.(js|css)$/.test(name)) { cpSync(join(src, name), join(to, name), { recursive: true }); continue; }
    let text = read(join(src, name));
    for (const [f, a, b] of PATCHES[id] ?? []) {
      if (f !== name) continue;
      if (!text.includes(a)) throw new Error(`${repo}/src/${name} no longer has: ${a.slice(0, 90)}`);
      text = text.replaceAll(a, b);
    }
    if (name.endsWith(".css")) text = scope(text, `.fn-${id}`);
    else text = text.replaceAll('"../shared/bloom-ui.js"', /connectFrame|storage|mountPage|shareResult/.test(text) || name === "page.js" ? '"./ui.js"' : '"../../shared/ui.js"').replaceAll('"../shared/bloom-core.js"', '"../../shared/bloom-core.js"')
      .replace(/"\.\/(lib|import|fundamentals|charges)\.js"/g, '"../../shared/$1.js"');
    if (/window\.parent|document\.body|location\.hash|localStorage/.test(text)) console.warn(`look at ${id}/${name}: it reaches outside its own screen`);
    writeFileSync(join(to, name), text);
  }
  writeFileSync(join(to, "ui.js"), `export * from "../../shared/ui.js";\nimport { placeOf } from "../../app/host.js";\nexport const { mountPage, connectFrame, storage, shareResult, saveThroughDashboard, removeMine, unreadAlerts, feeds, company, tabs } = placeOf("${id}");\n`);
  const page = read(join(to, "page.js"));
  if (page.includes('"./kit.js"')) writeFileSync(join(to, "kit.js"), manifest.kind === "data"
    ? `export * from "../../shared/data-kit.js";\nimport * as ui from "./ui.js";\nimport { dataKit } from "../../shared/data-kit.js";\nexport const { startPage, remember } = dataKit(ui, ${JSON.stringify({ title: manifest.title, description: manifest.description })});\n`
    : `export * from "../../shared/analysis-kit.js";\nimport * as ui from "./ui.js";\nimport { analysisKit } from "../../shared/analysis-kit.js";\nexport const { app, store } = analysisKit(ui);\n`);
  writeFileSync(join(to, "bloom.json"), JSON.stringify(manifest, null, 2) + "\n");
  if (existsSync(join(root, "tools/sources.mjs"))) writeFileSync(new URL(`../test/support/sources-${id}.mjs`, import.meta.url), read(join(root, "tools/sources.mjs")).replaceAll("../shared/", "../../shared/").replaceAll("../src/", `../../functions/${id}/`));
  const tests = join(root, "test");
  if (existsSync(tests)) for (const t of readdirSync(tests)) if (t.endsWith(".js") && t !== "service.test.js") {
    const text = read(join(tests, t)).replaceAll("../src/", `../../functions/${id}/`).replaceAll("../shared/", "../../shared/").replace(/\.\.\/\.\.\/functions\/\d\d\/(lib|import|fundamentals|charges)\.js/g, "../../shared/$1.js").replaceAll("../../shared/bloom-service.js", "../support/bloom-service.js").replaceAll("../../shared/bloom-ui.js", "../../shared/ui.js").replaceAll(`test("manifest, symbols and offline list", `, `test("manifest, symbols and offline list", { skip: "about its own repository; tools/files.mjs --check covers the terminal" }, `).replaceAll("../tools/sources.mjs", "../support/sources-24.mjs").replaceAll("../bloom.json", `../../functions/${id}/bloom.json`);
    if (text.includes("../cli.js") || t === "hindi.test.js") continue; // the server and command line stay in the function's own repository
    mkdirSync(new URL(`../test/${id}/`, import.meta.url), { recursive: true });
    writeFileSync(new URL(`../test/${id}/${t}`, import.meta.url), text);
  }
  if (existsSync(tests)) for (const t of readdirSync(tests)) if (t.endsWith(".json")) cpSync(join(tests, t), new URL(`../test/${id}/${t}`, import.meta.url).pathname);
  list.push(id);
}
console.log(`${list.length} functions: ${list.sort().join(" ")}`);
