const VERSION = 'v1.4.0';
const CACHE = 'schichtkalender-' + VERSION;

const SHELL = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'parser.js',
  'colorplan.js',
  'manifest.json',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png'
];
const OCR = [
  'vendor/tesseract/tesseract.min.js',
  'vendor/tesseract/worker.min.js',
  'vendor/tesseract/tesseract-core-simd-lstm.wasm.js',
  'vendor/tesseract/tesseract-core-lstm.wasm.js',
  'vendor/tesseract/deu.traineddata'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })));
    // OCR-Dateien sind groß: bei Fehlern nicht die Installation abbrechen
    await Promise.allSettled(OCR.map((u) => cache.add(u)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('schichtkalender-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  const isVendor = req.url.includes('/vendor/');

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    // Große OCR-Dateien: Cache zuerst. App-Dateien: Netz zuerst (immer aktuell), bei schlechter Verbindung nach 3 s aus dem Cache.
    if (cached && isVendor) return cached;
    try {
      const net = fetch(req, isVendor ? undefined : { cache: 'no-cache' });
      const res = cached && !isVendor
        ? await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))])
        : await net;
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (e) {
      if (cached) return cached;
      if (req.mode === 'navigate') return (await cache.match('index.html')) || Response.error();
      return Response.error();
    }
  })());
});
