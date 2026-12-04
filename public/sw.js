/* Damka çevrimdışı önbellek.
   İnternet varken her istek ağdan gelir (her zaman en yeni sürüm) ve önbelleğe yazılır;
   internet yoksa önbellekteki kopya açılır. Dosya listesi değişirse VERSION'ı artır. */
const VERSION = 'damka-1';
const FILES = [
  './', 'index.html', 'style.css', 'app.js', 'rules.js', 'ai.js', 'worker.js',
  'damka-motor.js', 'damka-motor.wasm', 'puzzles.json', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-180.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});
