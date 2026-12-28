const CACHE_VERSION = 6;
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
  "./js/reminder-schedule.js",
  "./js/reminder-client.js",
  "./js/csv.js",
  "./js/ui-list.js",
  "./js/ui-analytics.js",
  "./js/ui-modals.js",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  // HTTP önbelleğindeki eski sürüm modüllerini yeni sürüme taşımayalım.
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
  // Kurulan sürümün HTML ve modüllerini birlikte tut. Ağdan farklı sürümde
  // dosya gelirse bekleyen service worker tam paketi kurana kadar karıştırma.
  const precached = navigation || PRECACHE_ASSETS.some(
    path => new URL(path, self.registration.scope).href === request.url
  );
  if (precached) {
    event.respondWith(cachedResponse(key, navigation).then(hit =>
      hit || fetch(request, { cache: "no-cache" }).catch(() => Response.error())
    ));
    return;
  }
  const network = fetch(request, { cache: "no-cache" }).catch(() => Response.error());
  event.waitUntil(
    network.then(response => saveResponse(key, response))
      .catch(err => console.warn("Önbellek yazılamadı:", err))
  );
  event.respondWith(cachedResponse(key, false).then(hit => hit || network));
});
// Boş Web Push mesajı, cihaz kapalı uygulamadayken de genel hatırlatma gösterir.
self.addEventListener("push", event => {
  event.waitUntil(self.registration.showNotification("ONERFINANS · Ödeme hatırlatması", {
    body: "Bugün veya yarın vadesi gelen ödemelerinizi kontrol edin.",
    icon: new URL("icons/icon-192.png", self.registration.scope).href,
    tag: "onerfinans-payment-reminder", renotify: true,
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const scope = self.registration.scope;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find(client => client.url.startsWith(scope));
    if (existing) return existing.focus();
    return self.clients.openWindow(scope);
  })());
});
