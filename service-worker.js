const CACHE_NAME = "kc-pms-shell-v18";
const APP_SHELL = [
  "./", "./index.html", "./home.html", "./manifest.webmanifest", "./manifest-home.webmanifest", "./service-worker.js",
  "./js/config.js", "./js/supabase-client.js", "./js/reservation-engine.js",
  "./js/vendor/supabase.js", "./js/kc-float.js", "./js/pwa-install.js",
  "./css/kc-float.css", "./css/kc-dashboard.css", "./assets/icons/favicon-64.png", "./assets/icons/apple-touch-icon.png",
  "./assets/icons/icon-192.png", "./assets/icons/icon-512.png", "./assets/icons/icon-maskable-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Network-first: always try the live file so a corrected index.html or script is picked up
// immediately; fall back to the cache only when offline.
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request, { cache: "no-cache" });
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      const cached = await caches.match(request);
      if (cached) return cached;
      if (request.mode === "navigate") return (await caches.match("./index.html")) || Response.error();
      throw error;
    }
  })());
});
