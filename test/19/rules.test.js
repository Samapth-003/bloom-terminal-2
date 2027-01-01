import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBatch } from "../../shared/bloom-core.js";
import { createService, listen } from "../support/bloom-service.js";
import * as rules from "../../functions/19/index.js";

const m = (uid, minute, more = {}) => ({ uid, instrument: "NSE:INFY", at: `2026-12-31T10:${String(minute).padStart(2, "0")}:00+05:30`, source: { name: "Team room" }, quality: "user", author: "Dev", text: `Message ${uid}`, ...more });
const manifest = { api: 2, id: "19", name: "Rooms", title: "Rooms", description: "Test", repository: "rooms", version: "2.0.0", phase: 1, kind: "data", immutable: true };

test("replies join the conversation they belong to", () => {
  const list = rules.threads(parseBatch(rules.record, [m("a", 1), m("b", 2, { replyTo: "a" }), m("c", 3, { replyTo: "b" }), m("d", 2), m("e", 4, { replyTo: "gone" })]), "NSE:INFY");
  assert.deepEqual(list.map((t) => [t.message.uid, t.replies.map((r) => r.uid)]), [["e", []], ["a", ["b", "c"]], ["d", []]]);
});
test("replies that point at each other do not hang", () => {
  assert.equal(rules.threads(parseBatch(rules.record, [m("a", 1, { replyTo: "b" }), m("b", 2, { replyTo: "a" })]), "NSE:INFY").flatMap((t) => [t.message, ...t.replies]).length, 2);
});
test("rooms count messages and people", () => {
  const s = rules.summarize(parseBatch(rules.record, [m("a", 1), m("b", 2, { author: "Anika" }), m("c", 1, { instrument: "NSE:TCS" })]));
  assert.deepEqual([s["NSE:INFY"].messages, s["NSE:INFY"].latestAuthor, s["NSE:TCS"].messages], [2, "Anika", 1]);
});
test("the service keeps messages unchanged and replies in their room", async (t) => {
  const key = "k".repeat(40), service = await createService({ manifest, rules, key, mode: "live" }), port = await listen(service.server, 0);
  t.after(() => service.stop());
  const send = async (...rows) => (await fetch(`http://127.0.0.1:${port}/v2/ingest`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(rows) })).status;
  assert.equal(await send(m("a", 1)), 200);
  assert.equal(await send(m("a", 1)), 200);
  assert.equal(await send(m("a", 1, { text: "Changed" })), 409);
  assert.equal(await send(m("b", 2, { replyTo: "a", instrument: "NSE:TCS" })), 422);
  assert.equal(await send(m("b", 2, { replyTo: "missing" })), 422);
  assert.equal(await send(m("c", 4, { replyTo: "d" }), m("d", 3)), 200);
});
