/* Capital gains tax on listed shares and equity funds held by resident individuals, by sale date.
   Income-tax Act 2025, section 196 (short-term, 20%): https://www.incometaxindia.gov.in/w/section-196-78
   Long-term rate, exemption, grandfathering and set-off for 2026-27: https://www.aaptaxlaw.com/income-tax-guides/tax-on-sale-of-listed-shares-stcg-ltcg-2026-27.html
   Budget 2026 left both rates unchanged: https://www.business-standard.com/budget/news/budget-2026-ltcg-tax-rates-unchanged-for-fy27-fm-sitharaman-126020100424_1.html */
export const TAX = [
  { from: "2018-04-01", shortPct: 15, longPct: 10 },
  { from: "2024-07-23", shortPct: 20, longPct: 12.5 },
];
/* Yearly exemption on long-term gains, by financial year start */
export const EXEMPTION = [{ from: "2018-04-01", amount: 100000 }, { from: "2024-04-01", amount: 125000 }];
export const CESS_PCT = 4;
export const SURCHARGE_CAP_PCT = 15;
/* Shares bought before 1 February 2018 use the higher of cost and the 31 January 2018 price, capped at the sale price. */
export const GRANDFATHER_BEFORE = "2018-02-01";
