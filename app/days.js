/** Which trading days still need a price file. */
import { CALENDAR_RANGE, isTradingDay, istDate, previousTradingDay } from "../shared/bloom-core.js";

/** The newest session whose file should be out. The exchanges publish it in the evening. */
export function newestExpected(now = Date.now()) {
  const today = istDate(now), hour = new Date(now + 19800000).getUTCHours();
  try { return isTradingDay(today) && hour >= 19 ? today : previousTradingDay(today); } catch { return null; }
}
/** { missing, next, have }: holes up to the newest file due, newest first, and the older days that would bring the total to `goal`. */
export function dayPlan(dates, goal, now = Date.now()) {
  const have = new Set(dates), oldest = [...have].sort()[0], missing = [], next = []; let d = newestExpected(now);
  while (d && d >= CALENDAR_RANGE.from) {
    if (!have.has(d)) { if (oldest && d > oldest) missing.push(d); else if (have.size + missing.length + next.length < goal) next.push(d); else break; }
    try { d = previousTradingDay(d); } catch { break; } // the calendar starts there
  }
  return { missing, next, have: have.size };
}
