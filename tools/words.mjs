/** Lists visible text that has no Hindi yet: node tools/words.mjs. Run it after changing any screen. */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { strings } from "./strings.mjs";
import { createTranslator } from "../app/i18n-core.js";
const root = new URL("../", import.meta.url).pathname, json = (f) => JSON.parse(readFileSync(root + f, "utf8"));
const have = Object.assign({}, ...json("app/words/index.json").map((f) => json("app/" + f)));
const skip = new Set(json("app/words/skip.json"));
const files = [...["app", "shared"].flatMap((d) => readdirSync(root + d).filter((f) => f.endsWith(".js")).map((f) => `${d}/${f}`)), ...readdirSync(root + "functions").flatMap((d) => readdirSync(`${root}functions/${d}`).filter((f) => f.endsWith(".js") && !/^(words|ui|kit|xlsx|sources)\.js$/.test(f)).map((f) => `functions/${d}/${f}`)), ...readdirSync(root + "functions").map((d) => `functions/${d}/bloom.json`)];
const tr = createTranslator(have); let n = 0;
for (const f of files) {
  const list = f.endsWith(".json") ? [json(f).description] : strings(root + f), left = list.filter((s) => !(s in have) && !skip.has(s) && tr(s) === s);
  if (left.length) { if (!process.argv.includes("--count")) console.log(`## ${f}`); for (const s of left) { n++; if (!process.argv.includes("--count")) console.log(s.replace(/\n/g, "\\n")); skip.add(s); } }
}
for (const f of ["brokers", "local"]) for (const [, s] of readFileSync(`${root}tools/${f}.mjs`, "utf8").matchAll(/(?:Plain\(|error: |trouble = )"([^"]+)"/g)) if (!(s in have) && tr(s) === s && s !== "Not found") { n++; if (!process.argv.includes("--count")) console.log(`tools/${f}.mjs: ${s}`); } // what this computer's part answers
console.log(`${n} without Hindi`); process.exitCode = n ? 1 : 0;
