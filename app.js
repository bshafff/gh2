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

  let sending = false, dirty = false;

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

  // ---------- baca & validasi form ----------
  // '' = kosong, angka = valid, NaN = tidak valid. Terima 3,5 | 3.5 | ½ | 1/2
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

  // return null kalau valid, atau { msg, focus }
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
    const tm = setTimeout(() => ctl.abort(), 30000);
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
        if (r && r.ok) { item.status = 'sent'; item.err = ''; okCount++; }
        else { item.status = 'error'; item.err = (r && r.error) || 'Ditolak server'; failMsg = item.err; }
      } catch (e) {
        item.err = 'Tidak ada koneksi'; failMsg = failMsg || 'Tidak ada koneksi, data tersimpan dan akan dikirim ulang';
        break; // koneksi putus: berhenti, coba lagi nanti
      }
    }
    // todo berisi referensi ke objek di hist, jadi cukup simpan hist
    setHist(hist);
    sending = false; refreshUi();
    if (okCount && !failMsg) toast('Terkirim ke Sheet (' + okCount + ')');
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
    else if (pending) { banner.hidden = false; banner.textContent = pending + ' data belum terkirim. Akan dicoba lagi saat ada internet.'; }
    else { banner.hidden = true; }
    btn.hidden = !pending || !CFG.SCRIPT_URL;
    const box = $('gh2-hist');
    const rows = hist.slice(0, 10);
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
    hist.unshift({ entry: e, status: 'pending', at: Date.now(), err: '' });
    setHist(hist);
    clearActivity(); $('f-tgl').value = todayLocal();
    refreshUi();
    toast(CFG.SCRIPT_URL ? 'Mengirim...' : 'Tersimpan di HP (belum tersambung ke Sheet)');
    await flush();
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
    const last = load(K_NAMA, '');
    if (last && (CFG.NAMA || []).indexOf(last) > -1) { sel.value = last; onNamaChange(); }
    sel.addEventListener('change', onNamaChange);
    $('t-foliar').addEventListener('change', toggleSections);
    $('t-pest').addEventListener('change', toggleSections);
    $('btn-kirim').addEventListener('click', onKirim);
    $('btn-reset').addEventListener('click', onReset);
    $('btn-resend').addEventListener('click', () => flush(true));
    window.addEventListener('online', () => flush());
    refreshUi(); flush();
    dirty = false;
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(err => console.warn('SW gagal:', err));
  }
  window.GH2 = { readForm, validate, flush, getHist, init };
  document.addEventListener('DOMContentLoaded', init);
})();
