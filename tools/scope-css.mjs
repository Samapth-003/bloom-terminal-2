/** Puts a prefix in front of every selector, so one function's styles never reach another screen. */
export function scope(css, prefix) {
  let i = 0;
  css = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const block = () => {
    let out = "";
    while (i < css.length) {
      const open = css.indexOf("{", i), close = css.indexOf("}", i);
      if (close !== -1 && (open === -1 || close < open)) { i = close + 1; return out; }
      if (open === -1) return out;
      const head = css.slice(i, open).trim(); i = open + 1;
      if (head.startsWith("@media") || head.startsWith("@supports")) { out += `${head} {\n${block()}}\n`; continue; }
      const end = css.indexOf("}", i), body = css.slice(i, end).trim(); i = end + 1;
      if (head.startsWith("@")) { out += `${head} { ${body} }\n`; continue; }
      out += `${split(head).map((s) => `${prefix} ${s}`).join(", ")} { ${body} }\n`;
    }
    return out;
  };
  return block();
}
function split(head) { // commas inside :is() or [] are not separators
  const parts = []; let depth = 0, at = 0;
  for (let k = 0; k < head.length; k++) { const c = head[k]; if (c === "(" || c === "[") depth++; else if (c === ")" || c === "]") depth--; else if (c === "," && !depth) { parts.push(head.slice(at, k).trim()); at = k + 1; } }
  parts.push(head.slice(at).trim()); return parts;
}
