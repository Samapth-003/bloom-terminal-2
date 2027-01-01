# Bloom Terminal 2.0

A free terminal for Indian markets, in English and Hindi, for phones, tablets and computers. Every Bloom function works inside one app. It never places orders. It is an independent project, not connected to any exchange, broker or data company.

## Open it

- On Windows: install [Node.js](https://nodejs.org) 22 or newer, extract the downloaded .zip, then double-click `Start Bloom Terminal.bat`. The browser opens by itself. Windows may ask once whether to run it: choose "More info", then "Run anyway".
- On any computer: run `npm start` and open http://localhost:8320.
- Always use the `localhost` address on the computer itself. What you add is stored per address. The network address is only for other devices, and browsers mark it "Not secure" because it has no certificate. It stays inside your Wi-Fi.
- On phones and tablets at home: run `npm run home` and open the address it prints on any device on the same Wi-Fi.
- On every device, anywhere: make this repository public, then choose Settings > Pages > Deploy from a branch > `main` / root. On a phone, open the page and choose "Add to Home Screen". After the first visit it also works without a connection.

## Use it

- Type a company and a code in the search bar. `SBIN TA` opens technical analysis of State Bank of India. Press `/` to jump to the search bar.
- Every NSE company is listed once, in groups for Bank Nifty, all banks, Nifty 50 and Sensex.
- Share prices come from the free end-of-day file (bhavcopy) that NSE and BSE publish. Download it and open it on the home screen. Exchange rules do not let this project copy it for you. Add several days for charts. The home screen lists the trading days still missing.
- Bank Nifty (`BANK`) shows the day's moves, 52-week highs and lows, and whether banks fell on days foreign funds sold.
- A price that jumps like a split or bonus is pointed out. Say what happened on the company's page, and older prices are corrected in the charts, screener, risk, alerts and predictions.
- Crude oil, the dollar rate and war news are real, with their dates. Newer ones arrive every hour once the `bloom-world-events` repository is public with Pages on.
- Entry and exit prices (`PLAN`) gives a price to buy at, a price to exit at and a stop, with how well such plans did in testing. It needs at least 30 days of price files, and 251 for a score. SEBI's research analyst rules cover giving such prices for real shares to the public, so a public website hides them. They show when you run the terminal yourself. They are worked examples, not reliable forecasts.
- Company results, shareholding and events are added from files or forms. Nothing is invented for a real company.
- Settings holds the language, colours, backup, and a practice mode with made-up companies.
- What you add stays in your browser on that device. Save a backup before you clear it.

For study and record keeping. This is not investment or tax advice.

## Advanced screens

- **Options activity** (`OI`): where Bank Nifty and Nifty contracts are open and what changed. Open NSE's daily F&O file on it, one day at a time or many at once.
- **Crude oil shock test** (`SHOCK`): what each share did in past weeks when Brent jumped or fell.
- **Strategy tester** (`TEST`): a buy and sell rule on past prices, after costs, compared with buying on any day. No trades and no play money.
- **Live prices and price history**, **Telegram alerts** and **Backup and move** are in Settings.

Broker prices and Telegram need the terminal running on your own computer, opened at `http://localhost:8320`. They do not work on the public page or on a phone. Your keys are kept in the folder `.bloom-terminal` in your home folder. They are not in this project, in backups or in the browser. Telegram alerts arrive only while the computer is on and the black window is open. Broker prices are for your own use: do not show them to others.

## For developers

No build step and no packages to install.

| Command | What it does |
| --- | --- |
| `npm test` | All tests |
| `node tools/sync.mjs <folder>` | Brings in the newest code of the function repositories. Change a function in its own repository, not here |
| `node tools/words.mjs` | Lists text that has no Hindi yet. Needs the `typescript` package |
| `node tools/files.mjs` | Writes the list of files kept for offline use. Run it before every release |

`app/` is the terminal, `functions/` the functions, `shared/` the code they share. The name is set in `app/brand.js`, the list of functions in `app/catalog.js`, Hindi in `app/words/`.

## Figures that collect themselves

`.github/workflows/collect.yml` runs `tools/collect/run.mjs` six times a day and saves what changed in `data/auto`. The terminal reads the newest copy from this repository, so a page does not need to be published again.

| Figures | Source | Terms |
| --- | --- | --- |
| Government, state and treasury bill auctions, dollar reserves, bank lending, meeting dates | Reserve Bank of India press releases | Accurate reproduction with the source named; links go to the front page only |
| Inflation, output, growth | Ministry of Statistics (MoSPI) API | Free |
| Rupee rates | European Central Bank reference rates, crossed through the euro | Free with the source named |
| Gold, silver, oil and gas | World Bank and US EIA, through github.com/datasets | PDDL and CC BY 4.0 |
| News | RBI, SEBI and PIB | Headlines and links |

Older Reserve Bank releases are read a few at a time until 2018 is reached. To read more at once, run the job by hand with a larger number of pages. A source that fails keeps its last good figures and is tried again on the next run.

Share prices, company results, shareholding and option chains are not collected: the exchanges do not allow it. They come from your own broker or from files.

`app/auto-math.js` turns the figures into lists for the functions and studies each calendar year (`#/years`). When the import duty on gold changes, add a line to `functions/15/rules.js` in its own repository.
