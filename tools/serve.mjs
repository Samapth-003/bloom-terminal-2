/** Serves the terminal on this computer: node tools/serve.mjs [port]. With --home, phones and tablets on the same Wi-Fi can open it too. With --open, the browser opens by itself. */
import { createLocal } from "./local.mjs";
import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { extname, join, normalize } from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url)), port = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? process.env.PORT ?? 8320), home = process.argv.includes("--home");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const here = `http://localhost:${port}`, own = () => Object.values(networkInterfaces()).flat().filter((a) => a.family === "IPv4" && !a.internal).map((a) => a.address);
function openBrowser() {
  if (!process.argv.includes("--open")) return;
  const [command, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", here]] : [process.platform === "darwin" ? "open" : "xdg-open", [here]];
  spawn(command, args, { stdio: "ignore", detached: true }).on("error", () => { /* the address is printed anyway */ }).unref();
}
const local = createLocal({ port, root });
const server = createServer(async (req, res) => {
  try {
    if (req.url.startsWith("/local/")) { await local.handle(req, res); return; }
    // This computer's own network address shows "Not secure", changes with the Wi-Fi and has separate storage, so the steady address is used here.
    const from = (req.socket.remoteAddress ?? "").replace("::ffff:", ""), host = (req.headers.host ?? "").split(":")[0];
    if (/^\/(index\.html)?$/.test(req.url) && own().includes(host) && own().includes(from)) { res.writeHead(302, { location: `${here}/`, "cache-control": "no-store" }); res.end(); return; }
    let path = normalize(decodeURIComponent(new URL(req.url, "http://local").pathname)).replace(/^[\\/]+/, "");
    if (path.split(/[\\/]/).some((x) => x.startsWith("."))) throw new Error("hidden");
    if (!path || path.endsWith("/")) path += "index.html";
    const body = await readFile(join(root, path));
    res.writeHead(200, { "content-type": `${TYPES[extname(path)] ?? "application/octet-stream"}; charset=utf-8`, "cache-control": "no-cache", "x-content-type-options": "nosniff" }); res.end(body);
  } catch { res.writeHead(404, { "content-type": "text/plain" }); res.end("Not found"); }
});
server.on("error", async (e) => {
  if (e.code !== "EADDRINUSE") throw e;
  const mine = await fetch(`${here}/app/brand.js`).then((r) => r.ok).catch(() => false);
  if (mine) { console.log(`Bloom Terminal is already running. Open ${here}`); openBrowser(); } else { console.log(`Another program is using port ${port}. Close it, then start Bloom Terminal again.`); process.exitCode = 1; }
});
server.listen(port, home ? "0.0.0.0" : "127.0.0.1", () => {
  console.log(`On this computer: ${here}`);
  openBrowser();
  if (home) for (const a of own()) console.log(`On a phone or tablet on the same Wi-Fi: http://${a}:${port}`);
});
