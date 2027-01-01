import { formatIST } from "../../shared/bloom-core.js";
import { barList, clear, h } from "./ui.js";
import { choose, instrumentsOf, panel, searchBox, sourceLink, startPage, symbol } from "./kit.js";
import * as rules from "./index.js";
import { SOURCES } from "./sources.js";

const pick = { query: "", category: "", instrument: "" };

const story = (r) => h("article", { class: "story stack", lang: r.language ?? null },
  h("h3", { translate: "no" }, r.source.url ? h("a", { href: r.source.url, target: "_blank", rel: "noopener noreferrer" }, r.title) : r.title),
  r.body ? h("p", { translate: "no" }, r.body) : null,
  h("p", { class: "small muted", lang: "en" }, [rules.isMarketWide(r) ? "Whole market" : symbol(r.instrument), r.category, sourceLink(r.source), formatIST(r.at)].flatMap((x, i) => (i ? [" · ", x] : [x]))));

startPage({
  rules, sources: SOURCES,
  draw(ws, context) {
    if (context.instrument) pick.instrument = ws.records.some((r) => r.instrument === context.instrument) ? context.instrument : "";
    const { records } = ws, list = h("div", { class: "stories" }), count = h("p", { class: "small muted", role: "status" });
    let shown = 40;
    const update = () => {
      const found = rules.search(records, { query: pick.query, category: pick.category || undefined, instrument: pick.instrument || undefined });
      count.textContent = `${found.length} of ${records.length} stories`;
      clear(list, found.length ? found.slice(0, shown).map(story) : h("p", { class: "empty" }, "No story matches. Try fewer words or another category."),
        found.length > shown ? h("button", { type: "button", onclick: () => { shown += 40; update(); } }, "Show more") : null);
    };
    const s = rules.summarize(records);
    const set = (k) => (v) => { pick[k] = v; shown = 40; update(); };
    update();
    return [
      h("div", { class: "form-grid" }, searchBox("Search headlines and text", pick.query, set("query")),
        choose("Category", [["", "All categories"], ...Object.keys(s.byCategory).sort()], pick.category, set("category")),
        choose("Company", [["", "All companies"], ...instrumentsOf(records).map((k) => [k, rules.isMarketWide({ instrument: k }) ? "Whole market" : symbol(k)])], pick.instrument, set("instrument"))),
      h("div", { class: "cols side" }, panel("Stories", list, { side: count, flush: true }),
        h("div", { class: "stack" }, panel("By category", barList({ label: "Stories by category", rows: Object.entries(s.byCategory).map(([label, value]) => ({ label, value })) })),
          s.repeats.length ? panel("Carried more than once", h("ul", { class: "plain-list" }, s.repeats.map((x) => h("li", {}, h("span", { translate: "no" }, x.title), h("span", { class: "muted" }, `, ${x.records.length} times`))))) : null)),
    ];
  },
  form: { title: "Add a story by hand", fields: { instrument: { label: "Company, or NIFTY 50 for the whole market", example: "RELIANCE" }, title: { label: "Headline" }, category: "Category", country: { label: "Country code", required: false }, sourceName: { label: "Publisher", required: true }, sourceUrl: { label: "Link", required: false }, body: { label: "Summary in your own words", long: true } }, defaults: { country: "IN", category: "Company" } },
  about: h("p", {}, "News text belongs to its publisher. Store a headline, a link and your own summary unless you have a licence for more."),
});
