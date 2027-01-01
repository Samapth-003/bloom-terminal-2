import { BloomError, defineRecord, f, round, shiftQuarter } from "../../shared/bloom-core.js";

const percent = () => f.number(0, 100);
/** Shareholding at a quarter end, in percent of shares. `fpi` is foreign, `dii` domestic institutions, `other` everyone else. */
export const record = defineRecord({
  period: f.quarter(),
  promoters: percent(),
  fpi: percent(),
  dii: percent(),
  other: percent(),
  mutualFunds: f.optional(percent()),
  insurance: f.optional(percent()),
  pledged: f.optional(percent()),
  shareholders: f.optional(f.integer(1)),
}, {
  refine(r) {
    const total = r.promoters + r.fpi + r.dii + r.other;
    if (Math.abs(total - 100) > 0.0201) fail(`Promoters, FPI, DII and other add up to ${round(total, 2)}%, not 100%`, "other");
    if ((r.mutualFunds ?? 0) + (r.insurance ?? 0) > r.dii + 0.0101) fail("Mutual funds and insurance cannot exceed the DII total", "mutualFunds");
  },
});
const fail = (message, field) => { throw new BloomError("INVALID_INPUT", message, { field }); };
export const identity = (r) => [r.period, r.at];
export const GROUPS = ["promoters", "fpi", "dii", "other"];

/** Latest filing for each quarter, oldest first. Changes are in percentage points against the quarter just before. */
export function history(records, instrument) {
  const chosen = new Map();
  for (const r of records) {
    if (r.instrument !== instrument) continue;
    const old = chosen.get(r.period);
    if (!old || Date.parse(r.at) > Date.parse(old.at) || (r.at === old.at && r.uid > old.uid)) chosen.set(r.period, r);
  }
  return [...chosen.values()].sort((a, b) => (a.period < b.period ? -1 : 1)).map((r) => {
    const before = chosen.get(shiftQuarter(r.period, -1));
    const diff = (k) => (before && r[k] !== undefined && before[k] !== undefined ? round(r[k] - before[k], 2) : null);
    return {
      period: r.period, at: r.at, uid: r.uid, source: r.source, quality: r.quality,
      promoters: r.promoters, fpi: r.fpi, dii: r.dii, other: r.other,
      mutualFunds: r.mutualFunds ?? null, insurance: r.insurance ?? null, pledged: r.pledged ?? null, shareholders: r.shareholders ?? null,
      institutions: round(r.fpi + r.dii, 2),
      changes: { promoters: diff("promoters"), fpi: diff("fpi"), dii: diff("dii"), other: diff("other"), pledged: diff("pledged"),
        institutions: before ? round(r.fpi + r.dii - before.fpi - before.dii, 2) : null },
    };
  });
}

/** Facts worth checking, stated as facts. Listed companies must normally keep at least 25% with the public. */
function observations(rows) {
  const last = rows.at(-1), out = [];
  if (last.promoters > 75) out.push({ code: "ABOVE_75", text: "Promoters hold more than 75%. Check the minimum public shareholding rule." });
  if (last.pledged > 0) out.push({ code: "PLEDGED", text: `${last.pledged}% of promoter shares are pledged.` });
  for (const [key, name] of [["fpi", "Foreign investors"], ["dii", "Domestic institutions"], ["promoters", "Promoters"]]) {
    let run = 0;
    const way = Math.sign(last.changes[key] ?? 0);
    for (let i = rows.length - 1; i >= 0 && way && Math.sign(rows[i].changes[key] ?? 0) === way; i -= 1) run += 1;
    if (run >= 2) out.push({ code: way > 0 ? "RISING" : "FALLING", group: key, text: `${name} have ${way > 0 ? "increased" : "reduced"} their share for ${run} quarters in a row.` });
  }
  return out;
}

export function summarize(records) {
  const out = {};
  for (const instrument of [...new Set(records.map((r) => r.instrument))].sort()) {
    const rows = history(records, instrument);
    out[instrument] = { ...rows.at(-1), observations: observations(rows), quarters: rows.length };
  }
  return out;
}
