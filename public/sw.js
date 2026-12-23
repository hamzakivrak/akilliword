/* AkıllıWord servis çalışanı: çevrimdışı çalışma + yeni sürümü fark edip bildirme.
   Strateji: gezinme isteklerinde ağ-öncelikli (güncel sürüm gelsin), diğerlerinde önbellek-öncelikli. */
const CACHE = "akilliword-v6";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(["./", "./index.html", "./manifest.webmanifest", "./icon-192.png"])).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // AI API vb. dış istekler önbelleğe alınmaz

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req, { cache: "no-cache" }) // GitHub Pages HTTP önbelleğini (≈10 dk) atla: yeni sürüm hemen gelsin
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
    )
  );
});
