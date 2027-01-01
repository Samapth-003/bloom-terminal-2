/** Writes files.js, the list of files kept on the device. Run it before every release: node tools/files.mjs (add --check to only compare). */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
const root = new URL("../", import.meta.url).pathname, list = ["index.html", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png"];
const walk = (d) => { for (const e of readdirSync(root + d, { withFileTypes: true })) { const f = `${d}/${e.name}`; if (e.isDirectory()) walk(f); else if (!/skip\.json$|data\/auto\/seen\.json$/.test(f)) list.push(f); } };
for (const d of ["app", "shared", "functions", "data"]) walk(d);
list.sort();
// Collected figures change several times a day without a release, so only their names count. seen.json is for the collector alone.
const AUTO = /^data\/auto\//, hash = createHash("sha256"); for (const f of [...list, "sw.js"]) { hash.update(f); if (!AUTO.test(f)) hash.update(readFileSync(root + f)); }
const text = `self.BLOOM_FILES = ${JSON.stringify({ version: hash.digest("hex").slice(0, 12), list: ["./", ...list.filter((f) => f !== "index.html")] }, null, 1)};\n`;
if (process.argv.includes("--check")) { if (!existsSync(root + "files.js") || readFileSync(root + "files.js", "utf8") !== text) { console.error("files.js is out of date. Run: node tools/files.mjs"); process.exit(1); } } else writeFileSync(root + "files.js", text);
console.log(`${list.length} files`);
