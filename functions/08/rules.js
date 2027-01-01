/* Past falls of the Indian market, used as stress tests. Closing levels.
   One-day falls: https://stableinvestor.com/2021/03/biggest-nifty-1-day-falls.html and
   https://www.theweek.in/wire-updates/business/2024/06/04/del20-biz-stocks-close.html
   2026: https://www.marketcalls.in/analysis/india-2026-market-year-in-review-quant-study.html
   2008 and January to March 2020 come from Nifty 50 closing levels: 6,287.85 to 2,524.20 and 12,362.30 to 7,610.25. */
export const FALLS = [
  { name: "2008 financial crisis", when: "8 Jan to 27 Oct 2008", fallPct: -59.9 },
  { name: "Covid fall", when: "14 Jan to 23 Mar 2020", fallPct: -38.4 },
  { name: "Worst single day", when: "23 Mar 2020", fallPct: -12.98 },
  { name: "Election result day", when: "4 Jun 2024", fallPct: -5.93 },
  { name: "2026 fall", when: "Jan to 8 Oct 2026", fallPct: -15.56 },
];
export const SESSIONS = 252;
