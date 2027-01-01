import { formatIST, isInstrument, toIST } from "../../shared/bloom-core.js";
import { clear, errorText, h, notice, storage } from "./ui.js";
import { instrumentsOf, panel, searchBox, startPage, symbol } from "./kit.js";
import { readInstrument, toRecord } from "../../shared/import.js";
import * as rules from "./index.js";

const pick = { room: null, query: "", reply: null, drafts: new Map(), pending: new Map() };
const unique = () => `m-${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(36)).join("")}`.slice(0, 60);

startPage({
  rules,
  draw(ws, context) {
    const rooms = rules.summarize(ws.records), all = instrumentsOf(ws.records);
    if (isInstrument(context.instrument)) pick.room = context.instrument;
    pick.room ??= [...all].sort((a, b) => (rooms[a].latest < rooms[b].latest ? 1 : -1))[0] ?? null;
    if (pick.room && ws.place !== "sample" && pick.room.startsWith("SAMPLE:") && !rooms[pick.room]) pick.room = all[0] ?? null;
    const talk = h("div"), side = h("div", { class: "rooms" });
    const choose = (k) => { pick.room = k; pick.reply = null; pick.query = ""; draw(); };
    const message = (r, reply) => h("article", { class: `message ${reply ? "reply" : ""}` }, h("p", { class: "small" }, h("b", { translate: "no" }, r.author), h("span", { class: "muted" }, ` ${formatIST(r.at, "short")}`)), h("p", { class: "text", translate: "no" }, r.text),
      ws.place === "frame" ? null : h("button", { type: "button", class: "plain", "aria-label": `Reply to ${r.author}`, onclick: () => { pick.reply = r.uid; draw(); talk.querySelector("textarea").focus(); } }, "Reply"));
    const draw = () => {
      clear(side, all.map((k) => h("button", { type: "button", class: "plain room", "aria-pressed": String(k === pick.room), onclick: () => choose(k) }, h("span", {}, symbol(k)), h("span", { class: "small muted" }, `${rooms[k].messages}`))));
      if (!pick.room) { clear(talk, notice("Open a room for a company to write the first message.")); return; }
      const found = h("div", { class: "talk" });
      const list = () => {
        if (pick.query.trim()) { const hits = rules.search(ws.records.filter((r) => r.instrument === pick.room), pick.query); clear(found, hits.length ? hits.slice(0, 100).map((r) => message(r)) : h("p", { class: "empty" }, "No message matches.")); return; }
        const threads = rules.threads(ws.records, pick.room);
        clear(found, threads.length ? threads.slice(0, 100).map((t) => h("div", { class: "thread" }, message(t.message), t.replies.map((r) => message(r, true)))) : h("p", { class: "empty" }, "No messages yet."));
      };
      list();
      const parent = ws.records.find((r) => r.instrument === pick.room && r.uid === pick.reply);
      const draft = pick.drafts.get(pick.room) ?? "";
      const name = h("input", { name: "author", required: true, maxlength: 60, autocomplete: "name", value: storage.get("19.name", "") });
      const text = h("textarea", { name: "text", rows: 3, required: true, maxlength: 4000, value: draft, oninput: () => { pick.drafts.set(pick.room, text.value); pick.pending.delete(pick.room); } });
      const problem = h("div", { "aria-live": "polite" }), send = h("button", { type: "submit", class: "primary" }, "Send");
      const form = h("form", { class: "stack", novalidate: true, onsubmit: async (e) => {
        e.preventDefault(); clear(problem);
        if (!name.value.trim() || !text.value.trim()) { clear(problem, notice(name.value.trim() ? "Write a message first." : "Add your name first.", "error")); (name.value.trim() ? text : name).focus(); return; }
        storage.set("19.name", name.value.trim());
        const room = pick.room;
        // After a lost connection the same message is sent again under the same id, so it is stored once.
        const row = pick.pending.get(room) ?? { uid: unique(), at: toIST(Date.now()), instrument: room, author: name.value, text: text.value, ...(parent ? { replyTo: parent.uid } : {}), source: { name: "Team room" } };
        pick.pending.set(room, row);
        send.disabled = true;
        try { pick.drafts.delete(room); pick.reply = null; await ws.add([toRecord(rules, row)]); pick.pending.delete(room); } catch (error) { pick.drafts.set(room, text.value); if (parent) pick.reply = parent.uid; clear(problem, notice(errorText(error), "error")); } finally { send.disabled = false; }
      } }, parent ? h("div", { class: "row" }, h("p", { class: "small" }, `Replying to ${parent.author}: ${parent.text.slice(0, 80)}${parent.text.length > 80 ? "…" : ""}`), h("button", { type: "button", class: "plain", onclick: () => { pick.reply = null; pick.pending.delete(pick.room); draw(); } }, "Cancel reply")) : null,
      h("label", {}, "Your name", name), h("label", {}, "Message", text), problem, h("div", { class: "row" }, send, h("span", { class: "small muted" }, "Saved messages cannot be edited.")));
      clear(talk, panel(symbol(pick.room), h("div", { class: "stack" }, ws.place === "frame" ? null : form, searchBox("Search this room", pick.query, (v) => { pick.query = v; list(); }), found)));
    };
    draw();
    const opener = h("input", { name: "room", placeholder: "RELIANCE", autocapitalize: "characters", autocomplete: "off" }), bad = h("div", { "aria-live": "polite" });
    return h("div", { class: "cols talkroom" }, panel("Rooms", [side, ws.place === "frame" ? null : h("form", { class: "pad stack", novalidate: true, onsubmit: (e) => { e.preventDefault(); const k = readInstrument(opener.value); if (!isInstrument(k)) { clear(bad, notice("Type a company symbol, such as RELIANCE.", "error")); return; } choose(k); } }, h("label", {}, "Open a room for a company", opener), bad, h("div", {}, h("button", { type: "submit" }, "Open room")))].filter(Boolean), { flush: true }), talk);
  },
  about: h("div", { class: "stack" }, h("p", {}, "Messages are kept on this device. To pass a discussion on, download it below and send the file. The other person imports it in the same place.")),
});
