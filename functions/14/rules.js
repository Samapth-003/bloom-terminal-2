/* Read 1 January 2027.
   NSE rupee pairs: lot sizes, 0.0025 tick, 9 am to 5 pm, settled at the RBI/FBIL reference rate. JPY is quoted per 100 yen. */
export const PAIRS = {
  USDINR: { name: "US dollar", per: 1, lot: 1000 }, EURINR: { name: "Euro", per: 1, lot: 1000 }, GBPINR: { name: "British pound", per: 1, lot: 1000 }, JPYINR: { name: "Japanese yen", per: 100, lot: 100000 },
};
export const TICK = 0.0025;
/* GST on money changing, rule 32(2)(b): the taxed value depends on the rupee amount, and GST is 18% of it. */
export const GST_VALUE = [{ upTo: 1e5, base: 0, pct: 1, over: 0, min: 250 }, { upTo: 1e6, base: 1000, pct: 0.5, over: 1e5 }, { upTo: Infinity, base: 5500, pct: 0.1, over: 1e6, max: 60000 }];
export const GST_PCT = 18;
/* Tax collected at source on money sent abroad under the Liberalised Remittance Scheme, from 1 April 2026. The limit is for a whole financial year. */
export const TCS = [{ from: "2026-04-01", limit: 1e6, purposes: {
  loan: { label: "Education paid by a loan", pct: 0, free: true }, education: { label: "Education", pct: 2, free: true }, medical: { label: "Medical treatment", pct: 2, free: true }, tour: { label: "Overseas tour package", pct: 2, free: false }, other: { label: "Investment, gift, family or other", pct: 20, free: true } } }];
export const LRS_LIMIT_USD = 250000;
/* Policy rates used as starting values: RBI repo rate of 4 December 2026 and the middle of the US Federal Reserve range of 9 December 2026
   (https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm). Both can be changed on the page. */
export const RATES = { inr: 6, usd: 4.125 };
