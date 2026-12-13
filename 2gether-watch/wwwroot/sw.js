// 2gether Watch service worker. Deliberately tiny: it caches nothing but an offline page,
// so a deploy is never hidden behind a stale cache. Pages, the room app and /ws always come
// from the network; only a navigation that fails (no connection) gets the offline page.
const OFFLINE = "/offline.html";
const CACHE = "2gw-offline-v1";

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(c => c.add(new Request(OFFLINE, { cache: "reload" }))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)));
});
