import { formatIST } from "../../shared/bloom-core.js";
import { barList, clear, h } from "./ui.js";
import { choose, instrumentsOf, panel, searchBox, sourceLink, startPage, symbol } from "./kit.js";
import * as rules from "./index.js";

const pick = { query: "", author: "", tag: "", instrument: "" };

startPage({
  rules,
  draw(ws, context) {
    if (context.instrument) pick.instrument = ws.records.some((r) => r.instrument === context.instrument) ? context.instrument : "";
    const { records } = ws, s = rules.summarize(records), list = h("div", { class: "notes" }), count = h("span", { class: "small muted", role: "status" });
    let shown = 30;
    const topic = choose("Topic", [["", "All topics"], ...s.topics.map((t) => t.name)], pick.tag, (v) => { pick.tag = v; shown = 30; update(); });
    const note = (r) => h("article", { class: "note stack", lang: r.language ?? null }, h("h3", { translate: "no" }, r.source.url ? h("a", { href: r.source.url, target: "_blank", rel: "noopener noreferrer" }, r.title) : r.title), h("p", { translate: "no" }, r.abstract),
      h("p", { class: "small muted", lang: "en" }, `${r.author}${r.registration ? `, SEBI registration ${r.registration}` : ""} · ${symbol(r.instrument)} · `, sourceLink(r.source), ` · ${formatIST(r.at, "date")}`),
      h("div", { class: "row tags", lang: "en" }, r.tags.map((t) => h("button", { type: "button", "aria-pressed": String(t.toLowerCase() === pick.tag.toLowerCase()), onclick: () => { pick.tag = pick.tag.toLowerCase() === t.toLowerCase() ? "" : s.topics.find((x) => x.name.toLowerCase() === t.toLowerCase())?.name ?? t; topic.querySelector("select").value = pick.tag; update(); } }, t))),
      r.disclosure ? h("details", {}, h("summary", {}, "Author's disclosure"), h("p", {}, r.disclosure)) : null);
    const update = () => {
      const found = rules.search(records, { query: pick.query, author: pick.author || undefined, tag: pick.tag || undefined, instrument: pick.instrument || undefined });
      count.textContent = `${found.length} of ${records.length}`;
      clear(list, found.length ? found.slice(0, shown).map(note) : h("p", { class: "empty" }, "No note matches. Try fewer words or another topic."), found.length > shown ? h("button", { type: "button", onclick: () => { shown += 30; update(); } }, "Show more") : null);
    };
    update();
    return [h("div", { class: "form-grid" }, searchBox("Search notes", pick.query, (v) => { pick.query = v; shown = 30; update(); }), topic,
      choose("Author", [["", "All authors"], ...s.authors.map((a) => a.name)], pick.author, (v) => { pick.author = v; shown = 30; update(); }),
      choose("Company", [["", "All companies"], ...instrumentsOf(records).map((k) => [k, symbol(k)])], pick.instrument, (v) => { pick.instrument = v; shown = 30; update(); })),
    h("div", { class: "cols side" }, panel("Notes", list, { side: count, flush: true }), h("div", { class: "stack" }, panel("Topics", barList({ label: "Notes by topic", rows: s.topics.slice(0, 10).map((t) => ({ label: t.name, value: t.count })) })), panel("Authors", barList({ label: "Notes by author", rows: s.authors.slice(0, 10).map((t) => ({ label: t.name, value: t.count })) }))))];
  },
  form: { title: "Write a note", submit: "Save note", fields: { instrument: { label: "Company", example: "RELIANCE" }, title: "Title", author: { label: "Author", keep: true }, tags: { label: "Topics, separated by ;", example: "Energy; Capacity" }, registration: { label: "SEBI research analyst number", example: "INH000000000", keep: true }, sourceUrl: { label: "Link", required: false }, abstract: { label: "Note", long: true }, disclosure: { label: "Disclosure", long: true, keep: true } } },
  about: h("p", {}, "Keep only research you wrote or are allowed to store. In India, publishing buy or sell recommendations needs SEBI registration. These notes have no rating or target price on purpose."),
});
