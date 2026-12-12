/* Service worker GH 2: buka cepat tanpa sinyal + kirim otomatis saat sinyal kembali */
const CACHE_NAME = 'awb-gh2-v14';
const BASE_CACHE = [
  './', './index.html', './style.css', './gh2.css', './config.js',
  './chart.umd.min.js', './app.js', './processing.js', './riwayat.js', './install.js',
  './manifest.json', './logo-awb.png', './icon-192.png', './icon-512.png'
];

try { self.window = self; importScripts('./config.js'); } catch (e) { /* config tidak terbaca, kirim latar belakang dilewati */ }
const CFG = self.GH2_CONFIG || {};

// ===== INSTALL: simpan semua berkas (paksa ambil yang terbaru) =====
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then(c => Promise.allSettled(BASE_CACHE.map(u => c.add(new Request(u, { cache: 'reload' })))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME && k.startsWith('awb-gh2-')).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Tampilkan yang tersimpan langsung, perbarui diam-diam di belakang
function swr(req, opts) {
  return caches.open(CACHE_NAME).then(cache =>
    cache.match(req, opts).then(cached => {
      const net = fetch(req).then(res => {
        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
        return res;
      }).catch(() => null);
      if (cached) { net.catch(() => 0); return cached; }
      return net.then(res => res || cache.match('./index.html'));
    })
  );
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === location.origin) {
    if (url.pathname.endsWith('/version.json')) return;            // selalu langsung ke jaringan
    if (req.mode === 'navigate' || url.pathname.endsWith('.html')) {
      e.respondWith(swr(req.mode === 'navigate' ? './index.html' : req, { ignoreSearch: true }));
      return;
    }
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(c => c || fetch(req).then(res => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE_NAME).then(x => x.put(req, copy)); }
      return res;
    })));
    return;
  }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com' || url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(swr(req));
  }
});

// ===== ANTRIAN KIRIM (IndexedDB) =====
function idb() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('gh2-outbox', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('q', { keyPath: 'id' }); r.result.createObjectStore('done', { keyPath: 'id' }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
function tx(db, store, mode, fn) {
  return new Promise((ok, no) => {
    const t = db.transaction(store, mode), s = t.objectStore(store), req = fn(s);
    t.oncomplete = () => ok(req && req.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}

async function flushOutbox() {
  if (!CFG.SCRIPT_URL) return;
  const db = await idb();
  const items = await tx(db, 'q', 'readonly', s => s.getAll());
  let retry = false;
  for (const it of items || []) {
    try {
      const res = await fetch(CFG.SCRIPT_URL, {
        method: 'POST', redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ key: CFG.API_KEY, action: 'append', entry: it.entry })
      });
      const r = await res.json();
      if (r && r.ok) {
        await tx(db, 'done', 'readwrite', s => s.put({ id: it.id, status: 'sent' }));
        await tx(db, 'q', 'readwrite', s => s.delete(it.id));
      } else {                                   // ditolak server: jangan diulang terus
        await tx(db, 'done', 'readwrite', s => s.put({ id: it.id, status: 'error', err: (r && r.error) || 'Ditolak server' }));
        await tx(db, 'q', 'readwrite', s => s.delete(it.id));
      }
    } catch (err) { retry = true; break; }       // belum ada sinyal: coba lagi nanti
  }
  const cl = await self.clients.matchAll({ includeUncontrolled: true });
  cl.forEach(c => c.postMessage({ type: 'gh2-synced' }));
  if (retry) throw new Error('retry');
}

self.addEventListener('sync', e => { if (e.tag === 'gh2-flush') e.waitUntil(flushOutbox()); });
self.addEventListener('message', e => { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });
