import { defineRecord, f, istDate } from "../../shared/bloom-core.js";

export const CATEGORIES = ["Company", "Markets", "Economy", "Monetary policy", "Regulation", "Taxation", "Banking", "Energy", "Technology", "Industry", "Agriculture", "Commodities", "Other"];

/** Stories about the whole market rather than one company use this instrument. */
export const MARKET = "NSE:NIFTY 50";
export const SAMPLE_MARKET = "SAMPLE:MARKET";
export const isMarketWide = (r) => r.instrument === MARKET || r.instrument === SAMPLE_MARKET;

export const record = defineRecord({
  title: f.text(300),
  body: f.optional(f.text(4000)),
  category: f.oneOf(...CATEGORIES),
  country: f.pattern(/^[A-Z]{2}$/, "use a two-letter country such as IN"),
  language: f.optional(f.pattern(/^[a-z]{2,3}$/, "use a language code such as en or hi")),
  tags: f.optional(f.list(f.text(40), 12)),
});
export const identity = (r) => [r.source?.name, r.source?.url ?? r.title];

export const count = (values) => {
  const n = new Map();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return Object.fromEntries([...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)));
};

/** Letters, digits and combining marks only, so that Indian scripts survive. */
const plain = (text) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();

/** The same story carried by more than one publisher or company, within three days. */
export function repeats(records) {
  const groups = new Map();
  for (const r of [...records].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const key = plain(r.title);
    if (!key) continue;
    const runs = groups.get(key) ?? groups.set(key, []).get(key);
    const run = runs.at(-1);
    if (run && Date.parse(r.at) - Date.parse(run.at(-1).at) <= 3 * 86400000) run.push(r); else runs.push([r]);
  }
  return [...groups.values()].flat().filter((run) => run.length > 1)
    .map((run) => ({ title: run[0].title, records: run.map(({ instrument, uid }) => ({ instrument, uid })) }));
}

export function summarize(records) {
  return {
    total: records.length,
    latest: records[0]?.at ?? null,
    byInstrument: count(records.map((r) => r.instrument)),
    byCategory: count(records.map((r) => r.category)),
    byCountry: count(records.map((r) => r.country)),
    bySource: count(records.map((r) => r.source.name)),
    byDay: Object.fromEntries(Object.entries(count(records.map((r) => istDate(r.at)))).sort(([a], [b]) => (a < b ? 1 : -1))),
    repeats: repeats(records),
  };
}

/** Every word must appear somewhere in the story. */
export function search(records, { query = "", category, country, instrument } = {}) {
  const words = plain(query).split(" ").filter(Boolean);
  return records.filter((r) => {
    if ((category && r.category !== category) || (country && r.country !== country) || (instrument && r.instrument !== instrument)) return false;
    if (!words.length) return true;
    const text = plain([r.title, r.body ?? "", r.source.name, r.instrument, ...(r.tags ?? [])].join(" "));
    return words.every((w) => text.includes(w));
  });
}

const RULES = [
  ["Monetary policy", /\b(repo rate|monetary policy|mpc|policy rate|liquidity adjustment|crr|open market operation)\b/i],
  ["Taxation", /\b(gst|income[- ]tax|tds|customs duty|cbdt|cbic|direct tax|tax)\b/i],
  ["Regulation", /\b(sebi|adjudication|penalty|penalties|settlement order|final order|interim order|circular|regulations?|recovery certificate|master direction)\b/i],
  ["Economy", /\b(cpi|wpi|iip|inflation|gdp|gva|industrial production|exports?|imports?|trade deficit|fiscal deficit|price index)\b/i],
  ["Banking", /\b(banks?|nbfcs?|deposits?|credit growth|loans?|upi)\b/i],
  ["Energy", /\b(solar|power|electricity|coal|petroleum|natural gas|renewable|crude)\b/i],
  ["Agriculture", /\b(crops?|kharif|rabi|msp|farmers?|monsoon|agricultur\w*|fertili[sz]ers?)\b/i],
  ["Commodities", /\b(gold|silver|bullion|copper|steel prices)\b/i],
  ["Technology", /\b(semiconductors?|software|artificial intelligence|telecom|digital|cyber)\b/i],
  ["Markets", /\b(ipo|stock market|nifty|sensex|mutual funds?|equit(y|ies)|securities|bonds?|auction|t-bills?|treasury bills?)\b/i],
  ["Industry", /\b(manufacturing|factory|plant|msme|textiles?|automobiles?)\b/i],
];
/** A transparent keyword guess. The first matching rule wins. */
export const classify = (text) => RULES.find(([, re]) => re.test(text))?.[0] ?? "Other";
