/* Keeps the whole terminal on the device, so it opens at once and works without a connection.
   The list and version in files.js are written by: node tools/files.mjs */
importScripts("files.js");
const NAME = `bloom-terminal-${self.BLOOM_FILES.version}`;
self.addEventListener("install", (e) => e.waitUntil((async () => {
  const cache = await caches.open(NAME), list = [...self.BLOOM_FILES.list];
  const take = async () => { for (let f; (f = list.shift());) await cache.add(new Request(f, { cache: "no-cache" })); };
  await Promise.all(Array.from({ length: 6 }, take));
})()));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("bloom-terminal-") && k !== NAME) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("message", (e) => { if (e.data === "update") self.skipWaiting(); });
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(NAME), key = e.request.mode === "navigate" ? "./" : e.request;
    return (await cache.match(key, { ignoreSearch: true })) ?? fetch(e.request);
  })());
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: "window" }))[0];
    return open ? open.focus() : self.clients.openWindow("./#/f/21");
  })());
});
