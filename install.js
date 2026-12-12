/* Ajakan pasang aplikasi (PWA) + tombol tutup */
(function () {
  'use strict';
  const K = 'gh2_install_dismissed_v1', HARI_SEMBUNYI = 7;
  const $ = id => document.getElementById(id);
  let deferred = null;

  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const ios = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const ditutup = () => { try { return Date.now() - Number(localStorage.getItem(K) || 0) < HARI_SEMBUNYI * 864e5; } catch (e) { return false; } };

  function tampil(mode) {
    const bar = $('install-bar'); if (!bar || standalone()) return;
    $('ib-text').innerHTML = mode === 'ios'
      ? '<b>Pasang di layar utama</b>Ketuk ikon Bagikan, lalu pilih “Tambah ke Layar Utama”.'
      : '<b>Pasang aplikasi Grower GH 2</b>Buka lebih cepat dari layar utama dan tetap bisa dipakai saat sinyal lemah.';
    $('ib-go').hidden = mode === 'ios';
    bar.hidden = false;
  }
  function sembunyi() { const bar = $('install-bar'); if (bar) bar.hidden = true; }
  function menu() {
    const b = $('btn-install'); if (!b) return;
    b.hidden = standalone() || !(deferred || ios());
  }

  async function pasang() {
    if (deferred) {
      deferred.prompt();
      try { await deferred.userChoice; } catch (e) { /* abaikan */ }
      deferred = null; sembunyi(); menu();
    } else if (ios()) { tampil('ios'); }
  }

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); deferred = e; menu();
    if (!standalone() && !ditutup()) tampil('android');
  });
  window.addEventListener('appinstalled', () => { deferred = null; sembunyi(); menu(); });

  document.addEventListener('DOMContentLoaded', () => {
    $('ib-go').addEventListener('click', pasang);
    $('ib-x').addEventListener('click', () => { try { localStorage.setItem(K, String(Date.now())); } catch (e) { /* abaikan */ } sembunyi(); });
    const mb = $('btn-install');
    if (mb) mb.addEventListener('click', () => { $('settings-sheet').classList.remove('show'); pasang(); });
    menu();
    if (ios() && !standalone() && !ditutup()) setTimeout(() => tampil('ios'), 2500);
  });
})();
