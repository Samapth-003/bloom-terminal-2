import { BloomError, defineRecord, f } from "../../shared/bloom-core.js";

/** One message in a company's room. Saved messages never change. The server sets the author for members. */
export const record = defineRecord({
  author: f.text(60),
  text: f.text(4000),
  replyTo: f.optional(f.pattern(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/, "use the uid of a message")),
}, {
  refine(r) {
    if (r.replyTo === r.uid) throw new BloomError("INVALID_INPUT", "A message cannot reply to itself", { field: "replyTo" });
  },
});

/** Activity in each company's room. Records arrive newest first. */
export function summarize(records) {
  const rooms = {};
  for (const r of records) {
    const room = (rooms[r.instrument] ??= { messages: 0, latest: r.at, latestAuthor: r.author, participants: [] });
    room.messages += 1;
    if (!room.participants.includes(r.author)) room.participants.push(r.author);
  }
  return rooms;
}

/** Called by the service before saving. Every reply needs its parent in the same room. `has(instrument, uid)` checks saved messages. */
export function beforeWrite(r, has) {
  if (r.replyTo && !has(r.instrument, r.replyTo)) throw new BloomError("INVALID_INPUT", "The message you are replying to is not in this room", { field: "replyTo" });
}

/** One room as conversations: each opening message, then its replies in time order. A reply to a reply joins the same conversation. */
export function threads(records, instrument) {
  const mine = records.filter((r) => r.instrument === instrument).sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.uid < b.uid ? -1 : 1));
  const byId = new Map(mine.map((r) => [r.uid, r]));
  const top = (r) => {
    const seen = new Set();
    let x = r;
    while (x.replyTo && byId.has(x.replyTo) && !seen.has(x.uid)) { seen.add(x.uid); x = byId.get(x.replyTo); }
    return x.uid;
  };
  const out = new Map();
  for (const r of mine) { const id = top(r); if (out.has(id)) out.get(id).push(r); else out.set(id, [r]); }
  return [...out.values()].map(([message, ...replies]) => ({ message, replies, latest: (replies.at(-1) ?? message).at }))
    .sort((a, b) => Date.parse(b.latest) - Date.parse(a.latest));
}

export function search(records, query) {
  const words = query.normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
  return records.filter((r) => { const t = `${r.author} ${r.text}`.normalize("NFKC").toLowerCase(); return words.every((w) => t.includes(w)); });
}
