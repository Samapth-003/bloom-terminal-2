import { BloomError, defineRecord, f } from "../../shared/bloom-core.js";

/** `instrument` supplies `product` to `customer`. `share` is the percent of the customer's purchases of that product. */
export const record = defineRecord({
  customer: f.instrument(),
  product: f.text(120),
  share: f.optional(f.number(0, 100)),
  ended: f.optional(f.date()),
}, {
  refine(r) {
    if (r.instrument === r.customer) fail("A company cannot supply itself", "customer");
    if (r.customer.startsWith("SAMPLE:") !== r.instrument.startsWith("SAMPLE:")) fail("Sample and real companies cannot be linked", "customer");
  },
});
const fail = (message, field) => { throw new BloomError("INVALID_INPUT", message, { field }); };
export const identity = (r) => [r.customer, r.product, r.at];

/** A lone supplier counts as the only source unless its stated share is below 100%. */
const whole = (e) => e.share === undefined || e.share >= 99.5;
const fold = (text) => text.toLowerCase().replace(/\s+/g, " ").trim();

/** Latest disclosure of each supplier, customer and product. Ended links are left out. */
export function links(records) {
  const latest = new Map();
  for (const r of records) {
    const key = JSON.stringify([r.instrument, r.customer, fold(r.product)]);
    const old = latest.get(key);
    if (!old || Date.parse(r.at) > Date.parse(old.at) || (r.at === old.at && r.uid > old.uid)) latest.set(key, r);
  }
  return [...latest.values()].filter((r) => !r.ended)
    .sort((a, b) => (`${a.instrument}|${a.customer}|${a.product}` < `${b.instrument}|${b.customer}|${b.product}` ? -1 : 1));
}

function graph(edges) {
  const up = new Map(), down = new Map();
  const add = (map, from, to) => { if (!map.has(from)) map.set(from, new Set()); map.get(from).add(to); };
  for (const e of edges) {
    add(down, e.instrument, e.customer); add(up, e.customer, e.instrument);
    if (!up.has(e.instrument)) up.set(e.instrument, new Set());
    if (!down.has(e.customer)) down.set(e.customer, new Set());
  }
  return { up, down };
}

/** Every company reachable from `start`, with the fewest steps and one shortest path. */
function reach(next, start) {
  const found = new Map([[start, [start]]]);
  const queue = [start];
  for (let i = 0; i < queue.length; i += 1) {
    for (const node of [...(next.get(queue[i]) ?? [])].sort()) {
      if (found.has(node)) continue;
      found.set(node, [...found.get(queue[i]), node]);
      queue.push(node);
    }
  }
  found.delete(start);
  return [...found].map(([instrument, path]) => ({ instrument, steps: path.length - 1, path }));
}

/** If `instrument` stopped supplying: who is reached downstream, and who depends on it alone for a product. */
export function impact(records, { instrument } = {}) {
  const edges = links(records);
  const reached = reach(graph(edges).down, instrument);
  const soleFor = edges.filter((e) => e.instrument === instrument && whole(e) && !edges.some((x) => x !== e && x.instrument !== instrument && x.customer === e.customer && fold(x.product) === fold(e.product)))
    .map((e) => ({ customer: e.customer, product: e.product }));
  return { instrument, reached, soleFor };
}

/** Companies that supply each other in a loop (strongly connected groups), found without recursion. */
function loops({ up, down }) {
  const order = [], seen = new Set();
  for (const root of [...down.keys()].sort()) {
    if (seen.has(root)) continue;
    seen.add(root);
    const stack = [[root, [...down.get(root)].values()]];
    while (stack.length) {
      const [node, iterator] = stack.at(-1);
      const step = iterator.next();
      if (step.done) { order.push(node); stack.pop(); } else if (!seen.has(step.value)) { seen.add(step.value); stack.push([step.value, [...down.get(step.value)].values()]); }
    }
  }
  const done = new Set(), out = [];
  for (const root of order.reverse()) {
    if (done.has(root)) continue;
    const group = [], stack = [root];
    done.add(root);
    while (stack.length) {
      const node = stack.pop();
      group.push(node);
      for (const x of up.get(node)) if (!done.has(x)) { done.add(x); stack.push(x); }
    }
    if (group.length > 1) out.push(group.sort());
  }
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

export function summarize(records) {
  const edges = links(records);
  const g = graph(edges);
  const companies = {};
  for (const node of [...g.up.keys()].sort()) {
    const direct = g.up.get(node);
    const second = new Set([...direct].flatMap((s) => [...g.up.get(s)]));
    const bought = new Map();
    for (const e of edges) if (e.customer === node) { const k = fold(e.product); if (bought.has(k)) bought.get(k).push(e); else bought.set(k, [e]); }
    companies[node] = {
      suppliers: [...direct].sort(), customers: [...g.down.get(node)].sort(),
      secondTierSuppliers: [...second].filter((s) => s !== node && !direct.has(s)).sort(),
      singleSourced: [...bought.values()].filter((list) => list.length === 1 && whole(list[0])).map(([e]) => ({ product: e.product, supplier: e.instrument })),
    };
  }
  return { links: edges.length, companies, loops: loops(g) };
}
