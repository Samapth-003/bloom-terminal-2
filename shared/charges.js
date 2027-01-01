/* Taxes and fees on share and derivative trades, by date. Amounts are rupees.
   Sources, read 1 January 2027:
   STT, stamp duty and SEBI fee: NSE, https://www.nseindia.in/static/invest/first-time-investor-sebi-turnover-fees-stt-other-levies
   Exchange charge from 1 March 2026: NSE circular FA73061, https://nsearchives.nseindia.com/content/circulars/FA73061.pdf
   The exchange charge and STT are entered for the dates they were confirmed for. Earlier trades need the contract note. */
import { need, num, positive, inForce, rows } from "./lib.js";
const pc = 0.01;
export const RATES = [
  { from: "2026-03-01", until: "2026-03-31", stt: { deliveryBuy: 0.1, deliverySell: 0.1, intradaySell: 0.025, futuresSell: 0.02, optionsSell: 0.1, optionsExercise: 0.125 }, exchange: { delivery: 0.00307, intraday: 0.00307, futures: 0.00183, options: 0.03553 } },
  { from: "2026-04-01", stt: { deliveryBuy: 0.1, deliverySell: 0.1, intradaySell: 0.025, futuresSell: 0.05, optionsSell: 0.15, optionsExercise: 0.15 }, exchange: { delivery: 0.00307, intraday: 0.00307, futures: 0.00183, options: 0.03553 } },
];
export const STAMP_BUY = { delivery: 0.015, intraday: 0.003, futures: 0.002, options: 0.003 };
export const SEBI_FEE = 0.0001, GST = 18;
export const SEGMENTS = ["delivery", "intraday", "futures", "options"];
/* value: price × quantity, or premium × quantity for options. brokerage: rupees for this order.
   The contract note rounds STT and stamp duty to the rupee for the whole day; here they are exact. */
export function charges({ segment, side, value, date, brokerage = 0 }) {
  need(SEGMENTS.includes(segment), "Use delivery, intraday, futures or options"); need(side === "buy" || side === "sell", "Use buy or sell");
  positive(value, "Trade value"); num(brokerage, "Brokerage", 0);
  const r = inForce(RATES, date, "charge rates"), key = segment + (side === "buy" ? "Buy" : "Sell");
  const stt = value * (r.stt[key] ?? 0) * pc, exchange = value * r.exchange[segment] * pc, sebi = value * SEBI_FEE * pc, stamp = side === "buy" ? value * STAMP_BUY[segment] * pc : 0, gst = (brokerage + exchange + sebi) * GST * pc;
  return { stt, exchange, sebi, stamp, brokerage, gst, total: stt + exchange + sebi + stamp + brokerage + gst };
}
export const exerciseTax = (intrinsicValue, date) => num(intrinsicValue, "Intrinsic value", 0) * inForce(RATES, date, "charge rates").stt.optionsExercise * pc;
