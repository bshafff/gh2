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
  SPREADSHEET_ID: '1ROMNs2j7OXLUCm_IL9PVXuywRP3a0DpX6hM0WSKav5w',
  SHEET_GID: 241179892,            // gid tab respon (angka setelah gid= di URL sheet)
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
