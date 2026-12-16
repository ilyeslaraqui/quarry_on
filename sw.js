// Quarry On service worker: makes the app open instantly and work on a bad connection.
// Bump VERSION whenever you deploy changes so phones pick them up.
const VERSION = "quarry-on-v12";
const SHELL = [
  "./", "index.html", "css/app.css", "manifest.webmanifest",
  "js/config.js", "js/prompts.js", "js/prompts-fr.js", "js/engine.js", "js/store.js", "js/app.js",
  "icons/icon-192.png", "icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// App files: network first (so updates arrive), cache as fallback. Supabase API calls are never cached.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html")))
  );
});
