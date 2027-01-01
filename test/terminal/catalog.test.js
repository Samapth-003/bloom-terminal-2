import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { FUNCTIONS, GROUPS, byId } from "../../app/catalog.js";
test("each function has its files, its own code and known inputs", () => {
  assert.equal(new Set(FUNCTIONS.map((f) => f.code)).size, FUNCTIONS.length);
  for (const f of FUNCTIONS) {
    assert.ok(GROUPS.some(([g]) => g === f.group), f.id);
    for (const file of ["page.js", "index.js", "ui.js"]) assert.ok(existsSync(new URL(`../../functions/${f.id}/${file}`, import.meta.url)), `${f.id}/${file}`);
    for (const [, from] of f.inputs) assert.ok(from === "00" || from === "auto" || byId(from), `${f.id} reads ${from}`);
  }
});
