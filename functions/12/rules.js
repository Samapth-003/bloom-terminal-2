/* Market conventions. RBI, Government Securities Market in India, a primer: https://www.rbi.org.in/commonman/English/scripts/FAQs.aspx?Id=79
   Central and state government bonds: half-yearly interest, 30/360 days, settled the next working day.
   Treasury bills: no interest, simple yield on actual days over 365. Corporate bonds: actual/actual days, usually yearly interest. */
export const TYPES = {
  gsec: { label: "Government bond", frequency: 2, basis: "30/360" },
  sdl: { label: "State government bond", frequency: 2, basis: "30/360" },
  tbill: { label: "Treasury bill", frequency: 0, basis: "ACT/365" },
  corporate: { label: "Corporate bond", frequency: 1, basis: "ACT/ACT" },
  taxfree: { label: "Tax-free bond", frequency: 1, basis: "ACT/ACT" },
};
/* RBI policy rates. RBI/2026-27/322 of 4 December 2026. Used until function 09 supplies a newer one. */
export const POLICY = [{ from: "2026-12-04", repo: 6, floor: 5.75, ceiling: 6.25 }];
/* 10-year government bond (6.94% 2036) at the close on 31 December 2026: https://www.piqmarkets.com */
export const TEN_YEAR = { date: "2026-12-31", yieldPct: 7.304 };
/* Listed bonds held for more than 12 months: 12.5% on the gain, with no yearly exemption. Interest, and gains within 12 months, at the slab rate. */
export const LONG_GAIN_PCT = 12.5, CESS_PCT = 4;
