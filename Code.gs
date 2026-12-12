/**
 * Apps Script - Form Kegiatan Grower GH 2 (PWA)
 * Menambah 1 baris ke spreadsheet "Respon Kegiatan Grower GH 2" dengan urutan kolom yang sama seperti Google Form.
 *
 * Deploy: Deploy > New deployment > Web app
 *   Execute as: Me   |   Who has access: Anyone
 * Salin URL /exec ke config.js (SCRIPT_URL).
 * Set zona waktu: Project Settings > Time zone = (GMT+07:00) Jakarta.
 */
const CFG = {
  SPREADSHEET_ID: '1nogjF_Y8gvZfxktbj4XZkhCZ5Kge7NHUIhCKAHn-AR8',
  SHEET_GID: 0,                    // gid tab respon (angka setelah gid= di URL sheet)
  API_KEY: 'AWB_GH2_2026',         // harus sama dengan config.js
  IDS_SHEET: '_PWA_IDS',           // tab tersembunyi untuk mencegah data ganda saat kirim ulang
  LOCK_MS: 30000
};

// Judul kolom (baris 1) - urutan sama dengan KEYS
const HEADERS = ['Timestamp', 'Email Address', 'Tanggal', 'Nama Lengkap',
  'General Pruning (row)', 'Pruning Daun (row)', 'Pruning Sulur (row)', 'Pruning Tunas Air (row)', 'Pruning Cupat (row)', 'Seleksi Bunga dan Buah (row)', 'Panen (row)',
  'Foliar - Bay', 'Foliar - Nama Bahan 1', 'Foliar - Dosis 1', 'Foliar - Nama Bahan 2', 'Foliar - Dosis 2', 'Foliar - Air (L)',
  'Pestisida - Bay', 'Pestisida - Nama Bahan 1', 'Pestisida - Dosis 1', 'Pestisida - Nama Bahan 2', 'Pestisida - Dosis 2', 'Pestisida - Air (L)',
  'Kegiatan Lain-lain', 'Kendala'];

function setHeader_(sh) {
  sh.getRange(1, 1, 1, HEADERS.length).setNumberFormat('@').setValues([HEADERS])
    .setFontWeight('bold').setBackground('#e8f0e0').setWrap(true).setVerticalAlignment('middle');
  sh.setFrozenRows(1);
}
// Kalau baris 1 masih berisi data (tanggal/timestamp), sisipkan baris judul di atasnya.
// Kalau baris 1 sudah teks judul (mis. "Timestamp"), dibiarkan.
function ensureHeader_(sh) {
  if (sh.getLastRow() === 0) { setHeader_(sh); return; }
  const a1 = sh.getRange(1, 1).getValue();
  const s = String(a1 instanceof Date ? '' : a1).trim();
  if (a1 instanceof Date || /^\d{1,2}\/\d{1,2}\/\d{4}/.test(s)) { sh.insertRowBefore(1); setHeader_(sh); }
}
// Bisa dijalankan manual dari editor Apps Script (pilih pasangHeader > Run)
function pasangHeader() { ensureHeader_(sheet_().sh); }

function doGet() { return out_({ ok: true, message: 'Form Grower GH 2 aktif' }); }

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(CFG.LOCK_MS);
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.key !== CFG.API_KEY) return out_({ ok: false, error: 'Unauthorized' });
    ensureHeader_(sheet_().sh);
    if (body.action === 'list') return out_(list_());
    if (body.action === 'update') return out_(update_(body));
    if (body.action === 'import') return out_(import_(body.rows || []));
    if (body.action !== 'append' || !body.entry) return out_({ ok: false, error: 'Permintaan tidak dikenal' });
    const en = body.entry;
    const bad = check_(en);
    if (bad) return out_({ ok: false, error: bad });

    const ss = SpreadsheetApp.openById(CFG.SPREADSHEET_ID);
    const sh = ss.getSheets().filter(function (s) { return s.getSheetId() === CFG.SHEET_GID; })[0];
    if (!sh) return out_({ ok: false, error: 'Tab respon tidak ditemukan (cek SHEET_GID)' });

    let ids = ss.getSheetByName(CFG.IDS_SHEET);
    if (!ids) { ids = ss.insertSheet(CFG.IDS_SHEET); ids.hideSheet(); }
    if (ids.getLastRow() > 0 && ids.createTextFinder(String(en.id)).matchEntireCell(true).findNext()) {
      return out_({ ok: true, duplicate: true });
    }

    const now = new Date();
    const row = buildRow_(en, now);
    const r = sh.getLastRow() + 1;
    const rng = sh.getRange(r, 1, 1, row.length);
    // kolom teks dipaksa teks supaya "1-11" tidak berubah jadi tanggal
    [12, 13, 14, 15, 16, 18, 19, 20, 21, 22, 24, 25].forEach(function (c) { sh.getRange(r, c).setNumberFormat('@'); });
    rng.setValues([row]);
    sh.getRange(r, 1).setNumberFormat('dd/MM/yyyy HH:mm:ss');
    sh.getRange(r, 3).setNumberFormat('dd/MM/yyyy');
    ids.appendRow([String(en.id), now]);
    return out_({ ok: true });
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) { /* abaikan */ }
  }
}

function check_(en) {
  if (!en.id) return 'ID kosong';
  if (!en.nama) return 'Nama kosong';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(en.tanggal || ''))) return 'Tanggal tidak valid';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(en.email || ''))) return 'Email tidak valid';
  return '';
}

// ===== RIWAYAT, EDIT, IMPOR =====
const KEYS = ['ts','email','tanggal','nama','gen','daun','sulur','tunas','cupat','seleksi','panen',
  'fo_bay','fo_b1','fo_d1','fo_b2','fo_d2','fo_air','pe_bay','pe_b1','pe_d1','pe_b2','pe_d2','pe_air','lain','kendala'];
const TEXT_COLS = [12, 13, 14, 15, 16, 18, 19, 20, 21, 22, 24, 25];

function sheet_() {
  const ss = SpreadsheetApp.openById(CFG.SPREADSHEET_ID);
  const sh = ss.getSheets().filter(function (s) { return s.getSheetId() === CFG.SHEET_GID; })[0];
  if (!sh) throw new Error('Tab respon tidak ditemukan (cek SHEET_GID)');
  return { sh: sh, tz: ss.getSpreadsheetTimeZone() };
}
// Nilai sel -> teks seragam (tanggal: yyyy-MM-dd, timestamp: dd/MM/yyyy HH:mm:ss)
function cell_(v, i, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, i === 2 ? 'yyyy-MM-dd' : 'dd/MM/yyyy HH:mm:ss');
  let s = String(v === null || v === undefined ? '' : v).trim();
  if (i === 2) { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); if (m) s = m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); }
  return s;
}
function read_() {
  const x = sheet_(), last = x.sh.getLastRow();
  if (last < 2) return [];
  return x.sh.getRange(2, 1, last - 1, KEYS.length).getValues().map(function (r, n) {
    const o = { row: n + 2 };
    r.forEach(function (v, i) { o[KEYS[i]] = cell_(v, i, x.tz); });
    return o;
  }).filter(function (o) { return o.nama; });
}
function list_() { return { ok: true, rows: read_() }; }

function write_(sh, r, rows) {
  TEXT_COLS.forEach(function (c) { sh.getRange(r, c, rows.length, 1).setNumberFormat('@'); });
  sh.getRange(r, 1, rows.length, rows[0].length).setValues(rows);
  sh.getRange(r, 1, rows.length, 1).setNumberFormat('dd/MM/yyyy HH:mm:ss');
  sh.getRange(r, 3, rows.length, 1).setNumberFormat('dd/MM/yyyy');
}

function update_(body) {
  const en = body.entry || {}, bad = check_(en);
  if (bad) return { ok: false, error: bad };
  const x = sheet_(), r = Number(body.row);
  if (!(r >= 2 && r <= x.sh.getLastRow())) return { ok: false, error: 'Baris tidak ditemukan' };
  const lama = x.sh.getRange(r, 1, 1, 4).getValues()[0];
  // pastikan baris belum bergeser (sheet disortir / baris dihapus)
  if (cell_(lama[0], 0, x.tz) !== body.ts || cell_(lama[3], 3, x.tz) !== body.nama) return { ok: false, error: 'Data di Sheet sudah berubah. Muat ulang riwayat.' };
  const row = buildRow_(en, lama[0]);
  write_(x.sh, r, [row]);
  return { ok: true };
}

// rows: array baris 25 kolom (teks) sesuai template Google Form
function import_(rows) {
  const x = sheet_(), ada = {};
  read_().forEach(function (o) { ada[o.ts + '|' + o.nama.toLowerCase()] = true; });
  const baru = [];
  let dilewati = 0;
  rows.forEach(function (a) {
    const en = {};
    KEYS.forEach(function (k, i) { en[k] = String(a[i] || '').trim(); });
    en.tanggal = cell_(en.tanggal, 2, x.tz);
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?/.exec(en.ts);
    if (!m || !en.nama || !/^\d{4}-\d{2}-\d{2}$/.test(en.tanggal)) { dilewati++; return; }
    const ts = new Date(+m[3], m[2] - 1, +m[1], +m[4], +m[5], +(m[6] || 0));
    const key = Utilities.formatDate(ts, Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm:ss') + '|' + en.nama.toLowerCase();
    if (ada[key]) { dilewati++; return; }
    ada[key] = true;
    ['gen', 'daun', 'sulur', 'tunas', 'cupat', 'seleksi', 'panen', 'fo_air', 'pe_air'].forEach(function (k) { en[k] = en[k].replace(',', '.'); });
    const row = buildRow_(en, ts);
    // angka yang tidak terbaca (mis. "300 L") disimpan apa adanya
    KEYS.forEach(function (k, i) { if (row[i] === '' && en[k]) row[i] = en[k]; });
    baru.push(row);
  });
  if (baru.length) write_(x.sh, x.sh.getLastRow() + 1, baru);
  return { ok: true, added: baru.length, skipped: dilewati };
}

// Urutan kolom = urutan kolom Google Form (25 kolom)
function buildRow_(en, now) {
  const p = String(en.tanggal).split('-');
  const tgl = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  const n = function (v) { return (v === '' || v === null || v === undefined || isNaN(Number(v))) ? '' : Number(v); };
  // kolom teks sudah diformat teks ('@') sebelum ditulis, jadi isian berawalan = tidak dibaca sebagai rumus
  const t = function (v) { return (v === null || v === undefined) ? '' : String(v).trim(); };
  return [
    now, t(en.email), tgl, t(en.nama),
    n(en.gen), n(en.daun), n(en.sulur), n(en.tunas), n(en.cupat), n(en.seleksi), n(en.panen),
    t(en.fo_bay), t(en.fo_b1), t(en.fo_d1), t(en.fo_b2), t(en.fo_d2), n(en.fo_air),
    t(en.pe_bay), t(en.pe_b1), t(en.pe_d1), t(en.pe_b2), t(en.pe_d2), n(en.pe_air),
    t(en.lain), t(en.kendala)
  ];
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
