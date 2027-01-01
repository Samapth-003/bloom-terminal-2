import { HOLIDAYS, formatDate, formatINR, formatIST, istDate, istTime } from "../../shared/bloom-core.js";
import { clear, download, h } from "./ui.js";
import { choose, instrumentsOf, panel, sourceLink, startPage, symbol } from "./kit.js";
import * as rules from "./index.js";

const pick = { instrument: "", kind: "", day: null, month: null };
const weekday = (d) => ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(`${d}T00:00:00Z`).getUTCDay()];
const shift = (m, by) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7); };

const event = (r) => h("article", { class: `event stack ${r.status ?? ""}` }, h("p", { class: "small muted" }, `${weekday(istDate(r.eventAt))}, ${formatDate(istDate(r.eventAt))}${r.allDay ? "" : `, ${istTime(r.eventAt)} IST`}`),
  h("h3", { translate: "no" }, `${symbol(r.instrument)}: ${r.title}`), r.status === "cancelled" ? h("p", {}, h("b", {}, "Cancelled")) : r.status === "tentative" ? h("p", {}, "Date not confirmed") : null, r.detail ? h("p", { translate: "no" }, r.detail) : null,
  r.exDate || r.recordDate || r.perShare ? h("p", {}, [r.perShare && `${formatINR(r.perShare)} per share`, r.exDate && `ex-date ${formatDate(r.exDate)}`, r.recordDate && `record date ${formatDate(r.recordDate)}`].filter(Boolean).join(", ")) : null,
  rules.dateNotes(r).map((t) => h("p", { class: "small" }, t)),
  h("p", { class: "small muted" }, `${r.kind}. Announced ${formatIST(r.at, "date")} by `, sourceLink(r.source)),
  r.status === "cancelled" ? null : h("div", {}, h("button", { type: "button", onclick: () => download(`${symbol(r.instrument)}-${r.uid}.ics`, rules.toCalendar([r]), "text/calendar") }, "Add to my calendar")));

startPage({
  rules,
  draw(ws, context) {
    const { records } = ws, now = Date.now(), today = istDate(now);
    if (context.instrument) pick.instrument = records.some((r) => r.instrument === context.instrument) ? context.instrument : "";
    const body = h("div", { class: "stack", style: { gap: "20px" } });
    const draw = (focus) => {
      const mine = records.filter((r) => (!pick.instrument || r.instrument === pick.instrument) && (!pick.kind || r.kind === pick.kind));
      const { upcoming, past } = rules.split(mine, now), { days } = rules.summarize(mine);
      pick.month ??= (upcoming[0] ? istDate(upcoming[0].eventAt) : today).slice(0, 7);
      const first = new Date(`${pick.month}-01T00:00:00Z`).getUTCDay(), length = new Date(Date.UTC(+pick.month.slice(0, 4), +pick.month.slice(5), 0)).getUTCDate();
      const cells = Array.from({ length }, (_, i) => { const d = `${pick.month}-${String(i + 1).padStart(2, "0")}`, list = days[d] ?? [], holiday = HOLIDAYS[d];
        return h("button", { type: "button", "data-day": d, class: `day ${list.length ? "busy" : ""} ${d === today ? "today" : ""}`, style: i ? null : { "grid-column-start": String(((first + 6) % 7) + 1) }, disabled: !list.length, "aria-pressed": String(pick.day === d), "aria-current": d === today ? "date" : null,
          "aria-label": `${formatDate(d)}, ${list.length ? `${list.length} ${list.length === 1 ? "event" : "events"}` : "no events"}${holiday ? `, market holiday: ${holiday}` : ""}`, onclick: () => { pick.day = pick.day === d ? null : d; draw(d); } },
        h("span", {}, i + 1), list.length ? h("span", { class: "count" }, list.length) : holiday ? h("span", { class: "holiday" }, "Closed") : null); });
      const chosen = pick.day ? mine.filter((r) => istDate(r.eventAt) === pick.day) : null;
      const move = (by) => () => { pick.month = shift(pick.month, by); pick.day = null; draw(); };
      clear(body, h("div", { class: "form-grid" }, choose("Company", [["", "All companies"], ...instrumentsOf(records).map((k) => [k, symbol(k)])], pick.instrument, (v) => { pick.instrument = v; pick.day = pick.month = null; draw(); }), choose("Kind of event", [["", "All kinds"], ...new Set(records.map((r) => r.kind))], pick.kind, (v) => { pick.kind = v; pick.day = pick.month = null; draw(); })),
        h("div", { class: "cols two" }, panel(formatDate(`${pick.month}-01`).slice(2), h("div", { class: "month" }, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((x) => h("span", { class: "small muted head", "aria-hidden": "true" }, x)), cells), { side: h("div", { class: "row", style: { gap: "4px" } }, h("button", { type: "button", class: "icon", "aria-label": "Month before", onclick: move(-1) }, "←"), h("button", { type: "button", class: "icon", "aria-label": "Month after", onclick: move(1) }, "→")) }),
          panel(chosen ? formatDate(pick.day) : "Coming up", chosen ? chosen.map(event) : upcoming.length ? upcoming.slice(0, 50).map(event) : h("p", { class: "empty" }, "Nothing is scheduled."), { flush: true, side: !chosen && upcoming.some((r) => r.status !== "cancelled") ? h("button", { type: "button", onclick: () => download("corporate-events.ics", rules.toCalendar(upcoming), "text/calendar") }, "Add all to my calendar") : null })),
        past.length ? panel("Past events", past.slice(0, 50).map(event), { flush: true }) : null);
      if (focus) body.querySelector(`[data-day="${focus}"]`)?.focus();
    };
    draw();
    return body;
  },
  form: { title: "Add an event by hand", fields: { instrument: { label: "Company", example: "RELIANCE" }, kind: "Kind of event", title: "Title", eventAt: { label: "Date and time in India" }, allDay: { label: "All day" }, status: { label: "Status", names: { scheduled: "Confirmed", tentative: "Not confirmed", cancelled: "Cancelled" } }, perShare: "Amount per share (₹)", exDate: "Ex-date", recordDate: "Record date", sourceName: { label: "Who announced it", required: true }, sourceUrl: { label: "Link", required: false }, detail: { label: "Details", long: true } } },
  about: h("p", {}, "Companies announce meetings, results dates and dividends through NSE and BSE, and on their own websites. Copy the ones you follow, or import a CSV. Exchange websites do not allow automated copying."),
});
