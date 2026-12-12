(function () {
  'use strict';
  const CFG = window.GH2_CONFIG || {};
  const K_HIST = 'gh2_hist_v1', K_EMAIL = 'gh2_email_by_name_v1', K_NAMA = 'gh2_last_nama_v1';
  const NUM_FIELDS = [
    ['gen', 'n-gen', 'General Pruning'], ['daun', 'n-daun', 'Pruning Daun'], ['sulur', 'n-sulur', 'Pruning Sulur'],
    ['tunas', 'n-tunas', 'Pruning Tunas Air'], ['cupat', 'n-cupat', 'Pruning Cupat'],
    ['seleksi', 'n-seleksi', 'Seleksi Bunga dan Buah'], ['panen', 'n-panen', 'Panen']
  ];
  const MAX_ROW = 120;
  const $ = id => document.getElementById(id);

  // ===== VERSION CHECK =====
  const APP_VERSION_KEY = 'gh2_app_version_v1';
  let currentRemoteVersion = null;
  let updateCheckInterval = null;

  async function checkVersion(silent) {
    try {
      const res = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) return;
      const remote = await res.json();
      currentRemoteVersion = remote;
      const localVer = localStorage.getItem(APP_VERSION_KEY);

      // Update label versi di UI kalau ada
      const verEl = $('app-version-label');
      if (verEl) verEl.textContent = 'v' + (localVer || remote.version || '?');

      if (!localVer) {
        localStorage.setItem(APP_VERSION_KEY, remote.version);
        return;
      }

      if (localVer !== remote.version) {
        // Ada versi baru — tampilkan notifikasi
        showUpdateBanner(remote);
      }
    } catch (err) {
      console.warn('[VERSION] Gagal cek:', err);
    }
  }

  function showUpdateBanner(remote) {
    // Hapus banner lama kalau ada
    const old = $('update-banner');
    if (old) old.remove();

    const banner = document.createElement('div');
    banner.id = 'update-banner';
    banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9999;background:#2563eb;color:#fff;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;box-shadow:0 2px 8px rgba(0,0,0,0.2);font-size:0.85rem;';
    banner.innerHTML = 
      '<div style="flex:1;">' +
        '<b>🆕 Versi ' + esc(remote.version) + ' tersedia!</b><br>' +
        '<span style="opacity:0.9;font-size:0.75rem;">' + esc(remote.notes || 'Perbaikan dan peningkatan.') + '</span>' +
      '</div>' +
      '<button id="btn-update-now" style="background:#fff;color:#2563eb;border:none;padding:8px 16px;border-radius:6px;font-weight:700;cursor:pointer;white-space:nowrap;">Update Sekarang</button>';

    document.body.appendChild(banner);

    $('btn-update-now').addEventListener('click', async () => {
      const btn = $('btn-update-now');
      btn.disabled = true;
      btn.textContent = '⏳...';

      // Simpan versi baru
      localStorage.setItem(APP_VERSION_KEY, remote.version);

      // Unregister SW lama
      if ('serviceWorker' in navigator) {
        try {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map(r => r.unregister()));
        } catch (e) { console.warn('SW unregister fail:', e); }
      }

      // Hapus cache lama
      if ('caches' in window) {
        try {
          const keys = await caches.keys();
          await Promise.all(keys.map(k => caches.delete(k)));
        } catch (e) { console.warn('Cache delete fail:', e); }
      }

      // Reload paksa
      setTimeout(() => {
        window.location.replace(window.location.pathname + '?v=' + Date.now());
      }, 500);
    });
  }

  function startVersionCheck() {
    // Cek saat pertama load
    checkVersion(false);
    // Cek tiap 30 menit
    if (updateCheckInterval) clearInterval(updateCheckInterval);
    updateCheckInterval = setInterval(() => checkVersion(false), 30 * 60 * 1000);
  }

  const HIST_PER = 5;
  let sending = false, dirty = false, histPage = 0;

  // ---------- util ----------
  function todayLocal(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function uid() { return 'g2-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); }
  function load(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* abaikan */ } }
  let toastTm;
  function toast(msg, type) {
    const el = $('toast'); if (!el) return;
    el.textContent = msg;
    el.className = 'toast show ' + (type === 'error' ? 'toast-error' : 'toast-success');
    clearTimeout(toastTm); toastTm = setTimeout(() => el.classList.remove('show'), 3200);
  }
  function fmtTgl(iso) { return String(iso || '').split('-').reverse().join('/'); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  // ---------- antrian offline (IndexedDB, juga dibaca service worker) ----------
  function idb() {
    return new Promise((ok, no) => {
      const r = indexedDB.open('gh2-outbox', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('q', { keyPath: 'id' }); r.result.createObjectStore('done', { keyPath: 'id' }); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  }
  function qtx(store, mode, fn) {
    return idb().then(db => new Promise((ok, no) => {
      const t = db.transaction(store, mode), r = fn(t.objectStore(store));
      t.oncomplete = () => ok(r && r.result);
      t.onerror = t.onabort = () => no(t.error);
    }));
  }
  const qPut = e => qtx('q', 'readwrite', st => st.put({ id: e.id, entry: e })).catch(() => {});
  const qDel = id => qtx('q', 'readwrite', st => st.delete(id)).catch(() => {});
  const BG_SYNC = 'SyncManager' in window;
  function registerSync() {
    try { if ('serviceWorker' in navigator && BG_SYNC) navigator.serviceWorker.ready.then(r => r.sync.register('gh2-flush')).catch(() => {}); } catch (e) { /* abaikan */ }
  }
  // Hasil kirim otomatis dari service worker -> perbarui status di riwayat HP ini
  async function reconcile() {
    try {
      const done = await qtx('done', 'readonly', st => st.getAll());
      if (!done || !done.length) return;
      const hist = getHist(); let ch = false;
      done.forEach(d => { const h = hist.find(x => x.entry.id === d.id); if (h && h.status !== 'sent') { h.status = d.status; h.err = d.err || ''; ch = true; } });
      if (ch) setHist(hist);
      await qtx('done', 'readwrite', st => { done.forEach(d => st.delete(d.id)); return null; });
      refreshUi();
    } catch (e) { /* abaikan */ }
  }

  // ---------- baca & validasi form ----------
  function parseNum(raw) {
    let s = String(raw == null ? '' : raw).trim().replace(/\s+/g, '');
    if (s === '') return '';
    s = s.replace('½', '.5').replace(',', '.');
    let m = /^(\d+)\/(\d+)$/.exec(s);
    if (m) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : NaN;
    if (/^\d*\.?\d+$/.test(s) || /^\d+\.$/.test(s)) return parseFloat(s);
    return NaN;
  }
  function numVal(id) { return parseNum($(id).value); }
  function txt(id) { return ($(id).value || '').trim(); }

  function readForm() {
    const foliar = $('t-foliar').checked, pest = $('t-pest').checked;
    const e = {
      id: uid(),
      createdAt: new Date().toISOString(),
      email: txt('f-email'),
      tanggal: $('f-tgl').value,
      nama: $('f-nama').value,
      lain: txt('f-lain'),
      kendala: txt('f-kendala') || 'Tidak ada',
      foliar_on: foliar, pest_on: pest
    };
    NUM_FIELDS.forEach(([k, id]) => { e[k] = numVal(id); });
    e.fo_bay = foliar ? txt('fo-bay') : ''; e.fo_b1 = foliar ? txt('fo-b1') : ''; e.fo_d1 = foliar ? txt('fo-d1') : '';
    e.fo_b2 = foliar ? txt('fo-b2') : ''; e.fo_d2 = foliar ? txt('fo-d2') : ''; e.fo_air = foliar ? numVal('fo-air') : '';
    e.pe_bay = pest ? txt('pe-bay') : ''; e.pe_b1 = pest ? txt('pe-b1') : ''; e.pe_d1 = pest ? txt('pe-d1') : '';
    e.pe_b2 = pest ? txt('pe-b2') : ''; e.pe_d2 = pest ? txt('pe-d2') : ''; e.pe_air = pest ? numVal('pe-air') : '';
    return e;
  }

  function validate(e) {
    if (!e.nama) return { msg: 'Pilih nama lengkap', focus: 'f-nama' };
    if (!e.tanggal) return { msg: 'Isi tanggal', focus: 'f-tgl' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.email)) return { msg: 'Isi email dengan benar', focus: 'f-email' };
    for (const [k, id, label] of NUM_FIELDS) {
      if (e[k] !== '' && (Number.isNaN(e[k]) || e[k] < 0 || e[k] > MAX_ROW)) return { msg: label + ': isi angka row yang benar (0-' + MAX_ROW + ')', focus: id };
    }
    const sec = (on, p, nm) => {
      if (!on) return null;
      if (!e[p + '_bay']) return { msg: nm + ': isi Bay', focus: (p === 'fo' ? 'fo' : 'pe') + '-bay' };
      if (!e[p + '_b1']) return { msg: nm + ': isi Nama Bahan 1', focus: (p === 'fo' ? 'fo' : 'pe') + '-b1' };
      if (!e[p + '_d1']) return { msg: nm + ': isi Dosis 1', focus: (p === 'fo' ? 'fo' : 'pe') + '-d1' };
      if (e[p + '_b2'] && !e[p + '_d2']) return { msg: nm + ': isi Dosis 2', focus: (p === 'fo' ? 'fo' : 'pe') + '-d2' };
      if (!(e[p + '_air'] > 0)) return { msg: nm + ': isi Jumlah Air (L)', focus: (p === 'fo' ? 'fo' : 'pe') + '-air' };
      return null;
    };
    const s1 = sec(e.foliar_on, 'fo', 'Foliar'); if (s1) return s1;
    const s2 = sec(e.pest_on, 'pe', 'Pestisida'); if (s2) return s2;
    const anyNum = NUM_FIELDS.some(([k]) => e[k] > 0);
    if (!anyNum && !e.foliar_on && !e.pest_on && !e.lain) return { msg: 'Isi minimal satu kegiatan', focus: 'n-gen' };
    return null;
  }

  // ---------- riwayat & kirim ----------
  function getHist() { return load(K_HIST, []); }
  function setHist(h) {
    const sent = h.filter(x => x.status === 'sent').slice(0, 40);
    const keep = h.filter(x => x.status !== 'sent').concat(sent).sort((a, b) => b.at - a.at);
    store(K_HIST, keep);
  }

  async function postEntry(entry) {
    const ctl = new AbortController();
    const tm = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch(CFG.SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ key: CFG.API_KEY, action: 'append', entry }),
        redirect: 'follow', signal: ctl.signal
      });
      return await res.json();
    } finally { clearTimeout(tm); }
  }

  async function flush(manual) {
    if (sending) return;
    const hist = getHist();
    const todo = hist.filter(x => x.status === 'pending' || (manual && x.status === 'error')).sort((a, b) => a.at - b.at);
    if (!todo.length) { refreshUi(); return; }
    if (!CFG.SCRIPT_URL) { refreshUi(); return; }
    sending = true; refreshUi();
    let okCount = 0, failMsg = '';
    for (const item of todo) {
      try {
        const r = await postEntry(item.entry);
        if (r && r.ok) { item.status = 'sent'; item.err = ''; okCount++; qDel(item.entry.id); }
        else { item.status = 'error'; item.err = (r && r.error) || 'Ditolak server'; failMsg = item.err; qDel(item.entry.id); }
      } catch (e) {
        item.err = 'Tidak ada koneksi'; failMsg = failMsg || 'Belum ada sinyal. Data aman di HP dan dikirim otomatis nanti.';
        break;
      }
    }
    setHist(hist);
    sending = false; refreshUi();
    if (okCount && !failMsg) toast('✓ ' + okCount + ' data terkirim ke Google Sheet');
    else if (failMsg) toast(failMsg, 'error');
  }

  // ---------- tampilan ----------
  const SUM = [['daun', 'Daun'], ['sulur', 'Sulur'], ['tunas', 'Tunas'], ['cupat', 'Cupat'], ['seleksi', 'Seleksi'], ['gen', 'General'], ['panen', 'Panen']];
  function summaryOf(e) {
    const p = [];
    SUM.forEach(([k, l]) => { if (e[k] !== '' && e[k] > 0) p.push(l + ' ' + e[k]); });
    if (e.foliar_on) p.push('Foliar');
    if (e.pest_on) p.push('Pestisida');
    if (!p.length && e.lain) p.push(e.lain);
    return p.join(' · ') || '-';
  }
  function refreshUi() {
    const hist = getHist();
    const pending = hist.filter(x => x.status === 'pending' || x.status === 'error').length;
    const dot = $('sync-dot'), banner = $('gh2-banner'), btn = $('btn-resend');
    dot.className = 'auth-status ' + (sending ? 'syncing' : (!CFG.SCRIPT_URL || pending ? 'error' : 'ok'));
    if (!CFG.SCRIPT_URL) { banner.hidden = false; banner.textContent = 'Belum tersambung ke Google Sheet. Data hanya tersimpan di HP ini.'; }
    else if (pending) { banner.hidden = false; banner.textContent = pending + ' data tersimpan di HP, belum terkirim. ' + (BG_SYNC ? 'Otomatis terkirim begitu ada sinyal, tidak perlu buka aplikasi.' : 'Akan dikirim begitu ada sinyal dan aplikasi dibuka.'); }
    else { banner.hidden = true; }
    btn.hidden = !pending || !CFG.SCRIPT_URL;
    const box = $('gh2-hist');
    const pages = Math.max(1, Math.ceil(hist.length / HIST_PER));
    if (histPage >= pages) histPage = pages - 1;
    const rows = hist.slice(histPage * HIST_PER, (histPage + 1) * HIST_PER);
    const pg = $('gh2-hist-pager');
    pg.hidden = pages <= 1;
    pg.innerHTML = '<button type="button" class="btn btn-sm" data-pg="-1"' + (histPage === 0 ? ' disabled' : '') + '>‹ Sebelumnya</button><span>Hal ' + (histPage + 1) + ' / ' + pages + '</span><button type="button" class="btn btn-sm" data-pg="1"' + (histPage >= pages - 1 ? ' disabled' : '') + '>Berikutnya ›</button>';
    box.innerHTML = rows.length ? rows.map(h => {
      const b = h.status === 'sent' ? '<span class="badge ok">Terkirim</span>' : h.status === 'error' ? '<span class="badge err">Gagal</span>' : '<span class="badge wait">Menunggu</span>';
      return '<div class="gh2-hist-item"><div class="gh2-hist-main"><b>' + esc(fmtTgl(h.entry.tanggal)) + ' · ' + esc(h.entry.nama) + '</b><span>' + esc(h.status === 'error' && h.err ? h.err : summaryOf(h.entry)) + '</span></div>' + b + '</div>';
    }).join('') : '<p class="gh2-hint" style="margin:0">Belum ada.</p>';
  }

  // ---------- form ----------
  function toggleSections() {
    $('sec-foliar').hidden = !$('t-foliar').checked;
    $('sec-pest').hidden = !$('t-pest').checked;
  }
  function clearActivity() {
    document.querySelectorAll('#gh2 .gh2-num, #gh2 .gh2-sec input[type=text], #gh2 textarea').forEach(i => { i.value = ''; });
    $('t-foliar').checked = false; $('t-pest').checked = false; toggleSections();
    dirty = false;
  }
  function onNamaChange() {
    const n = $('f-nama').value;
    const map = load(K_EMAIL, {});
    if (n && map[n]) $('f-email').value = map[n];
    if (n) store(K_NAMA, n);
  }
  async function onKirim() {
    const e = readForm();
    const err = validate(e);
    if (err) { toast(err.msg, 'error'); const el = $(err.focus); if (el) el.focus(); return; }
    const hist = getHist();
    if (hist.some(h => h.entry.nama === e.nama && h.entry.tanggal === e.tanggal) &&
        !confirm('Hari itu sudah pernah kirim atas nama ' + e.nama + '. Kirim lagi sebagai data tambahan?')) return;
    const map = load(K_EMAIL, {}); map[e.nama] = e.email; store(K_EMAIL, map);
    hist.unshift({ entry: e, status: 'pending', at: Date.now(), err: '' }); histPage = 0;
    setHist(hist);
    qPut(e).then(registerSync);
    clearActivity(); $('f-tgl').value = todayLocal();
    refreshUi();
    toast(!CFG.SCRIPT_URL ? '✓ Tersimpan di HP (belum tersambung ke Sheet)' : navigator.onLine ? '⏳ Mengirim...' : '✓ Tersimpan di HP. Terkirim otomatis saat ada sinyal.');
    if (navigator.onLine) await flush(); else refreshUi();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function onReset() {
    if (dirty && !confirm('Kosongkan semua isian kegiatan?')) return;
    clearActivity();
  }

  // ---------- kenyamanan input ----------
  function fields() {
    return [...document.querySelectorAll('#gh2 input, #gh2 select')].filter(el =>
      !el.disabled && el.type !== 'checkbox' && el.offsetParent !== null);
  }
  document.addEventListener('keydown', e => {
    const t = e.target;
    if (!t || t.tagName !== 'INPUT' || (t.type !== 'text' && t.type !== 'email')) return;
    const isNum = t.classList.contains('gh2-num');
    const dir = e.key === 'Enter' ? 1 : (isNum && e.key === 'ArrowDown') ? 1 : (isNum && e.key === 'ArrowUp') ? -1 : 0;
    if (!dir || e.isComposing) return;
    const list = fields(), i = list.indexOf(t);
    e.preventDefault();
    const nxt = list[i + dir];
    if (nxt) { nxt.focus(); if (nxt.select && nxt.type !== 'date') { try { nxt.select(); } catch (er) { /* abaikan */ } } }
    else t.blur();
  });
  document.addEventListener('focusin', e => {
    const t = e.target;
    if (t && t.classList && t.classList.contains('gh2-num') && t.value !== '') setTimeout(() => { try { t.select(); } catch (er) { /* abaikan */ } }, 0);
  });
  document.addEventListener('input', e => { if (e.target.closest && e.target.closest('#gh2')) dirty = true; });
  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- init ----------
  function init() {
    const sel = $('f-nama');
    (CFG.NAMA || []).forEach(n => { const o = document.createElement('option'); o.value = n; o.textContent = n; sel.appendChild(o); });
    $('f-tgl').value = todayLocal();
    sel.value = ''; $('f-email').value = '';
    sel.addEventListener('change', onNamaChange);
    $('t-foliar').addEventListener('change', toggleSections);
    $('t-pest').addEventListener('change', toggleSections);
    $('btn-kirim').addEventListener('click', onKirim);
    $('btn-reset').addEventListener('click', onReset);
    $('btn-resend').addEventListener('click', () => flush(true));
    $('gh2-hist-pager').addEventListener('click', ev => {
      const b = ev.target.closest('[data-pg]');
      if (!b || b.disabled) return;
      histPage += Number(b.dataset.pg); refreshUi();
    });
    window.addEventListener('online', () => flush());
    refreshUi(); reconcile(); flush();
    getHist().filter(h => h.status === 'pending').forEach(h => qPut(h.entry));
    registerSync();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { reconcile(); flush(); } });
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', ev => { if (ev.data && ev.data.type === 'gh2-synced') reconcile(); });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

    // Start version check
    startVersionCheck();

    dirty = false;
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').then(reg => {
        // Cek SW update tiap 30 menit juga
        setInterval(() => reg.update(), 30 * 60 * 1000);
      }).catch(err => console.warn('SW gagal:', err));
    }
  }
  window.GH2 = { clear: clearActivity, readForm, validate, flush, getHist, init };
  document.addEventListener('DOMContentLoaded', init);
})();
