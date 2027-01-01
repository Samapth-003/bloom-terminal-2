/** The settings that need this computer: a broker for prices, and Telegram. And the file that moves everything to another device. */
import { BloomError, formatIST, formatNumber, istDate } from "../shared/bloom-core.js";
import { clear, download, errorText, h, notice, toast } from "../shared/ui.js";
import { canPack, pack, unpack } from "./backup.js";
import { VERSION } from "./brand.js";
import * as data from "./data.js";
import { history, keepExtra, optionDays } from "./extra.js";
import { ask, fillHistory, filling, handOver, liveTrouble, local, onLocal, pull } from "./local.js";
import { prefs } from "./prefs.js";

const raw = { translate: "no" };
const panel = (title, ...body) => h("section", { class: "panel" }, h("header", {}, h("h2", {}, title)), h("div", { class: "body stack" }, ...body));
const link = (url, text) => h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, text);
/** A button that waits for its work and shows what went wrong beside itself. */
function act(text, work, { primary = false, out }) { const b = h("button", { type: "button", class: primary ? "primary" : null, onclick: async () => { b.disabled = true; clear(out); try { await work(); } catch (e) { if (!(e instanceof BloomError)) console.error(e); clear(out, notice(errorText(e), "error")); } finally { b.disabled = false; } } }, text); return b; }
const secret = (label, props = {}) => { const input = h("input", { type: "password", autocomplete: "off", spellcheck: "false", ...props }); return { input, label: h("label", {}, label, input) }; };
const away = () => h("p", { class: "muted" }, "This works only on a computer that runs the terminal itself, opened at localhost. It cannot work on the public page or on a phone. Your keys must not leave your computer.");

export function brokerPanel(leave) {
  const body = h("div", { class: "stack" }), out = h("div", { "aria-live": "polite" }); let kind = "angel", years = 5, was = null;
  const fill = async (n) => { const step = h("p", { role: "status" }, "Starting…"); clear(out, step); const r = await fillHistory(n, (a, b) => { step.textContent = `Downloading company ${a} of ${b}`; }); clear(out, notice(r.got ? `Done. ${formatNumber(r.got)} companies now have a price history.${r.saved ? "" : " This browser could not keep it, so it lasts until you close the page."}` : "The broker sent no prices.")); draw(true); };
  const forms = {
    angel: () => { const key = secret("API key"), code = h("input", { type: "text", autocomplete: "off", autocapitalize: "characters" }); return [h("ol", { class: "t-steps" }, h("li", {}, "Sign up at ", link("https://smartapi.angelone.in/", "Angel One SmartAPI"), " with your Angel One account and create a Trading app. It asks for a fixed internet address (static IP). Your internet provider can tell you whether you have one."), h("li", {}, "Turn on the six-digit authenticator code for SmartAPI, in Google Authenticator or a similar app."), h("li", {}, "Copy the API key here, with your client code.")), h("div", { class: "form-grid" }, key.label, h("label", {}, "Client code", code)), h("div", {}, act("Connect", async () => { await ask("broker/angel", { apiKey: key.input.value, clientCode: code.value }); draw(true); }, { primary: true, out }))]; },
    upstox: () => { const key = secret("Analytics token"); return [h("ol", { class: "t-steps" }, h("li", {}, "Open the ", link("https://account.upstox.com/developer/apps", "Upstox developer page"), " and sign in. You need an Upstox account."), h("li", {}, "Choose the Analytics tab, then Generate Token."), h("li", {}, "Copy the token here. It can only read, cannot trade, and lasts a year.")), key.label, h("div", {}, act("Connect", async () => { await ask("broker/upstox", { token: key.input.value }); await pull(true); draw(true); }, { primary: true, out }))]; },
  };
  const draw = (force = false) => {
    const b = local?.broker, now = JSON.stringify([b?.kind, b?.ready, liveTrouble]); if (!force && now === was) return; was = now;
    if (!local) return clear(body, away());
    if (!b.kind) return clear(body, h("p", {}, "See today's prices while the market is open, and download years of daily prices at once. Both stay on this computer. Brokers allow this for your own use only."),
      h("div", { class: "t-seg", role: "group", "aria-label": "Broker" }, [["angel", "Angel One"], ["upstox", "Upstox"]].map(([k, t]) => h("button", { type: "button", "aria-pressed": String(k === kind), onclick: () => { kind = k; clear(out); draw(true); } }, t))), forms[kind](), out,
      h("p", { class: "small muted" }, "Both are free. Zerodha charges ₹500 a month for prices and Groww about ₹499 plus tax, so they are not offered here. Checked 1 January 2027."));
    const size = history().size, held = size ? [...history().values()] : [], parts = [h("p", {}, h("b", raw, b.name), b.ready ? " is connected." : " needs today's sign-in.")];
    if (!b.ready) { const pin = secret("PIN", { inputmode: "numeric", maxlength: 6 }), code = h("input", { type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6 }); parts.push(h("div", { class: "form-grid" }, pin.label, h("label", {}, "Six-digit code", code)), h("div", {}, act("Sign in for today", async () => { await ask("broker/signin", { pin: pin.input.value, code: code.value.replace(/\s/g, "") }); await pull(true); draw(true); }, { primary: true, out })), h("p", { class: "small muted" }, "Your PIN and code go only to Angel One and are not saved. The session ends at midnight.")); }
    else parts.push(h("p", { class: "small muted" }, liveTrouble ?? (b.open ? "Prices of the index companies, all banks and your watchlist refresh every 15 seconds." : "The market is closed. Prices refresh every 15 seconds while it is open.")), h("h3", {}, "Price history"), h("p", { class: "small muted" }, size ? `${formatNumber(size)} companies, from ${formatIST(`${held.map((x) => x.rows[0][0]).sort()[0]}T12:00:00+05:30`).split(",")[0]} to ${formatIST(`${held.map((x) => x.rows.at(-1)[0]).sort().at(-1)}T12:00:00+05:30`).split(",")[0]}. New days are added when you open the terminal.` : "Used by charts, entry and exit prices, the crude oil shock test and the strategy tester."),
      h("div", { class: "row end" }, h("label", { class: "pick" }, "How far back", h("select", { onchange: (e) => { years = Number(e.target.value); } }, [2, 5, 10].map((n) => h("option", { value: n, selected: n === years }, `${n} years`)))), act("Download price history", () => fill(years), { primary: !size, out })), h("p", { class: "small muted" }, "This takes up to five minutes. Keep this page open."));
    clear(body, parts, out, h("div", {}, act("Disconnect", async () => { await ask("broker/remove"); draw(true); }, { out }))); if (filling) clear(out, h("p", {}, "Downloading the newest days…"));
  };
  draw(true); leave(onLocal(() => draw())); return panel("Live prices from your broker", body);
}

export function telegramPanel(leave) {
  const body = h("div", { class: "stack" }), out = h("div", { "aria-live": "polite" }); let pair = null, was = null;
  const draw = (force = false) => {
    const t = local?.telegram, now = JSON.stringify(t ?? null); if (!force && now === was) return; was = now;
    if (!local) return clear(body, away(), h("p", { class: "small muted" }, "Alerts inside the terminal work everywhere. They are under ", h("a", { href: "#/f/21" }, "Alerts"), "."));
    if (!t.set && !pair) { const token = secret("Token from BotFather"); return clear(body, h("p", {}, "Get your alerts on your phone even when the browser is closed. Your computer must stay on, with the terminal's black window open."),
      h("ol", { class: "t-steps" }, h("li", {}, "In Telegram, open ", link("https://t.me/BotFather", "BotFather"), " and send /newbot. Choose any name."), h("li", {}, "BotFather answers with a token. Copy it here. Share it with nobody.")), token.label, h("div", {}, act("Next", async () => { pair = await ask("telegram/start", { token: token.input.value }); draw(true); }, { primary: true, out })), out); }
    if (!t.set) return clear(body, h("p", {}, "Open your new bot and press Start. Then come back here."), h("p", {}, link(pair.link, `Open @${pair.bot}`)), h("p", { class: "small muted" }, "On your phone you can also send the bot this message:", " ", h("code", raw, `/start ${new URL(pair.link).searchParams.get("start")}`)), h("div", { class: "row" }, act("I pressed Start", async () => { await ask("telegram/finish"); pair = null; await handOver(); draw(true); }, { primary: true, out }), h("button", { type: "button", onclick: () => { pair = null; clear(out); draw(true); } }, "Use another token")), out);
    return clear(body, h("p", {}, "Connected to ", h("b", raw, `@${t.bot}`), "."), t.trouble ? notice(t.trouble, "warn") : null, h("p", { class: "small muted" }, t.lastSent ? `Last message ${formatIST(t.lastSent, "short")}.` : "No alert has been sent yet."),
      h("p", {}, t.rules ? `Watching ${formatNumber(t.rules)} of your rules, and crude oil and war news.` : "Watching crude oil and war news. You have no alert rules yet.", " ", h("a", { href: "#/f/21" }, "Alerts"), " · ", h("a", { href: "#/f/24" }, "War and crude oil")),
      h("p", { class: "small muted" }, "Crude oil and news are checked every half hour. Share prices are watched while a broker is connected and the market is open. Otherwise they are checked when you add a price file."), h("div", { class: "row" }, act("Send a test", async () => { await ask("telegram/test"); toast("Sent"); }, { out }), act("Disconnect", async () => { await ask("telegram/remove"); draw(true); }, { out })), out);
  };
  draw(true); leave(onLocal(() => draw())); return panel("Alerts on Telegram", body);
}

/* ---- one file with everything ---- */
const SAFE = (k) => /^(live|sample)\.|^(theme|lang|mode|recent|range|beside)$/.test(k);
const contents = async () => [...Object.entries(prefs.all()).map(([k, v]) => ["settings", k, v]), ...(await data.allRows()), ...optionDays().map((d) => ["options", d.id, d]), ...[...history()].map(([k, v]) => ["history", k, v])];
async function bring(file) {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (head[0] !== 0x1f || head[1] !== 0x8b) { // a backup made before this version
    let b; try { b = JSON.parse(await file.text()); } catch { throw new BloomError("INVALID_INPUT", "This is not a backup from this terminal"); } if (b?.app !== "bloom-terminal") throw new BloomError("INVALID_INPUT", "This is not a backup from this terminal");
    await data.restore(b.records); for (const [k, v] of Object.entries(b.settings ?? {})) if (SAFE(k)) prefs.set(k, v); return;
  }
  const { rows } = await unpack(file), of = (name) => rows.filter((r) => r[0] === name);
  await data.restore(Object.fromEntries(of("records").map(([, k, v]) => [k, v])));
  const day = (v) => v && typeof v === "object" && /^\d{4}-\d\d-\d\d$/.test(v.date) && v.indices && v.all && v.stocks, past = (v) => typeof v?.name === "string" && Array.isArray(v.rows) && v.rows.length && v.rows.every((r) => Array.isArray(r) && /^\d{4}-\d\d-\d\d$/.test(r[0]) && r.slice(1, 5).every((n) => n > 0));
  const kept = [await data.restorePrices(rows), await keepExtra("options", of("options").filter(([, , v]) => day(v)).map(([, k, v]) => [k, v])), await keepExtra("history", of("history").filter(([, , v]) => past(v)).map(([, k, v]) => [k, v]))];
  for (const [, k, v] of of("settings")) if (SAFE(k)) prefs.set(k, v); if (kept.includes(false)) throw new BloomError("UNAVAILABLE", "This device ran out of room. Your settings and lists came across, but not every price");
}
export function movePanel(wipe) {
  const out = h("div", { "aria-live": "polite" }), file = h("input", { type: "file", class: "sr", tabindex: "-1", "aria-hidden": "true", onchange: async () => {
    const [f] = file.files; file.value = ""; if (!f) return; clear(out, h("p", { role: "status" }, "Reading the file…")); try { await bring(f); clear(out, notice("Everything is in place. Opening again…")); setTimeout(() => location.reload(), 900); } catch (e) { if (!(e instanceof BloomError)) console.error(e); clear(out, notice(errorText(e), "error")); } } });
  return panel("Backup and move", h("p", {}, "One file carries everything you added: watchlist, portfolio, alert rules, notes, settings, price files, options files and price history. Open it in the terminal on your other device."),
    h("div", { class: "row" }, act("Save everything to a file", async () => { if (!canPack()) throw new BloomError("UNAVAILABLE", "This browser is too old to make the file. Update it and try again"); clear(out, h("p", { role: "status" }, "Making the file…")); const b = await pack({ version: VERSION, savedAt: new Date().toISOString() }, await contents()); download(`bloom-terminal-${istDate(Date.now())}.bloom`, b); clear(out, notice(`Saved, ${formatNumber(Math.max(0.1, b.size / 1048576), 1)} MB. Send it to yourself, then open it on the other device.`)); }, { primary: true, out }), h("button", { type: "button", onclick: () => file.click() }, "Open a file"), file), out,
    h("p", { class: "small muted" }, "What is in the file is added to what the other device already has, and replaces the same items. Your broker and Telegram keys are never in it. It holds your portfolio and prices for your own use, so do not share it."), wipe);
}
