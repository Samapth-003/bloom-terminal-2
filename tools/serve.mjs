/** Serves the terminal on this computer: node tools/serve.mjs [port]. With --home, phones and tablets on the same Wi-Fi can open it too. */
import { networkInterfaces } from "node:os";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
const root = new URL("../", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"), port = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? process.env.PORT ?? 8320), home = process.argv.includes("--home");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
createServer(async (req, res) => {
  try {
    let path = normalize(decodeURIComponent(new URL(req.url, "http://local").pathname)).replace(/^[\\/]+/, "");
    if (path.split(/[\\/]/).some((x) => x.startsWith("."))) throw new Error("hidden");
    if (!path || path.endsWith("/")) path += "index.html";
    const body = await readFile(join(root, path));
    res.writeHead(200, { "content-type": `${TYPES[extname(path)] ?? "application/octet-stream"}; charset=utf-8`, "cache-control": "no-cache", "x-content-type-options": "nosniff" }); res.end(body);
  } catch { res.writeHead(404, { "content-type": "text/plain" }); res.end("Not found"); }
}).listen(port, home ? "0.0.0.0" : "127.0.0.1", () => {
  console.log(`Open http://localhost:${port}`);
  if (home) for (const a of Object.values(networkInterfaces()).flat()) if (a.family === "IPv4" && !a.internal) console.log(`On a phone or tablet on the same Wi-Fi: http://${a.address}:${port}`);
});
