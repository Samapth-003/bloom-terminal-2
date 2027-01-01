# Bloom Terminal 2.0

A free terminal for Indian markets, in English and Hindi, for phones, tablets and computers. Every Bloom function works inside one app. It places no orders and is not connected to any broker. It is an independent project, not connected to any exchange or data company.

## Open it

- On this computer: install [Node.js](https://nodejs.org) 22 or newer, then run `npm start` and open http://localhost:8320.
- On phones and tablets at home: run `npm run home` and open the address it prints on any device on the same Wi-Fi.
- On every device, anywhere: make this repository public, then choose Settings > Pages > Deploy from a branch > `main` / root. On a phone, open the page and choose "Add to Home Screen". After the first visit it also works without a connection.

## Use it

- Type a company and a code in the search bar. `SBIN TA` opens technical analysis of State Bank of India. Press `/` to jump to the search bar.
- Every NSE company is listed once, in groups for Bank Nifty, all banks, Nifty 50 and Sensex.
- Share prices come from the free end-of-day file (bhavcopy) that NSE and BSE publish. Download it and open it on the home screen. Exchange rules do not let this project copy it for you. Add several days for charts. Prices are not adjusted for splits and bonuses.
- Crude oil, the dollar rate and war news are real, with their dates. Newer ones arrive every hour once the `bloom-world-events` repository is public with Pages on.
- Entry and exit prices (`PLAN`) gives a price to buy at, a price to exit at and a stop, with how well such plans did in testing. It needs at least 30 days of price files, and 251 for a score. SEBI's research analyst rules cover giving such prices for real shares to the public, so a public website hides them. They show when you run the terminal yourself. They are worked examples, not reliable forecasts.
- Company results, shareholding and events are added from files or forms. Nothing is invented for a real company.
- Settings holds the language, colours, backup, and a practice mode with made-up companies.
- What you add stays in your browser on that device. Save a backup before you clear it.

For study and record keeping. This is not investment or tax advice.

## For developers

No build step and no packages to install.

| Command | What it does |
| --- | --- |
| `npm test` | All tests |
| `node tools/sync.mjs <folder>` | Brings in the newest code of the function repositories. Change a function in its own repository, not here |
| `node tools/words.mjs` | Lists text that has no Hindi yet. Needs the `typescript` package |
| `node tools/files.mjs` | Writes the list of files kept for offline use. Run it before every release |

`app/` is the terminal, `functions/` the functions, `shared/` the code they share. The name is set in `app/brand.js`, the list of functions in `app/catalog.js`, Hindi in `app/words/`.
