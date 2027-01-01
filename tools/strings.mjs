/** Lists the text people can see, taken from the source. Inserted values become {0}, {1}. */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const req = createRequire(import.meta.url);
let ts; try { ts = req("typescript"); } catch { ts = req("/opt/node-tools/node_modules/typescript"); }
const skipAttr = new Set(["class", "type", "id", "name", "for", "role", "style", "href", "inputmode", "autocomplete", "rel", "target", "kind", "key", "uid", "viewBox", "d", "fill", "stroke", "accept", "scope", "autocapitalize", "spellcheck", "tabindex", "method", "color", "csv", "axis", "side", "from", "view", "is"]);
export function strings(file) {
  const src = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true), out = new Set();
  const add = (t) => { t = t.trim(); if (/[A-Za-z]{2}/.test(t.replace(/\{\d+\}/g, "")) ) out.add(t); };
  const plain = (t) => /^[A-Z]/.test(t.trim()) ? !/^[A-Z0-9_]+$/.test(t.trim()) || t.length < 6 : /\s/.test(t.trim());
  const visit = (n) => {
    const p = n.parent;
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isRegularExpressionLiteral(n)) return;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const prop = p && ts.isPropertyAssignment(p) && p.initializer === n ? p.name.getText().replace(/["']/g, "") : null;
      const isKey = p && ts.isPropertyAssignment(p) && p.name === n;
      const cmp = p && ts.isBinaryExpression(p) && /^(===|!==|==|!=)$/.test(p.operatorToken.getText());
      const call = p && ts.isCallExpression(p) && p.arguments[0] === n && /(^|\.)(h|el|svg|querySelector|querySelectorAll|addEventListener|get|set|includes|has|append|dispatchEvent|createElement|getElementById|startsWith|endsWith|split|join|replace|replaceAll|setAttribute|getAttribute|closest|matchMedia|remember|state|store)$/.test(p.expression.getText());
      if (!(prop && skipAttr.has(prop)) && !isKey && !cmp && !call && plain(n.text)) add(n.text);
      return;
    }
    if (ts.isTemplateExpression(n)) {
      const prop = p && ts.isPropertyAssignment(p) && p.initializer === n ? p.name.getText().replace(/["']/g, "") : null;
      let i = 0, t = n.head.text; for (const s of n.templateSpans) t += `{${i++}}` + s.literal.text;
      if (!(prop && skipAttr.has(prop)) && /[A-Za-z]{2}/.test(t) && !/^[MLHVQ]\{|var\(|translate\(|^bloom|^(https?:|#|\.)|[<>]/.test(t) && (/\s/.test(t.trim()) || /^[A-Z]/.test(t))) add(t);
    }
    ts.forEachChild(n, visit);
  };
  visit(src); return [...out];
}
if (process.argv[1] === new URL(import.meta.url).pathname) { const all = new Map(); for (const f of process.argv.slice(2)) for (const s of strings(f)) if (!all.has(s)) all.set(s, f); for (const [s] of all) console.log(JSON.stringify(s)); }
