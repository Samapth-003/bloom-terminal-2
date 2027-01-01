/* Reads what each public source publishes. Nothing here touches the network, so every reader can be tested with a saved page. */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const two = (n) => String(n).padStart(2, "0");
const entity = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: "\"", rsquo: "’", lsquo: "‘", ndash: "–", mdash: "—" };
export const plain = (html) => html.replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&([a-z]+);/gi, (m, n) => entity[n.toLowerCase()] ?? m).replace(/\s+/g, " ").trim();
/** Every table on a page as rows of plain cells. */
export const tables = (html) => [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map(([t]) => [...t.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map(([r]) => [...r.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => plain(m[1]))));
const number = (s) => { const n = Number(String(s ?? "").replace(/[₹,%\s*]/g, "")); return s && /\d/.test(s) && Number.isFinite(n) ? n : null; };
/** "Jul 27, 2041", "27-JUL-2041", "July 27, 2041" as 2041-07-27. */
export function dateOf(text) {
  const t = String(text ?? ""), a = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(t), b = /(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-,\s]+(\d{4})/.exec(t);
  const [d, m, y] = a ? [a[2], a[1], a[3]] : b ? [b[1], b[2], b[3]] : []; const i = MONTHS.indexOf(String(m).toLowerCase());
  return i < 0 ? null : `${y}-${two(i + 1)}-${two(d)}`;
}

/* ---- Reserve Bank of India ---- */
/** The bank's pages carry their contents as JSON for the browser. Returns the parts by the address they came from. */
export function rbiPage(html) {
  const m = /<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/.exec(html); if (!m) throw new Error("the page has changed");
  return Object.fromEntries(Object.entries(JSON.parse(m[1])).filter(([k]) => k.startsWith("httpState")).map(([k, v]) => [k.split("/v1/")[1] ?? k, v.body]));
}
export function rbiList(html) {
  const list = Object.entries(rbiPage(html)).find(([k]) => k.startsWith("listing/items"))?.[1]?.items; if (!Array.isArray(list)) throw new Error("the list has changed");
  return list.map((i) => ({ id: i.nid, title: plain(i.title), slug: i.slug, at: i.date_iso }));
}
export function rbiArticle(html) { const b = Object.entries(rbiPage(html)).find(([k]) => /^press-releases\//.test(k))?.[1]; if (!b?.sections) throw new Error("the release could not be read"); return b.sections.map((s) => s.data?.body ?? "").join("\n"); }

const SECURITY = /(\d{1,2}\.\d{1,2})\s*%\s*([A-Z][A-Za-z ]*?)\s*(20\d\d)/;
/** Until 2019 the bank wrote "7.17 % Government Stock, 2028". */
const short = (c) => c.replace(/(\d)\s+%/g, "$1%").replace(/Government Stock,?\s*(?=20\d\d)/gi, "GS ");
/** Whether a price and a yield can belong to the same bond, give or take the months the year alone leaves open. It catches a figure read from the wrong column. */
export function agrees(coupon, price, yieldPct, years) {
  const at = (n) => { const r = yieldPct / 200, k = Math.max(0, n * 2); return (coupon / yieldPct) * 100 * (1 - (1 + r) ** -k) + 100 * (1 + r) ** -k; }, a = at(years - 0.6), b = at(years + 0.6);
  return price > Math.min(a, b) - 0.6 && price < Math.max(a, b) + 0.6;
}
/** Cut-off prices and yields of one auction of central government bonds or treasury bills. */
export function readAuction(body, title = "", on = "") {
  const single = /^\s*(91|182|364)\D{0,2}\s*days?/i.exec(title)?.[0]; // until 2019 each bill had its own release, with its length in the title only
  for (const found of tables(body)) {
    const rows = single ? [["", single], ...found] : found.map((r) => r.map(short));
    const at = rows.findIndex((r) => r.some((c) => SECURITY.test(c) || /GS\s*20\d\d/i.test(c) || /^\D{0,3}(91|182|364)\D{0,2}\s*-?\s*days?/i.test(c))); if (at < 0) continue;
    const names = rows[at].filter((c) => SECURITY.test(c) || /(GS|SGrB|FRB|Floating)\D*20\d\d/i.test(c) || /(91|182|364)\D{0,2}\s*-?\s*days?/i.test(c)), n = names.length, last = (r) => r.slice(-n), out = [];
    const line = rows.findIndex((r) => r.some((c) => /cut[\s-]*off\s*(price|yield)/i.test(c))); if (line < 0) continue;
    const from = (i, word) => { const same = rows[i] ?? [], next = rows[i + 1] ?? [], find = (c) => new RegExp(`${word}\\s*:?\\s*([\\d.]+)`, "i").exec(c ?? "")?.[1]; const source = last(same).some(find) ? last(same) : next.length >= n ? last(next) : []; return source.map((c) => number(find(c))); };
    const price = last(rows[line]).map((c) => number(c.replace(/\(.*$/, ""))), cut = from(line, "YTM"), mean = rows.findIndex((r) => r.some((c) => /weighted average (price|yield)/i.test(c))), way = mean < 0 ? [] : from(mean, "WAY");
    names.forEach((raw, i) => {
      // A new bond is sold by yield, so its price cell holds the interest rate.
      let p = price[i] ?? null, y = cut[i] ?? null; if (y === null && /%/.test(last(rows[line])[i] ?? "")) { y = p; p = 100; } if (y === null || !(y > 0 && y < 20)) return;
      const bill = /(91|182|364)\D{0,2}\s*-?\s*days?/i.exec(raw), s = SECURITY.exec(raw), year = /20\d\d/.exec(raw)?.[0]; if (bill) return void out.push({ days: +bill[1], price: p, yieldPct: y, average: way[i] ?? null });
      // The yield at which a new bond is first sold becomes its interest rate.
      const coupon = s ? +s[1] : /new/i.test(raw) ? y : null; if (coupon === null) return;
      if (on && p !== null && p !== 100 && !agrees(coupon, p, y, +year + 0.5 - (+on.slice(0, 4) + (+on.slice(5, 7) - 0.5) / 12))) return;
      out.push({ name: `${coupon.toFixed(2)}% ${s ? s[2].trim() : raw.replace(/[*#@]/g, "").replace(/\bnew\b/i, "").replace(/20\d\d.*$/, "").trim()} ${year}`, coupon, price: p, yieldPct: y, average: way[i] ?? null });
    });
    if (out.length) return out;
  }
  return [];
}
/** The day each bond is paid back, from the notice before an auction. */
export function readMaturities(body) {
  const out = {};
  for (const rows of tables(body)) for (const r of rows) { const i = r.findIndex((c) => SECURITY.test(c)); if (i < 0) continue; const s = SECURITY.exec(r[i]), d = r.slice(i + 1, i + 3).map(dateOf).find(Boolean); if (d && d.startsWith(s[3])) out[`${(+s[1]).toFixed(2)}% ${s[2].trim()} ${s[3]}`] = d; }
  return out;
}
/** State government bonds sold on one day. `day` is the auction day. */
export function readStates(body, day) {
  const out = [];
  for (const rows of tables(body)) {
    let names = null, tenor = [], yields = [];
    const done = () => { names?.forEach((raw, i) => { const year = +/20\d\d/.exec(raw)?.[0], y = number(yields[i]), t = tenor[i] ?? "", old = /(\d{1,2}\.\d{1,2})\s*%/.exec(t), issued = dateOf(/issued on (.*)$/i.exec(t)?.[1]); if (!year || !(y > 0 && y < 20)) return; const [, m, d] = (issued ?? day).split("-"); if (`${m}-${d}` === "02-29") return; out.push({ name: `${(old ? +old[1] : y).toFixed(2)}% ${raw.replace(/[*#@$^]/g, "").replace(/\s+/g, " ").trim()}`, coupon: old ? +old[1] : y, maturity: `${year}-${m}-${d}`, yieldPct: y, fresh: !old }); }); names = null; };
    for (const r of rows) {
      const found = r.filter((c) => /\b(SGS|SDL)\b.*20\d\d/.test(c) && !/re-?issue/i.test(c));
      if (found.length && found.length >= r.filter(Boolean).length - 1) { done(); names = found; tenor = []; yields = []; }
      else if (names && /^tenor/i.test(r[0])) tenor = r.slice(-names.length);
      else if (names && /^cut-?\s?off yield/i.test(r[0])) yields = r.slice(-names.length);
    }
    done();
  }
  return out;
}
/** Weekly figures: dollar reserves, and growth of deposits, credit and money. */
export function readWeekly(body) {
  const out = {}, all = tables(body), text = plain(body);
  const row = (re, where = () => true) => { for (const t of all) if (where(t)) { const r = t.find((x) => x.some((c) => re.test(c))); if (r) return r.slice(r.findIndex((c) => re.test(c)) + 1); } return null; };
  const has = (re) => (t) => t.some((r) => r.some((c) => re.test(c)));
  const total = row(/^1?\.?\s*Total Reserves/i, has(/US\s*\$|Foreign Currency Assets/i)), on = /Foreign Exchange Reserves[\s\S]{0,40}?As on\s+([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4})/i.exec(text) ?? /As on\s+([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4})/i.exec(text);
  if (total && on && number(total[1]) > 100000) out.reserves = { date: dateOf(on[1]), value: number(total[1]) / 1000 };
  const when = dateOf(/Outstanding as on\s+([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4})/i.exec(text)?.[1]);
  if (when) for (const [key, id] of [["deposits", /^2\.1a\s*Growth/i], ["credit", /^7\.?1?a\s*Growth/i]]) { const v = number(row(id)?.at(-1)); if (v !== null && Math.abs(v) < 60) out[key] = { date: when, value: v }; }
  return out;
}

/* ---- other publishers ---- */
/** Rupees for one unit of each currency (100 for the yen), worked out from the European Central Bank's rates against the euro. Oldest first. */
export function readEcb(csv, from) {
  const [head, ...rows] = csv.trim().split(/\r?\n/).map((l) => l.split(",").map((c) => c.trim())), col = Object.fromEntries(head.map((h, i) => [h, i])); if (!(col.INR > 0)) throw new Error("the rupee is missing");
  return rows.map((r) => { const v = (c) => Number(r[col[c]]), inr = v("INR"); return [r[0], +(inr / v("USD")).toFixed(4), +inr.toFixed(4), +(inr / v("GBP")).toFixed(4), +((100 * inr) / v("JPY")).toFixed(4)]; }).filter((r) => r[0] >= from && r.slice(1).every((x) => x > 0 && Number.isFinite(x))).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
/** Two columns, day and price. A day such as 2026-11 becomes the first of that month. */
export const readPairs = (csv, from) => csv.trim().split(/\r?\n/).slice(1).map((l) => l.split(",")).map(([d, p]) => [d.length === 7 ? `${d}-01` : d, Number(p)]).filter(([d, p]) => /^\d{4}-\d\d-\d\d$/.test(d) && d >= from && p > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Monthly rows of the statistics ministry's older series, as [month, index, growth in a year]. */
export function readMospi(text, { value, growth, keep = () => true }) {
  const a = JSON.parse(text); if (a.statusCode !== true || !a.data?.length) throw new Error("no figures came back");
  return a.data.filter(keep).map((r) => [`${r.year}-${two(LONG.indexOf(r.month) + 1)}`, number(r[value]), growth ? number(r[growth]) : null]).filter((r) => r[1] !== null && !r[0].endsWith("-00")).sort((x, y) => (x[0] < y[0] ? -1 : 1));
}
/** The last day of each rate meeting, when the decision is announced: "April 6, 7 and 8, 2026". */
export const readMeetings = (body) => tables(body).flat(2).concat(plain(body).match(/[A-Z][a-z]+ \d{1,2},[\d ,and]+ \d{4}/g) ?? []).map((c) => /([A-Z][a-z]{2,8})\s+\d{1,2}(?:\s*(?:,|and|to)\s*(?:[A-Z][a-z]{2,8}\s+)?\d{1,2})*\s*(?:,|and|to)\s*(?:([A-Z][a-z]{2,8})\s+)?(\d{1,2}),\s*(\d{4})/.exec(c)).filter(Boolean).map((m) => dateOf(`${m[2] ?? m[1]} ${m[3]}, ${m[4]}`)).filter((d, i, a) => d && a.indexOf(d) === i).sort();
/** Treasury bill auction days and the crores on offer. */
export const readCalendar = (body) => tables(body).flat().map((r) => [dateOf(r[0]), number(r.at(-1))]).filter(([d, n]) => d && n > 0);
