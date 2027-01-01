import { BloomError, defineRecord, f, istDate, istTime, isTradingDay, toUTC } from "../../shared/bloom-core.js";

export const EVENT_KINDS = ["Results", "Board meeting", "Dividend", "Bonus", "Split", "Rights", "Buyback", "AGM", "EGM", "Earnings call", "Merger", "Listing", "Other"];

/** `at` is when the notice was published. `eventAt` is when the event happens. With allDay, only its date in India counts. */
export const record = defineRecord({
  eventAt: f.time(),
  allDay: f.optional(f.boolean()),
  kind: f.oneOf(...EVENT_KINDS),
  title: f.text(300),
  detail: f.optional(f.text(3000)),
  status: f.optional(f.oneOf("scheduled", "tentative", "cancelled")),
  exDate: f.optional(f.date()),
  recordDate: f.optional(f.date()),
  perShare: f.optional(f.positive(1e7)),
}, {
  refine(r) {
    if (r.exDate && r.recordDate && r.exDate > r.recordDate) throw new BloomError("INVALID_INPUT", "The ex-date cannot be after the record date", { field: "exDate" });
  },
});
export const identity = (r) => [r.kind, r.title];

const order = (a, b) => Date.parse(a.eventAt) - Date.parse(b.eventAt) || (a.instrument + a.uid < b.instrument + b.uid ? -1 : 1);

/** Events by calendar day in India, earliest first. */
export function summarize(records) {
  const days = {};
  for (const r of [...records].sort(order)) (days[istDate(r.eventAt)] ??= []).push({ uid: r.uid, instrument: r.instrument, kind: r.kind, title: r.title, time: r.allDay ? null : istTime(r.eventAt), status: r.status ?? "scheduled" });
  const kinds = {};
  for (const r of records) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
  return { total: records.length, days, kinds };
}

/** An all-day event is over only when its day in India has ended. */
export function split(records, now) {
  const t = Date.parse(toUTC(now)), today = istDate(now);
  const over = (r) => (r.allDay ? istDate(r.eventAt) < today : Date.parse(r.eventAt) < t);
  const sorted = [...records].sort(order);
  return { upcoming: sorted.filter((r) => !over(r)), past: sorted.filter(over).reverse() };
}

/** Plain warnings about dates that look wrong. */
export function dateNotes(r) {
  const out = [];
  for (const [name, date] of [["ex-date", r.exDate], ["record date", r.recordDate]]) {
    if (!date) continue;
    try { if (!isTradingDay(date)) out.push(`The ${name} is not a trading day.`); } catch { /* Outside the published calendar. */ }
  }
  return out;
}

const escape = (text) => text.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/[,;]/g, (c) => `\\${c}`);
/** Calendar lines may hold 75 bytes. Long ones continue on the next line after a space. */
function fold(line) {
  const out = []; let now = "", size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) { out.push(now); now = ""; size = 0; }
    now += ch; size += n;
  }
  return [...out, now].join("\r\n ");
}
const compact = (t) => toUTC(t).replace(/[-:]|\.\d{3}/g, "");
const dayAfter = (date) => new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

/** An .ics file for a phone or computer calendar. Times carry over correctly in any timezone. */
export function toCalendar(records) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Bloom//Corporate events//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const r of [...records].sort(order)) {
    const symbol = r.instrument.slice(r.instrument.indexOf(":") + 1), day = istDate(r.eventAt);
    const notes = [r.quality === "sample" ? "Sample data, not a real event." : "", r.detail ?? "", r.perShare ? `Per share: ₹${r.perShare}` : "", r.exDate ? `Ex-date: ${r.exDate}` : "", r.recordDate ? `Record date: ${r.recordDate}` : "", `Source: ${r.source.name}`].filter(Boolean).join("\n");
    lines.push("BEGIN:VEVENT", `UID:${encodeURIComponent(r.instrument)}-${r.uid}@bloom`, `DTSTAMP:${compact(r.at)}`);
    if (r.allDay) lines.push(`DTSTART;VALUE=DATE:${day.replaceAll("-", "")}`, `DTEND;VALUE=DATE:${dayAfter(day).replaceAll("-", "")}`);
    else lines.push(`DTSTART:${compact(r.eventAt)}`, `DTEND:${compact(Date.parse(r.eventAt) + 3600000)}`);
    lines.push(`SUMMARY:${escape(`${symbol}: ${r.title}`)}`, `DESCRIPTION:${escape(notes)}`);
    if (r.source.url) lines.push(`URL:${r.source.url}`);
    lines.push(`STATUS:${{ tentative: "TENTATIVE", cancelled: "CANCELLED" }[r.status] ?? "CONFIRMED"}`, "END:VEVENT");
  }
  return `${[...lines, "END:VCALENDAR"].map(fold).join("\r\n")}\r\n`;
}
