const CACHE_NAME = 'awb-gh2-v13';
const BASE_CACHE = [
  './',
  './index.html',
  './style.css',
  './gh2.css',
  './config.js',
  './app.js',
  './processing.js',
  './riwayat.js',
  './install.js',
  './manifest.json',
  './logo-awb.png',
  './icon-192.png',
  './icon-512.png'
];

// Chart.js dari CDN (di-cache setelah pertama load supaya offline tetap jalan)
const CDN_CACHE = [
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js'
];

// ===== INSTALL: cache semua aset =====
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(async c => {
      // Cache base satu per satu (kalau 1 gagal, yang lain tetap jalan)
      await Promise.allSettled(BASE_CACHE.map(url => c.add(url)));
      // Cache CDN
      await Promise.allSettled(CDN_CACHE.map(url => c.add(url)));
    }).then(() => self.skipWaiting())
  );
});

// ===== ACTIVATE: hapus cache versi lama, langsung ambil alih =====
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k !== CACHE_NAME && k.startsWith('awb-gh2-v'))
          .map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// ===== FETCH: strategi berbeda per jenis request =====
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // 1) Same-origin: Network-first untuk HTML (supaya update langsung keambil),
  //    Cache-first untuk aset statis (CSS/JS/gambar)
  if (url.origin === location.origin) {
    if (req.mode === 'navigate' || url.pathname.endsWith('.html')) {
      // Network-first untuk HTML
      e.respondWith(
        fetch(req).then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy));
          }
          return res;
        }).catch(() => caches.match(req).then(cached => cached || caches.match('./index.html')))
      );
    } else {
      // Cache-first untuk aset statis
      e.respondWith(
        caches.match(req).then(cached => {
          if (cached) return cached;
          return fetch(req).then(res => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then(c => c.put(req, copy));
            }
            return res;
          });
        })
      );
    }
    return;
  }

  // 2) CDN (Chart.js): Stale-while-revalidate
  if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(
      caches.match(req).then(cached => {
        const net = fetch(req).then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy));
          }
          return res;
        }).catch(() => cached);
        return cached || net;
      })
    );
  }
});

// ===== MESSAGE: dengarkan perintah dari halaman =====
self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
