import { h, notice, table } from "./ui.js";
import { choose, panel, sourceLink, startPage, symbol } from "./kit.js";
import * as rules from "./index.js";

const pick = { instrument: null };
const names = (list) => list.map(symbol).join(", ");

startPage({
  rules,
  draw(ws, context) {
    const s = rules.summarize(ws.records), all = Object.keys(s.companies);
    if (!all.length) return notice("There are no supply links yet. Import a file or add a link below.");
    if (s.companies[context.instrument]) pick.instrument = context.instrument;
    if (!s.companies[pick.instrument]) pick.instrument = [...all].sort((a, b) => s.companies[b].customers.length - s.companies[a].customers.length)[0];
    const edges = rules.links(ws.records), body = h("div", { class: "stack", style: { gap: "20px" } });
    const draw = () => {
      const me = pick.instrument, c = s.companies[me], hit = rules.impact(ws.records, { instrument: me });
      const go = (k) => () => { pick.instrument = k; draw(); body.querySelector("select").focus({ preventScroll: true }); };
      const card = (k, products) => h("button", { type: "button", class: "node", onclick: go(k) }, h("b", {}, symbol(k)), products.length ? h("span", { class: "small muted" }, products.join(", ")) : null);
      const products = (from, to) => edges.filter((e) => e.instrument === from && e.customer === to).map((e) => (e.share === undefined ? e.product : `${e.product} ${e.share}%`));
      const column = (title, list, empty) => h("div", { class: "tier stack" }, h("h3", {}, title), list.length ? list : h("p", { class: "muted" }, empty));
      body.replaceChildren(h("div", { class: "form-grid" }, choose("Company", all.map((k) => [k, symbol(k)]), me, (v) => { pick.instrument = v; draw(); })),
        panel("Supply chain", h("div", { class: "stack" }, h("div", { class: "chain" },
          column("Suppliers of suppliers", c.secondTierSuppliers.map((k) => card(k, [`supplies ${names(c.suppliers.filter((x) => s.companies[k].customers.includes(x)))}`])), "None known"),
          column("Suppliers", c.suppliers.map((k) => card(k, products(k, me))), "None known"),
          h("div", { class: "tier focus stack" }, h("h3", {}, "Selected"), h("div", { class: "node" }, h("b", {}, symbol(me)))),
          column("Customers", c.customers.map((k) => card(k, products(me, k))), "None known")),
        h("p", { class: "small muted" }, "Goods move from left to right, or from top to bottom on a phone. A percentage is the share of the customer's purchases of that product."))),
        h("div", { class: "cols two" }, panel(`If ${symbol(me)} stopped supplying`, h("div", { class: "stack" },
          hit.reached.length ? h("ul", { class: "plain-list" }, hit.reached.map((x) => h("li", {}, h("b", {}, symbol(x.instrument)), h("span", { class: "muted" }, x.steps === 1 ? ", a direct customer" : `, ${x.steps} steps away: ${x.path.map(symbol).join(" → ")}`)))) : h("p", {}, "No known customer would be reached."),
          hit.soleFor.length ? notice(`Only known source for ${hit.soleFor.map((x) => `${symbol(x.customer)} (${x.product})`).join(", ")}.`, "warn") : null)),
        panel("Depends on one supplier", c.singleSourced.length ? h("ul", { class: "plain-list" }, c.singleSourced.map((x) => h("li", {}, x.product, h("span", { class: "muted" }, ` from ${symbol(x.supplier)}`)))) : h("p", {}, "No product has a single known source."))),
        s.loops.length ? panel("Companies that supply each other in a loop", h("ul", { class: "plain-list" }, s.loops.map((x) => h("li", {}, names(x))))) : null ?? "",
        panel("All links", table({ caption: "Supply links", rows: edges, columns: [{ label: "Supplier", sort: (r) => r.instrument, cell: (r) => symbol(r.instrument) }, { label: "Customer", sort: (r) => r.customer, cell: (r) => symbol(r.customer) }, { label: "Product", sort: (r) => r.product, cell: (r) => r.product }, { label: "Share", right: true, sort: (r) => r.share, cell: (r) => (r.share === undefined ? "–" : `${r.share}%`) }, { label: "Source", cell: (r) => sourceLink(r.source) }] }), { flush: true }));
    };
    draw();
    return body;
  },
  form: { title: "Add a link by hand", fields: { instrument: { label: "Supplier", example: "TATASTEEL" }, customer: { label: "Customer", example: "MARUTI" }, product: "Product or service", share: "Share of the customer's purchases (%)", ended: "Ended on", sourceName: { label: "Where you read it", required: true }, sourceUrl: { label: "Link", required: false } } },
  about: h("p", {}, "No free database lists Indian supply links. Annual reports, credit rating notes and order announcements name many of them. Record where you read each one. A missing link means it is not known, not that it does not exist."),
});
