const CACHE_VERSION = 5;
const CACHE_NAME = `onerfinans-v${CACHE_VERSION}`;
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/styles.css",
  "./js/app.js",
  "./js/cycle.js",
  "./js/db.js",
  "./js/engine.js",
  "./js/csv.js",
  "./js/ui-list.js",
  "./js/ui-analytics.js",
  "./js/ui-modals.js",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  // HTTP önbelleğindeki v4 modüllerini yeni sürüme taşımayalım.
  const requests = PRECACHE_ASSETS.map((path) => new Request(path, { cache: "reload" }));
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(requests)));
});

async function activateVersion() {
  const keys = await caches.keys();
  const outdated = keys.filter((key) => {
    const match = /^onerfinans-v(\d+)$/.exec(key);
    return match && Number(match[1]) < CACHE_VERSION;
  });
  await Promise.all(outdated.map((key) => caches.delete(key)));
  await self.clients.claim();
}

self.addEventListener("activate", (event) => {
  event.waitUntil(activateVersion());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
  }
});

async function cachedResponse(key, navigation) {
  const options = { cacheName: CACHE_NAME };
  const hit = await caches.match(key, options);
  if (hit || !navigation) return hit;
  return caches.match("./", options);
}

async function saveResponse(key, response) {
  if (!response.ok) return;
  const copy = response.clone();
  const cache = await caches.open(CACHE_NAME);
  await cache.put(key, copy);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;

  const navigation = request.mode === "navigate";
  const key = navigation ? "./index.html" : request;
  const network = fetch(request, { cache: "no-cache" }).catch(() => Response.error());
  event.waitUntil(
    network.then((response) => saveResponse(key, response))
      .catch((err) => console.warn("Önbellek yazılamadı:", err))
  );

  // Sayfada önce ağı, statik dosyalarda önce bu sürümün önbelleğini kullan.
  const cached = cachedResponse(key, navigation).catch(() => undefined);
  if (navigation) {
    event.respondWith(network.then(async (res) => res.ok ? res : (await cached) || res));
  } else {
    event.respondWith(cached.then((hit) => hit || network));
  }
});
