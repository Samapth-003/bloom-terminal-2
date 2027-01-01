/** Every function in the terminal: its short code, what it is called, where it sits and which lists it reads. */
export const GROUPS = [["markets", "Markets"], ["company", "Company research"], ["setup", "Trading set-up"], ["money", "My money"], ["news", "News and research"], ["share", "Team and export"]];
const item = (id, code, title, group, words, more = {}) => ({ id, code, title, group, words, kind: "analysis", inputs: [], ...more });
const data = (id, code, title, group, words, more = {}) => item(id, code, title, group, words, { kind: "data", ...more });
export const FUNCTIONS = [
  data("01", "PX", "Market data", "markets", "price quote bhavcopy भाव कीमत"),
  data("09", "ECO", "Economy", "markets", "inflation cpi wpi gdp iip repo rbi महंगाई अर्थव्यवस्था", { subject: "country" }),
  item("14", "FX", "Currencies", "markets", "rupee dollar usd forex रुपया डॉलर मुद्रा", { inputs: [["quotes", "01"]], ownSample: true }),
  item("15", "CMD", "Commodities", "markets", "gold silver crude oil mcx सोना चांदी कच्चा तेल", { inputs: [["quotes", "01"]], ownSample: true }),
  item("24", "OIL", "War and crude oil", "markets", "brent iran houthi hormuz red sea war geopolitics युद्ध तेल ईरान", { inputs: [["quotes", "01"], ["news", "02"]],
    scope: { "01": async () => (await import("../functions/24/rules.js")).EXPOSURES.flatMap((g) => g.companies.map((c) => c.id)) } }),
  item("12", "BOND", "Bonds", "markets", "yield gsec fixed income बॉन्ड", { inputs: [["economics", "09"], ["bonds", "auto"]] }),
  data("03", "FA", "Company results", "company", "quarter revenue profit fundamentals नतीजे लाभ"),
  item("06", "VAL", "Company valuation", "company", "pe pb dcf fair value मूल्यांकन", { inputs: [["quotes", "01"], ["statements", "03"]], scope: { "01": "company" } }),
  data("10", "OWN", "Ownership", "company", "promoter fpi fii dii shareholding प्रमोटर हिस्सेदारी"),
  data("17", "EVT", "Corporate events", "company", "dividend bonus split agm results date calendar लाभांश कार्यक्रम"),
  data("16", "SUP", "Supply chain", "company", "supplier customer आपूर्ति"),
  item("04", "TA", "Technical analysis", "setup", "chart rsi macd candles support resistance चार्ट तकनीकी", { inputs: [["quotes", "01"]], scope: { "01": "company" } }),
  item("20", "PLAN", "Entry and exit prices", "setup", "predict forecast entry exit stop target price plan signal अनुमान प्रवेश निकास", { inputs: [["quotes", "01"], ["events", "17"]], ownSample: true, scope: { "01": "watched", narrow: true } }),
  item("05", "SCR", "Stock screener", "setup", "filter find stocks स्क्रीनर छांटें", { inputs: [["quotes", "01"], ["statements", "03"], ["ownership", "10"]] }),
  item("13", "FNO", "Derivatives", "setup", "futures options open interest greeks वायदा विकल्प", { inputs: [["quotes", "01"]], ownSample: true }),
  item("21", "ALRT", "Alerts", "setup", "notify rule watch अलर्ट सूचना", { inputs: [["quotes", "01"], ["news", "02"], ["events", "17"], ["instruments", "00"]], scope: { "01": "recent" } }),
  item("07", "PF", "Portfolio", "money", "holdings tax capital gains पोर्टफोलियो होल्डिंग टैक्स", { inputs: [["quotes", "01"]], scope: { "01": "holdings" } }),
  item("08", "RISK", "Risk", "money", "drawdown var volatility stress जोखिम", { inputs: [["quotes", "01"], ["positions", "07"]], scope: { "01": "holdings" } }),
  data("02", "NEWS", "News", "news", "headline समाचार खबर"),
  item("18", "TONE", "News analytics", "news", "sentiment topics tone रुझान", { inputs: [["news", "02"], ["companies", "00"]] }),
  data("11", "LIB", "Research library", "news", "analyst report शोध"),
  item("23", "ASK", "Research search", "news", "question answer evidence पूछें खोज", { inputs: [["news", "02"], ["statements", "03"], ["research", "11"], ["events", "17"], ["instruments", "00"]] }),
  data("19", "CHAT", "Team messages", "share", "room discuss चर्चा संदेश", { immutable: true }),
  item("22", "XLS", "Excel and API", "share", "export csv spreadsheet download एक्सेल", { inputs: [["quotes", "01"], ["news", "02"], ["statements", "03"], ["economy", "09"], ["ownership", "10"], ["research", "11"], ["supplyChain", "16"], ["events", "17"]], scope: { most: 100000 } }),
];
/** Screens that belong to the terminal itself rather than to one function. */
export const SCREENS = [
  { code: "BANK", href: "#/banks", title: "Bank Nifty", group: "markets", words: "bank nifty banknifty बैंक", about: "Every bank's day, its year's range, and what foreign funds did." },
  { code: "YEAR", href: "#/years", title: "Year by year", group: "markets", words: "year by year yearly annual history analysis साल दर साल वार्षिक इतिहास", about: "Inflation, yields, the rupee, gold and oil for every year, with what stands out." },
  { code: "SHOCK", href: "#/shock", title: "Crude oil shock test", group: "markets", words: "crude oil shock brent jump कच्चा तेल झटका", about: "What each share did when crude jumped or fell." },
  { code: "OI", href: "#/options", title: "Options activity", group: "setup", words: "open interest put call ratio max pain bank nifty options ओपन इंटरेस्ट विकल्प", about: "Where Bank Nifty and Nifty contracts are open, and what changed." },
  { code: "TEST", href: "#/tester", title: "Strategy tester", group: "setup", words: "backtest rule strategy test रणनीति परीक्षण", about: "How a buy and sell rule would have done on past prices." },
];
export const byId = (id) => FUNCTIONS.find((f) => f.id === id);
/** Input names the analysis tools use for lists that live in a data function. */
export const sourceOf = (id, input) => byId(id)?.inputs.find(([name]) => name === input)?.[1] ?? null;
