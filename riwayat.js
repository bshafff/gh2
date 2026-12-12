/* Riwayat dari spreadsheet, edit, dan impor */
(function () {
  'use strict';
  const CFG = window.GH2_CONFIG || {};
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NUM = { gen: 'n-gen', daun: 'n-daun', sulur: 'n-sulur', tunas: 'n-tunas', cupat: 'n-cupat', seleksi: 'n-seleksi', panen: 'n-panen' };
  const SEC = ['bay', 'b1', 'd1', 'b2', 'd2', 'air'];
  const PER = 10;
  let rows = [], page = 0, editing = null, busy = false;

  async function api(body) {
    const res = await fetch(CFG.SCRIPT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ key: CFG.API_KEY }, body)) });
    const r = await res.json();
    if (!r.ok) throw new Error(r.error === 'Permintaan tidak dikenal' ? 'Code.gs GH 2 belum di-deploy versi baru' : r.error);
    return r;
  }

  async function load() {
    $('rw-status').textContent = 'Memuat...';
    try {
      rows = (await api({ action: 'list' })).rows.sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.row - a.row);
      render();
    } catch (e) { $('rw-status').textContent = 'Gagal memuat: ' + e.message; }
  }
  function render() {
    const nama = $('rw-nama').value, bln = $('rw-bulan').value;
    const f = rows.filter(r => (!nama || r.nama === nama) && (!bln || r.tanggal.startsWith(bln)));
    $('rw-status').textContent = f.length + ' data';
    const pages = Math.max(1, Math.ceil(f.length / PER));
    if (page >= pages) page = pages - 1;
    $('rw-list').innerHTML = f.slice(page * PER, (page + 1) * PER).map(r => {
      const p = Object.keys(NUM).filter(k => r[k]).map(k => NUM[k] && ({ gen: 'General', daun: 'Daun', sulur: 'Sulur', tunas: 'Tunas', cupat: 'Cupat', seleksi: 'Seleksi', panen: 'Panen' })[k] + ' ' + r[k]);
      if (r.fo_bay || r.fo_b1) p.push('Foliar');
      if (r.pe_bay || r.pe_b1) p.push('Pestisida');
      if (!p.length && r.lain) p.push(r.lain);
      return '<div class="gh2-hist-item"><div class="gh2-hist-main"><b>' + esc(r.tanggal.split('-').reverse().join('/') + ' · ' + r.nama) + '</b><span>' + esc(p.join(' · ') || '-') + '</span></div><button type="button" class="btn btn-sm" data-row="' + r.row + '">Edit</button></div>';
    }).join('');
    const pg = $('rw-pager');
    pg.hidden = pages <= 1;
    pg.innerHTML = '<button type="button" class="btn btn-sm" data-pg="-1"' + (page === 0 ? ' disabled' : '') + '>‹ Sebelumnya</button><span>Hal ' + (page + 1) + ' / ' + pages + '</span><button type="button" class="btn btn-sm" data-pg="1"' + (page >= pages - 1 ? ' disabled' : '') + '>Berikutnya ›</button>';
  }

  const tab = id => document.querySelector('[data-tab="' + id + '"]').click();
  function mode(on) {
    $('btn-kirim').hidden = $('btn-reset').hidden = on;
    $('btn-save-edit').hidden = $('btn-cancel-edit').hidden = !on;
  }
  function edit(r) {
    window.GH2.clear();
    editing = r;
    const sel = $('f-nama');
    if (![...sel.options].some(o => o.value === r.nama)) sel.add(new Option(r.nama, r.nama));
    sel.value = r.nama; $('f-tgl').value = r.tanggal; $('f-email').value = r.email;
    Object.keys(NUM).forEach(k => { $(NUM[k]).value = r[k]; });
    [['fo', 't-foliar'], ['pe', 't-pest']].forEach(s => {
      $(s[1]).checked = SEC.some(k => r[s[0] + '_' + k]);
      SEC.forEach(k => { $(s[0] + '-' + k).value = r[s[0] + '_' + k]; });
      $(s[1]).dispatchEvent(new Event('change'));
    });
    $('f-lain').value = r.lain; $('f-kendala').value = r.kendala;
    mode(true); tab('tab-isi');
  }
  function done() {
    editing = null; window.GH2.clear(); mode(false);
    $('f-nama').value = ''; $('f-email').value = '';
    const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    $('f-tgl').value = d.toISOString().slice(0, 10);
  }
  async function save() {
    if (busy || !editing) return;
    const e = window.GH2.readForm(), err = window.GH2.validate(e);
    if (err) { alert(err.msg); $(err.focus).focus(); return; }
    busy = true; $('btn-save-edit').textContent = 'Menyimpan...';
    try {
      await api({ action: 'update', row: editing.row, ts: editing.ts, nama: editing.nama, entry: e });
      done(); tab('tab-riwayat'); load(); alert('Perubahan tersimpan di Sheet.');
    } catch (x) { alert('Gagal menyimpan: ' + x.message); }
    busy = false; $('btn-save-edit').textContent = 'Simpan perubahan';
  }

  // CSV / TSV, mendukung sel bertanda kutip
  function parse(text) {
    const head = text.split('\n')[0];
    const d = head.includes('\t') ? '\t' : (head.split(';').length > head.split(',').length ? ';' : ',');
    const out = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c !== '"') cur += c; else if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else if (c === '"' && cur === '') q = true;
      else if (c === d) { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); out.push(row); row = []; cur = ''; }
      else if (c !== '\r') cur += c;
    }
    row.push(cur); out.push(row);
    return out.filter(r => /^\s*\d{1,2}\/\d{1,2}\/\d{4}\s/.test(r[0]));
  }
  async function impor() {
    const data = parse($('im-text').value);
    if (!data.length) { alert('Tidak ada baris yang terbaca. Kolom pertama harus Timestamp (dd/mm/yyyy jam).'); return; }
    if (!confirm('Impor ' + data.length + ' baris ke spreadsheet?')) return;
    $('im-go').disabled = true;
    try {
      const r = await api({ action: 'import', rows: data });
      alert(r.added + ' data ditambahkan, ' + r.skipped + ' dilewati.');
      $('im-text').value = ''; load();
    } catch (x) { alert('Gagal impor: ' + x.message); }
    $('im-go').disabled = false;
  }

  document.addEventListener('DOMContentLoaded', () => {
    (CFG.NAMA || []).forEach(n => $('rw-nama').add(new Option(n, n)));
    ['rw-nama', 'rw-bulan'].forEach(id => $(id).addEventListener('change', () => { page = 0; render(); }));
    $('rw-load').addEventListener('click', load);
    $('rw-pager').addEventListener('click', ev => {
      const b = ev.target.closest('[data-pg]');
      if (!b || b.disabled) return;
      page += Number(b.dataset.pg); render();
      $('rw-list').closest('.card').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('rw-list').addEventListener('click', ev => {
      const b = ev.target.closest('[data-row]');
      if (b) edit(rows.find(r => r.row === Number(b.dataset.row)));
    });
    document.querySelector('[data-tab="tab-riwayat"]').addEventListener('click', () => { if (!rows.length) load(); });
    $('btn-save-edit').addEventListener('click', save);
    $('btn-cancel-edit').addEventListener('click', () => { done(); tab('tab-riwayat'); });
    $('im-file').addEventListener('change', async ev => { const f = ev.target.files[0]; if (f) $('im-text').value = await f.text(); });
    $('im-go').addEventListener('click', impor);
  });
})();
