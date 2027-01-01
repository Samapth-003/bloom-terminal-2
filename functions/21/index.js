// Bloom 21, automated alerts. Pure rules: no network, storage or clock.
import {
  BloomError,
  CALENDAR_RANGE,
  formatDate,
  formatINR,
  formatNumber,
  formatPercent,
  isDate,
  isTradingDay,
  istDate,
  istTime,
  marketStatus,
  parseTime,
  round,
} from "../../shared/bloom-core.js";

/** The exchange's index circuit-breaker table. nseindia.in, checked 1 January 2027. */
export function breakerHalt(level, minutes) {
  if (level >= 20) return { rest: true, halt: null };
  if (level >= 15) {
    if (minutes < 780) return { rest: false, halt: 105 };
    if (minutes < 840) return { rest: false, halt: 45 };
    return { rest: true, halt: null };
  }
  if (minutes < 780) return { rest: false, halt: 45 };
  if (minutes < 870) return { rest: false, halt: 15 };
  return { rest: false, halt: 0 };
}

const addDays = (date, n) =>
  new Date(Date.parse(date + "T00:00:00Z") + n * 86400000)
    .toISOString()
    .slice(0, 10);
/**
 * Trading days after `from`, up to and including `to`. A future date with no trading day
 * before it, such as a Saturday board meeting, counts as 1.
 */
export function tradingDaysUntil(from, to, trades = isTradingDay) {
  if (to < from) return -1;
  if (to === from) return 0;
  let count = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1))
    if (trades(d)) count++;
  return Math.max(1, count);
}
const MIN = 60000;

function need(ok, message) {
  if (!ok) throw new BloomError("INVALID_INPUT", message);
}
const isObject = (x) => x && typeof x === "object" && !Array.isArray(x);
function rows(value, label) {
  need(
    Array.isArray(value) && value.every(isObject),
    label + " must be a list of records",
  );
  return value;
}
function at(x, label = "Time") {
  try {
    return parseTime(x);
  } catch (error) {
    throw new BloomError("INVALID_INPUT", label + ": " + error.message);
  }
}
const number = (x) => typeof x === "number" && Number.isFinite(x);
const optional = (x) => (number(x) ? x : null);
const normal = (x) =>
  String(x ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const inr = (v) => formatINR(v);
const units = (v) => formatNumber(v);
const pct = (v) => formatPercent(v);

// Whole words and phrases, with a plain English plural. "ITC" does not match
// "switch", and "dividend" does match "dividends". End a term with * for a prefix.
function matcher(term) {
  let text = normal(term);
  const prefix = text.endsWith("*");
  if (prefix) text = text.slice(0, -1).trim();
  need(text, "A search word is empty");
  const body = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const edge = "[\\p{L}\\p{M}\\p{N}]";
  const end = prefix ? "" : "(?:s|es)?(?!" + edge + ")";
  const re = new RegExp("(?:^|[^\\p{L}\\p{M}\\p{N}])" + body + end, "u");
  return (haystack) => re.test(haystack);
}

// ---- Price conditions -------------------------------------------------------
// Each returns null when the feed lacks a field it needs, never a guess.
const band = (q, side) => {
  const given = optional(side > 0 ? q.upperCircuit : q.lowerCircuit);
  if (given !== null) return { limit: given, estimated: false };
  if (!number(q.bandPct) || q.bandPct <= 0 || !number(q.previousClose))
    return null;
  return {
    limit: q.previousClose * (1 + (side * q.bandPct) / 100),
    estimated: true,
  };
};
const nearBand = (side) => (q, v) => {
  const b = band(q, side);
  if (!b) return null;
  const gap = ((side * (b.limit - q.price)) / q.price) * 100;
  const name = (side > 0 ? "upper" : "lower") + " price band";
  return {
    hit: gap <= v,
    text:
      (gap <= 0 ? "at the " + name : gap.toFixed(2) + "% from the " + name) +
      " of " +
      (b.estimated ? "about " : "") +
      inr(b.limit),
  };
};
// Null when the feed has no previous close, as on a share's first day.
const move = (q) =>
  number(q.previousClose) ? 100 * (q.price / q.previousClose - 1) : null;
const moved = (hit) => ({
  needs: "previousClose",
  daily: true,
  unit: "%",
  test: (q, v) => {
    const m = move(q);
    return m === null
      ? null
      : { hit: hit(m, v), text: pct(m) + " from previous close" };
  },
});
// `daily` conditions start fresh each session. `value` says whether one is needed.
const CONDITIONS = {
  price_above: {
    label: "Price at or above",
    unit: "₹",
    test: (q, v) => ({ hit: q.price >= v, text: "at or above " + inr(v) }),
  },
  price_below: {
    label: "Price at or below",
    unit: "₹",
    test: (q, v) => ({ hit: q.price <= v, text: "at or below " + inr(v) }),
  },
  rise_pct: {
    label: "Up from previous close by",
    ...moved((m, v) => m >= v - 1e-9),
  },
  fall_pct: {
    label: "Down from previous close by",
    ...moved((m, v) => m <= -v + 1e-9),
  },
  move_pct: {
    label: "Moves either way by",
    ...moved((m, v) => Math.abs(m) >= v - 1e-9),
  },
  near_upper_band: {
    label: "Within this much of the upper price band",
    unit: "%",
    daily: true,
    zero: true,
    needs: "upperCircuit or bandPct",
    test: nearBand(1),
  },
  near_lower_band: {
    label: "Within this much of the lower price band",
    unit: "%",
    daily: true,
    zero: true,
    needs: "lowerCircuit or bandPct",
    test: nearBand(-1),
  },
  volume_above: {
    label: "Volume today at or above",
    unit: "shares",
    daily: true,
    test: (q, v) => ({
      hit: q.dayVolume >= v,
      text: units(q.dayVolume) + " shares traded today",
    }),
  },
  volume_times_average: {
    label: "Volume today, times the average day",
    unit: "×",
    daily: true,
    needs: "averageVolume",
    test: (q, v) =>
      number(q.averageVolume) && q.averageVolume > 0
        ? {
            hit: q.dayVolume >= v * q.averageVolume,
            text:
              (q.dayVolume / q.averageVolume).toFixed(1) +
              "× the average day's volume",
          }
        : null,
  },
  week52_high: {
    label: "At a 52-week high",
    unit: null,
    needs: "high52w",
    test: (q) =>
      number(q.high52w)
        ? { hit: q.price >= q.high52w, text: "at a 52-week high" }
        : null,
  },
  week52_low: {
    label: "At a 52-week low",
    unit: null,
    needs: "low52w",
    test: (q) =>
      number(q.low52w)
        ? { hit: q.price <= q.low52w, text: "at a 52-week low" }
        : null,
  },
};

// ---- Rules ------------------------------------------------------------------
function strings(value, label) {
  need(
    value === undefined ||
      (Array.isArray(value) && value.every((x) => typeof x === "string")),
    label + " must be a list of text",
  );
  return value || [];
}
export function checkRule(rule) {
  need(isObject(rule), "A rule must be an object");
  need(typeof rule.id === "string" && rule.id, "A rule needs an id");
  const name = rule.name || rule.id;
  const bad = (m) => 'Rule "' + name + '": ' + m;
  need(
    ["price", "text", "event", "breaker"].includes(rule.type),
    bad("type must be price, text, event or breaker"),
  );
  const clean = {
    id: rule.id,
    name,
    type: rule.type,
    enabled: rule.enabled !== false,
    urgent: rule.urgent === true || rule.type === "breaker",
    instruments: strings(rule.instruments, bad("instruments")),
  };
  if (rule.type === "price") {
    need(
      Array.isArray(rule.conditions) && rule.conditions.length,
      bad("add at least one condition"),
    );
    clean.conditions = rule.conditions.map((c) => {
      const kind =
        isObject(c) && Object.hasOwn(CONDITIONS, c.is) && CONDITIONS[c.is];
      need(kind, bad("unknown condition " + (c && c.is)));
      need(
        !kind.unit ||
          (number(c.value) && (kind.zero ? c.value >= 0 : c.value > 0)),
        bad(kind.label + " needs a number above zero"),
      );
      return { is: c.is, value: kind.unit ? c.value : null };
    });
    clean.match = rule.match ?? "all";
    need(["all", "any"].includes(clean.match), bad("match is all or any"));
    clean.repeat = rule.repeat ?? "daily";
    need(
      ["once", "daily", "always"].includes(clean.repeat),
      bad("repeat is once, daily or always"),
    );
    clean.cooldown = rule.cooldownMinutes ?? 30;
    need(
      number(clean.cooldown) && clean.cooldown >= 0,
      bad("cooldownMinutes cannot be negative"),
    );
  } else if (rule.type === "text") {
    clean.any = strings(rule.any, bad("any")).map(matcher);
    clean.all = strings(rule.all, bad("all")).map(matcher);
    clean.none = strings(rule.none, bad("none")).map(matcher);
    clean.feeds = rule.feeds ?? ["news", "events"];
    need(
      Array.isArray(clean.feeds) &&
        clean.feeds.length &&
        clean.feeds.every((f) => f === "news" || f === "events"),
      bad("feeds are news and events"),
    );
  } else if (rule.type === "event") {
    clean.kinds = strings(rule.kinds, bad("kinds")).map(normal);
    const days = rule.daysBefore ?? [1, 0];
    need(
      Array.isArray(days) &&
        days.length &&
        days.every((d) => Number.isInteger(d) && d >= 0 && d <= 60),
      bad("daysBefore are whole numbers from 0 to 60"),
    );
    clean.days = [...new Set(days)].sort((a, b) => a - b);
  } else {
    need(
      clean.instruments.length,
      bad("choose the index, for example NSE:NIFTY 50"),
    );
  }
  return clean;
}

function prepareQuotes(value) {
  const byInstrument = new Map();
  for (const r of rows(value, "quotes")) {
    need(r.instrument && r.uid, "A price record needs an instrument and a uid");
    need(
      number(r.price) && r.price > 0,
      "Price for " + r.instrument + " must be above zero",
    );
    need(
      r.previousClose == null ||
        (number(r.previousClose) && r.previousClose > 0),
      "Previous close for " + r.instrument + " must be above zero",
    );
    need(
      r.volume == null || (number(r.volume) && r.volume >= 0),
      "Volume for " + r.instrument + " cannot be negative",
    );
    const ms = at(r.at, "Price time");
    if (!byInstrument.has(r.instrument))
      byInstrument.set(r.instrument, new Map());
    byInstrument.get(r.instrument).set(r.uid, { ...r, ms });
  }
  const result = new Map();
  for (const [instrument, unique] of byInstrument) {
    const list = [...unique.values()].sort(
      (a, b) => a.ms - b.ms || (a.uid < b.uid ? -1 : 1),
    );
    let day = "",
      total = 0;
    for (const q of list) {
      const date = istDate(q.ms);
      const time = istTime(q.ms);
      if (date !== day) [day, total] = [date, 0];
      // A "day" record already holds the whole day. The rest add up.
      if (q.span !== "day") total += q.volume || 0;
      q.day = day;
      q.minutes = +time.slice(0, 2) * 60 + +time.slice(3);
      // Feeds send volume per observation. A provider's running total wins.
      q.dayVolume = number(q.dayVolume)
        ? q.dayVolume
        : q.span === "day"
          ? (q.volume ?? 0)
          : total;
    }
    result.set(instrument, list);
  }
  return result;
}

// The observations a rule has not judged yet. On first sight only the latest one,
// so loading a day of history does not set off a day of alerts.
function unread(list, memory) {
  if (!memory) return list.slice(-1);
  return list.filter(
    (q) =>
      q.ms > memory.ms || (q.ms === memory.ms && !memory.uids.includes(q.uid)),
  );
}

export function run(data) {
  need(isObject(data), "Expected an input object");
  const hasRules = data.rules !== undefined;
  // The first Bloom contract: news and events with one keyword and one company.
  if (!hasRules)
    need(data.news && data.events, "Provide news and events, or rules");
  const news = rows(data.news ?? [], "News");
  const events = rows(data.events ?? [], "Events");
  const names = new Map(
    rows(data.instruments ?? [], "Instruments").map((c) => [
      c.key,
      c.name || c.key,
    ]),
  );
  // Closures and special sessions announced after this calendar was published.
  const calendar = data.calendar ?? {};
  need(isObject(calendar), "calendar must be an object");
  for (const key of ["holidays", "openDays"])
    need(
      strings(calendar[key], "calendar " + key).every(isDate),
      "calendar dates look like 2027-01-26",
    );
  const trades = (date) =>
    (calendar.openDays ?? []).includes(date) ||
    (!(calendar.holidays ?? []).includes(date) && isTradingDay(date));
  need(
    Array.isArray(data.seen ?? []) &&
      (data.seen ?? []).every((x) => typeof x === "string"),
    "seen must be a list of alert IDs",
  );
  need(
    data.state == null || isObject(data.state),
    "state must be the object returned by the last run",
  );
  const keyword = String(data.keyword || "").trim();
  const rules = (
    hasRules
      ? rows(data.rules, "rules")
      : [
          {
            id: "default",
            name: keyword || "All publications",
            type: "text",
            all: keyword ? [keyword] : [],
            instruments: data.watch ? [data.watch] : [],
          },
        ]
  ).map(checkRule);
  need(
    new Set(rules.map((r) => r.id)).size === rules.length,
    "Two rules share an id",
  );
  const now = data.now == null ? null : at(data.now, "now");
  need(
    now !== null || !rules.some((r) => r.enabled && r.type === "event"),
    "Event reminders need now, the current time",
  );

  const quotes = prepareQuotes(data.quotes ?? []);
  const seen = new Set(data.seen);
  const state = {};
  const records = [];
  const unavailable = [];
  const label = (instrument) => names.get(instrument) ?? instrument ?? "Market";
  const wants = (rule, instrument) =>
    !rule.instruments.length || rule.instruments.includes(instrument);
  const push = (rule, record) => {
    if (seen.has(record.id)) return false;
    seen.add(record.id);
    records.push({
      ...record,
      rule: hasRules ? rule.id : null,
      ruleName: rule.name,
      urgent: rule.urgent,
    });
    return true;
  };

  // Publications are normalised once, however many rules read them.
  const publications = [];
  for (const [kind, feed, items] of [
    ["News", "news", news],
    ["Event", "events", events],
  ])
    for (const r of items) {
      need(
        r.uid && typeof r.title === "string",
        "A publication needs a stable ID and title",
      );
      at(r.at, "Publication time");
      if (r.eventAt != null) at(r.eventAt, "Event time");
      publications.push({
        kind,
        feed,
        r,
        text: normal(
          [r.title, r.body, r.summary, r.detail, r.category, r.kind]
            .filter(Boolean)
            .join(" \n "),
        ),
      });
    }

  const priceRule = (rule, instrument, list) => {
    const key = JSON.stringify([rule.id, instrument]);
    const kinds = rule.conditions.map((c) => CONDITIONS[c.is]);
    const daily = kinds.some((k) => k.daily);
    // Editing a rule's conditions starts it afresh.
    const shape = JSON.stringify([rule.conditions, rule.match]);
    const old = data.state?.[key];
    const memory =
      isObject(old) && old.shape === shape && Array.isArray(old.uids)
        ? old
        : null;
    let { active, fired } = memory || { active: false, fired: null };
    let day = memory?.day ?? null;
    const missing = new Set();
    for (const q of unread(list, memory)) {
      if (daily && q.day !== day) active = false;
      day = q.day;
      const results = rule.conditions.map((c, i) => {
        const result = kinds[i].test(q, c.value);
        if (!result) missing.add(kinds[i].needs);
        return result;
      });
      const hit =
        rule.match === "all"
          ? results.every((x) => x?.hit)
          : results.some((x) => x?.hit);
      if (hit && !active) {
        const allowed =
          fired === null ||
          (rule.repeat === "daily" && istDate(fired) !== q.day) ||
          (rule.repeat === "always" && q.ms - fired >= rule.cooldown * MIN);
        if (allowed) {
          fired = q.ms;
          push(rule, {
            id: JSON.stringify(["Price", rule.id, instrument, q.uid, q.at]),
            uid: q.uid,
            kind: "Price",
            instrument,
            title: label(instrument) + " " + inr(q.price),
            message: results
              .filter((x) => x?.hit)
              .map((x) => x.text)
              .join(", "),
            at: q.at,
            source: q.source?.name ?? null,
            url: q.source?.url ?? null,
            eventAt: null,
            price: q.price,
            changePct: round(move(q)),
          });
        }
      }
      active = hit;
    }
    const last = list.at(-1);
    // An out-of-date page must not move the clock backwards.
    state[key] =
      memory && memory.ms > last.ms
        ? memory
        : {
            shape,
            active,
            fired,
            day,
            ms: last.ms,
            uids: list.filter((q) => q.ms === last.ms).map((q) => q.uid),
          };
    if (missing.size)
      unavailable.push({
        rule: rule.id,
        instrument,
        reason: "The price feed has no " + [...missing].join(" or "),
      });
  };

  const breakerRule = (rule, instrument, list) => {
    const last = list.at(-1);
    // Yesterday's fall is history, not a warning.
    if (now !== null && last.day !== istDate(now)) return;
    const reached = new Map();
    for (const q of list) {
      if (q.day !== last.day) continue;
      for (const level of [10, 15, 20])
        if (Math.abs(move(q)) >= level - 1e-9 && !reached.has(level))
          reached.set(level, q);
    }
    for (const [level, q] of reached) {
      const halt = breakerHalt(level, q.minutes);
      push(rule, {
        id: JSON.stringify(["Breaker", rule.id, instrument, q.day, level]),
        uid: q.uid,
        kind: "Breaker",
        instrument,
        title: label(instrument) + " has moved " + pct(move(q)),
        message:
          "The " +
          level +
          "% index circuit-breaker level. " +
          (halt.rest
            ? "Exchange rules stop trading for the rest of the day."
            : halt.halt
              ? "Exchange rules call for a " +
                halt.halt +
                "-minute halt, then a 15-minute pre-open session."
              : "At this hour exchange rules call for no halt."),
        at: q.at,
        source: q.source?.name ?? null,
        url: q.source?.url ?? null,
        eventAt: null,
        changePct: round(move(q)),
      });
    }
  };

  for (const rule of rules) {
    if (!rule.enabled) {
      // A paused rule keeps its memory, so resuming it does not repeat alerts.
      for (const key of Object.keys(data.state ?? {}))
        if (key.startsWith(JSON.stringify([rule.id]).slice(0, -1) + ","))
          state[key] = data.state[key];
      continue;
    }
    if (rule.type === "price" || rule.type === "breaker") {
      const targets = rule.instruments.length
        ? [...new Set(rule.instruments)]
        : [...quotes.keys()];
      const before = unavailable.length;
      for (const instrument of targets) {
        const list = quotes.get(instrument);
        if (!list) {
          const key = JSON.stringify([rule.id, instrument]);
          if (data.state?.[key]) state[key] = data.state[key];
          unavailable.push({
            rule: rule.id,
            instrument,
            reason: "No price has arrived",
          });
        } else if (rule.type === "price") priceRule(rule, instrument, list);
        else breakerRule(rule, instrument, list);
      }
      // A rule for every company reports a gap once, and only if none could be checked.
      if (!rule.instruments.length) {
        const gaps = unavailable.splice(before);
        if (gaps.length === targets.length)
          unavailable.push({
            rule: rule.id,
            instrument: null,
            reason: gaps[0]?.reason ?? "No price has arrived",
          });
      }
    } else if (rule.type === "text") {
      for (const { kind, feed, r, text } of publications) {
        if (!rule.feeds.includes(feed) || !wants(rule, r.instrument)) continue;
        if (rule.any.length && !rule.any.some((m) => m(text))) continue;
        if (!rule.all.every((m) => m(text))) continue;
        if (rule.none.some((m) => m(text))) continue;
        // One story alerts once, even when several rules match it.
        push(rule, {
          id: JSON.stringify([kind, r.instrument ?? null, r.uid]),
          uid: r.uid,
          kind,
          instrument: r.instrument ?? null,
          title: r.title,
          message: r.body || r.summary || r.detail || "",
          at: r.at,
          source: r.source?.name ?? null,
          url: r.source?.url ?? null,
          eventAt: r.eventAt ?? null,
        });
      }
    } else {
      const today = istDate(now);
      let beyond = false;
      for (const { kind, r } of publications) {
        if (kind !== "Event" || r.eventAt == null) continue;
        if (/^cancel/i.test(r.status ?? "")) continue;
        if (!wants(rule, r.instrument)) continue;
        if (rule.kinds.length && !rule.kinds.includes(normal(r.kind))) continue;
        const when = at(r.eventAt);
        const date = istDate(when);
        // More than 120 days out is beyond the longest reminder.
        if (date < today || when - now > 120 * 86400000) continue;
        // Trading days cannot be counted past the published calendar.
        if (date > CALENDAR_RANGE.to) {
          beyond = true;
          continue;
        }
        const left = tradingDaysUntil(today, date, trades);
        const step = rule.days.find((d) => d >= left);
        if (step === undefined) continue;
        const closed = !trades(date);
        push(rule, {
          id: JSON.stringify([
            "Reminder",
            rule.id,
            r.instrument ?? null,
            r.uid,
            date,
            step,
          ]),
          uid: r.uid,
          kind: "Reminder",
          instrument: r.instrument ?? null,
          title: r.title,
          message:
            (left === 0
              ? "Today"
              : date === addDays(today, 1)
                ? "Tomorrow"
                : left === 1
                  ? closed
                    ? "Before the next trading day"
                    : "On the next trading day"
                  : "In " + left + " trading days") +
            ", " +
            formatDate(date) +
            (closed ? ". The market is closed that day." : "."),
          at: data.now,
          source: r.source?.name ?? null,
          url: r.source?.url ?? null,
          eventAt: r.eventAt,
        });
      }
      if (beyond)
        unavailable.push({
          rule: rule.id,
          instrument: null,
          reason:
            "The exchange calendar ends on " + formatDate(CALENDAR_RANGE.to),
        });
    }
  }

  records.sort(
    (a, b) => at(b.at) - at(a.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  let clock = now === null ? null : marketStatus(now);
  if (clock?.phase !== "unknown" && clock?.open && !trades(istDate(now)))
    clock = {
      ...clock,
      phase: "closed",
      open: false,
      reason: "Holiday you added",
    };
  const stale = [];
  if (clock?.open) {
    const limit = data.staleMinutes ?? 15;
    need(number(limit) && limit > 0, "staleMinutes must be above zero");
    for (const [instrument, list] of quotes) {
      const minutes = Math.floor((now - list.at(-1).ms) / MIN);
      if (minutes > limit) stale.push({ instrument, minutes });
    }
  }
  const count = (kind) => records.filter((x) => x.kind === kind).length;
  return {
    summary: {
      unread: records.length,
      news: count("News"),
      events: count("Event"),
      prices: count("Price"),
      reminders: count("Reminder"),
      breakers: count("Breaker"),
      stale: stale.length,
      unavailable: unavailable.length,
    },
    records,
    seen: [...seen],
    state,
    stale,
    unavailable,
    market: clock,
  };
}

// True inside a daily window such as 22:00 to 07:00, India time.
export function inQuietHours(ms, quiet) {
  if (!quiet) return false;
  const minutes = (x) => {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(x);
    need(m, "Quiet hours look like 22:00");
    return m[1] * 60 + +m[2];
  };
  const from = minutes(quiet.from),
    to = minutes(quiet.to),
    time = istTime(ms),
    now = +time.slice(0, 2) * 60 + +time.slice(3);
  return from <= to ? now >= from && now < to : now >= from || now < to;
}

/** For building a rule form: { id: { label, unit, needs } }. */
export const conditions = Object.fromEntries(
  Object.entries(CONDITIONS).map(([k, v]) => [
    k,
    { label: v.label, unit: v.unit, needs: v.needs ?? null },
  ]),
);
