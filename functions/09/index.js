import { BloomError, defineRecord, f, percentChange, round } from "../../shared/bloom-core.js";

/**
 * One published figure. `period` is the month measured. Quarterly figures use the quarter's last month with frequency "quarter".
 * `base` names the index base, such as "2024=100". Figures on different bases are never compared.
 */
export const record = defineRecord({
  indicator: f.text(80),
  unit: f.text(20),
  period: f.pattern(/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/, "use a month such as 2026-11"),
  value: f.number(-1e15, 1e15),
  frequency: f.optional(f.oneOf("month", "quarter", "decision")),
  base: f.optional(f.text(30)),
  status: f.optional(f.oneOf("provisional", "final")),
}, {
  subject: "country",
  refine(r) {
    if (r.frequency === "quarter" && !["03", "06", "09", "12"].includes(r.period.slice(5))) throw new BloomError("INVALID_INPUT", "A quarterly period is the last month of the quarter", { field: "period" });
  },
});
export const identity = (r) => [r.indicator, r.unit, r.base, r.period, r.at];

export const shiftMonth = (period, by) => {
  const n = +period.slice(0, 4) * 12 + +period.slice(5) - 1 + by;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
};
const isPercent = (unit) => unit === "%";

/** One list per country, indicator, unit, base and frequency. Points run oldest to newest and use the latest revision. */
export function series(records) {
  const groups = new Map();
  for (const r of records) {
    const frequency = r.frequency ?? "month";
    const key = JSON.stringify([r.country, r.indicator, r.unit, r.base ?? "", frequency]);
    if (!groups.has(key)) groups.set(key, { country: r.country, indicator: r.indicator, unit: r.unit, base: r.base ?? null, frequency, versions: new Map() });
    const { versions } = groups.get(key);
    if (versions.has(r.period)) versions.get(r.period).push(r); else versions.set(r.period, [r]);
  }
  return [...groups.values()].map(({ versions, ...head }) => {
    const points = [...versions].sort(([a], [b]) => (a < b ? -1 : 1)).map(([period, list]) => {
      const [now, before] = list.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.uid < b.uid ? 1 : -1));
      return { period, value: now.value, at: now.at, status: now.status ?? null, source: now.source, quality: now.quality,
        revisedFrom: before && before.value !== now.value ? before.value : null };
    });
    const value = new Map(points.map((p) => [p.period, p.value]));
    for (const p of points) {
      const old = head.frequency === "decision" ? undefined : value.get(shiftMonth(p.period, -12));
      // A rate changes by percentage points. An index or amount changes by percent.
      p.yearChange = old === undefined ? null : isPercent(head.unit) ? round(p.value - old, 4) : percentChange(p.value, old);
      p.yearChangeUnit = isPercent(head.unit) ? "pp" : "%";
    }
    return { ...head, points };
  }).sort((a, b) => a.country.localeCompare(b.country) || a.indicator.localeCompare(b.indicator) || a.unit.localeCompare(b.unit) || (a.base ?? "").localeCompare(b.base ?? ""));
}

export function summarize(records) {
  return series(records).map(({ points, ...head }) => {
    const last = points.at(-1), before = points.at(-2);
    return { ...head, ...last, previousPeriod: before?.period ?? null, previousValue: before?.value ?? null,
      change: before ? round(last.value - before.value, 4) : null, points: points.length };
  });
}
