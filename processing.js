/**
 * processing.js — Modul Data Processing untuk PWA GH 2
 * Mengambil data panen/reject/kirim/diterima (GH 2) dari Apps Script Processing
 * dan menampilkannya dengan ringkasan KPI, grafik tren, dan tabel detail.
 *
 * Data disimpan di localStorage (gh2_proc_cache_v1) supaya tetap bisa dilihat offline.
 */
(function () {
  'use strict';

  const CFG = window.GH2_CONFIG || {};
  const CACHE_KEY = 'gh2_proc_cache_v2';
  const CACHE_TS_KEY = 'gh2_proc_ts_v2';
  const CACHE_TTL = 5 * 60 * 1000; // 5 menit

  // Chart instances (agar bisa destroy saat re-render)
  let chartPanen = null, chartReject = null;

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtTgl = iso => String(iso || '').split('-').reverse().join('/');
  const kg = n => (Number(n) || 0).toFixed(2) + ' Kg';
  const pct = (a, b) => (b > 0 ? (a / b * 100).toFixed(1) + '%' : '-');

  function loadCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || null; } catch (e) { return null; }
  }
  function saveCache(data) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(data));
      localStorage.setItem(CACHE_TS_KEY, String(Date.now()));
    } catch (e) { /* abaikan */ }
  }
  function cacheAge() {
    const ts = Number(localStorage.getItem(CACHE_TS_KEY) || 0);
    return Date.now() - ts;
  }

  // ===== JSONP (sama seperti pola di core.js Processing) =====
  function jsonpRequest(params, timeoutMs) {
    timeoutMs = timeoutMs || 45000;
    return new Promise(function (resolve, reject) {
      if (!CFG.PROCESSING_URL || CFG.PROCESSING_URL.indexOf('/exec') < 0) {
        reject(new Error('URL Processing belum diisi.'));
        return;
      }
      const cb = 'gh2proc_' + Date.now() + '_' + Math.random().toString(36).slice(2);
      const script = document.createElement('script');
      let timer;
      const cleanup = function () { clearTimeout(timer); delete window[cb]; script.remove(); };
      window[cb] = function (data) { cleanup(); resolve(data); };
      script.onload = function () { setTimeout(function () { if (window[cb]) { cleanup(); reject(new Error('Server Processing tidak membalas format GH 2 (cek action pullGh2 di Code.gs Processing).')); } }, 0); };
      script.onerror = function () { cleanup(); reject(new Error('Gagal menghubungi server Processing.')); };
      const query = new URLSearchParams(Object.assign({}, params, { callback: cb, key: CFG.PROCESSING_API_KEY })).toString();
      script.src = CFG.PROCESSING_URL + (CFG.PROCESSING_URL.includes('?') ? '&' : '?') + query;
      timer = setTimeout(function () { cleanup(); reject(new Error('Timeout.')); }, timeoutMs);
      document.body.appendChild(script);
    });
  }

  async function fetchProcessing(force) {
    const statusEl = $('proc-status');
    const btn = $('btn-refresh-proc');

    // Pakai cache kalau masih segar dan tidak dipaksa refresh
    if (!force && cacheAge() < CACHE_TTL) {
      const cached = loadCache();
      if (cached) {
        renderAll(cached);
        if (statusEl) { statusEl.textContent = '✓ Data tersimpan (tekan Refresh untuk terbaru)'; statusEl.className = 'proc-status ok'; }
        return;
      }
    }

    if (btn) { btn.disabled = true; btn.textContent = '⟳ Memuat...'; }
    if (statusEl) { statusEl.textContent = 'Menyambung ke Processing...'; statusEl.className = 'proc-status syncing'; }

    try {
      const res = await jsonpRequest({ action: 'pullGh2' }, 60000);
      if (!res || !res.ok) throw new Error((res && res.error) || 'Server menolak.');
      saveCache(res.data);
      renderAll(res.data);
      if (statusEl) {
        const t = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
        statusEl.textContent = '✓ Tersinkron — ' + t;
        statusEl.className = 'proc-status ok';
      }
    } catch (err) {
      // Kalau gagal, tetap tampilkan cache lama kalau ada
      const cached = loadCache();
      if (cached) {
        renderAll(cached);
        if (statusEl) { statusEl.textContent = '⚠ Offline — menampilkan data terakhir'; statusEl.className = 'proc-status warn'; }
      } else {
        if (statusEl) { statusEl.textContent = '✗ ' + err.message; statusEl.className = 'proc-status err'; }
        const box = $('proc-content');
        if (box) box.innerHTML = '<p class="gh2-hint">Gagal memuat data. Periksa koneksi lalu tekan Refresh.</p>';
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Refresh'; }
    }
  }

  // ===== HITUNG (rumus sama dengan PWA Processing) =====
  const num = v => Number(v) || 0;
  const fmt = (v, d) => num(v).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
  const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const blnNama = ym => BLN[Number(ym.slice(5, 7)) - 1] + ' ' + ym.slice(0, 4);
  const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const sel = { bulan: null, unit: 'minggu', batas: 'bulan', data: 'both', rUnit: 'hari', rMetric: 'pct', rScope: 'gabungan', rTypes: ['total'] };
  const RJ_URUT = ['poli', 'crack', 'hpt', 'bruise', 'overripe', 'kuning', 'frozen', 'albino'];
  const RJ_LABEL = { poli: 'Polinasi', crack: 'Cracking', hpt: 'HPT', bruise: 'Bruise', overripe: 'Overripe', kuning: 'Buah Kuning', frozen: 'Frozen', albino: 'Albino' };
  const RJ_WARNA = ['#dc2626', '#2563eb', '#d4a017', '#65a30d'];
  let last = null;

  const vals = r => ({
    p: [num(r.p_hatsu), num(r.p_gradea), num(r.p_gradeb), num(r.rk_crack) + num(r.rk_poli) + num(r.rk_hpt)],
    k: [num(r.k_hatsu), num(r.k_a11), num(r.k_a15), num(r.k_frozen) + num(r.k_rfresh)]
  });
  const total = a => a.reduce((x, y) => x + y, 0);

  // jumlah tanaman yang berlaku pada tanggal tsb
  function popAt(list, tgl) {
    if (!list.length) return 0;
    let v = null;
    list.forEach(x => { if (x.tgl <= tgl) v = num(x.jumlah); });
    return v !== null ? v : num(list[0].jumlah);
  }
  function produktivitas(rows, pop) {
    let panen = 0, layak = 0, sum = 0, hari = 0;
    rows.forEach(r => {
      const p = vals(r).p;
      panen += total(p); layak += total(p.slice(0, 3));
      if (total(p) > 0) { sum += popAt(pop, r.tgl); hari++; }
    });
    const n = hari ? sum / hari : 0;
    return { panen, layak, pop: n, gpt: n ? panen * 1000 / n : 0, gptLayak: n ? layak * 1000 / n : 0 };
  }

  // kunci minggu: hari Senin; kalau dipotong bulan, tidak melewati tanggal 1
  function periodOf(tgl, unit) {
    unit = unit || sel.unit;
    if (unit === 'bulan') return { key: tgl.slice(0, 7), label: blnNama(tgl.slice(0, 7)) };
    const d = new Date(tgl + 'T00:00:00');
    if (unit === 'hari') return { key: tgl, label: HARI[d.getDay()] + ' ' + Number(tgl.slice(8)) + ' ' + BLN[Number(tgl.slice(5, 7)) - 1] };
    const a = new Date(d); a.setDate(d.getDate() - (d.getDay() + 6) % 7);
    const z = new Date(a); z.setDate(a.getDate() + (sel.batas === 'bulan' ? 6 : 5));
    let s = iso(a), e = iso(z);
    if (sel.batas === 'bulan') {
      const awal = tgl.slice(0, 7) + '-01', akhir = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
      if (s < awal) s = awal;
      if (e > akhir) e = akhir;
    }
    return { key: s, label: Number(s.slice(8)) + ' ' + BLN[Number(s.slice(5, 7)) - 1] + ' – ' + Number(e.slice(8)) + ' ' + BLN[Number(e.slice(5, 7)) - 1] };
  }

  // ===== RENDER =====
  const select = (id, label, opts, val) => '<div class="input-group"><label for="' + id + '">' + label + '</label><select id="' + id + '">' +
    opts.map(o => '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></div>';
  const tabel = (head, rows) => '<div class="proc-table-wrap"><table><thead><tr>' + head.map((h, i) => '<th' + (i ? ' class="text-right"' : '') + '>' + h + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map((c, i) => '<td' + (i ? ' class="text-right"' : '') + '>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';

  function renderAll(data) {
    last = data;
    const box = $('proc-content');
    const rows = ((data && data.panen) || []).filter(r => r.tgl).sort((a, b) => a.tgl.localeCompare(b.tgl));
    if (chartPanen) { chartPanen.destroy(); chartPanen = null; }
    if (chartReject) { chartReject.destroy(); chartReject = null; }
    if (!rows.length) { box.innerHTML = '<p class="gh2-hint">Belum ada data panen GH 2.</p>'; return; }
    const pop = ((data.populasi) || []).filter(x => x.tgl).sort((a, b) => a.tgl.localeCompare(b.tgl));
    const months = [...new Set(rows.map(r => r.tgl.slice(0, 7)))].reverse();
    if (!sel.bulan || (sel.bulan !== 'all' && months.indexOf(sel.bulan) < 0)) sel.bulan = months[0];
    const dipilih = sel.bulan === 'all' ? rows : rows.filter(r => r.tgl.startsWith(sel.bulan));

    const now = produktivitas(dipilih, pop), akum = produktivitas(rows, pop);
    const g = v => (pop.length ? fmt(v, 1) : '-');
    let html = select('f-bulan', 'Bulan', months.map(m => [m, blnNama(m)]).concat([['all', 'Semua bulan']]), sel.bulan) +
      '<h3 class="proc-h">Produktivitas per Tanaman</h3>' +
      tabel(['', 'GH 2'], [
        ['Panen total (kg)', fmt(now.panen, 2)],
        ['Layak jual: Hatsu + A + B (kg)', fmt(now.layak, 2)],
        ['Jumlah tanaman (rata-rata)', pop.length ? fmt(now.pop, 0) : '-'],
        ['<b>Produktivitas (gram/tanaman)</b>', '<b>' + g(now.gpt) + '</b>'],
        ['Akumulasi seluruh periode (gram/tanaman)', g(akum.gpt)],
        ['Layak jual, akumulasi (gram/tanaman)', g(akum.gptLayak)]
      ]) +
      (pop.length ? '' : '<p class="gh2-hint">Jumlah tanaman GH 2 belum terbaca dari Processing.</p>') +
      '<h3 class="proc-h">Persebaran Panen &amp; Kirim</h3><div class="row-2">' +
      select('f-unit', 'Tampilan', [['hari', 'Per hari'], ['minggu', 'Per minggu'], ['bulan', 'Per bulan']], sel.unit) +
      select('f-data', 'Data', [['both', 'Panen vs Kirim'], ['p', 'Panen'], ['k', 'Kirim']], sel.data) + '</div>' +
      (sel.unit === 'minggu' ? select('f-batas', 'Batas minggu', [['bulan', 'Dipotong tanggal bulan'], ['senin', 'Senin–Sabtu']], sel.batas) : '');

    // Per bulan selalu menampilkan semua bulan
    const per = new Map();
    (sel.unit === 'bulan' ? rows : dipilih).forEach(r => {
      const pr = periodOf(r.tgl), v = vals(r);
      if (!per.has(pr.key)) per.set(pr.key, { label: pr.label, p: [0, 0, 0, 0], k: [0, 0, 0, 0], rows: [] });
      const t = per.get(pr.key);
      t.rows.push(r);
      v.p.forEach((x, i) => { t.p[i] += x; t.k[i] += v.k[i]; });
    });
    const list = [...per.keys()].sort().map(k => per.get(k));
    const kinds = sel.data === 'both' ? ['p', 'k'] : [sel.data];
    const sum = { p: [0, 0, 0, 0], k: [0, 0, 0, 0] };
    list.forEach(t => kinds.forEach(j => t[j].forEach((x, i) => { sum[j][i] += x; })));
    const cell = (t, i) => kinds.map(j => '<div class="v-' + j + '">' + fmt(i < 4 ? t[j][i] : total(t[j]), 1) + '</div>').join('');
    const usedRows = [].concat.apply([], list.map(t => t.rows));
    const baris = (label, t, rws) => {
      const tp = total(t.p), pr = produktivitas(rws || t.rows, pop);
      return [label].concat([0, 1, 2, 3, 4].map(i => cell(t, i)), [kinds.indexOf('p') < 0 ? '-' : pct(t.p[3], tp), pop.length && kinds.indexOf('p') >= 0 ? fmt(pr.gpt, 1) : '-']);
    };
    html += (sel.unit === 'hari' ? '<div class="rj-scroll"><div class="chart-container" style="min-width:' + Math.max(300, list.length * 30) + 'px"><canvas id="chart-sebar"></canvas></div></div>' : '<div class="chart-container"><canvas id="chart-sebar"></canvas></div>') +
      (sel.data === 'both' ? '<p class="gh2-hint proc-note">Tiap sel: atas = panen, bawah (biru) = kirim. Satuan kg.</p>' : '<p class="gh2-hint proc-note">Satuan kg.</p>') +
      '<p class="gh2-hint proc-note">Kolom Reject dan Rej % = reject kebun dibanding total panen. g/tan = gram panen per tanaman pada periode itu.</p>' +
      tabel(['Periode', 'Hatsu', 'A', 'B', 'Reject', 'Total', 'Rej %', 'g/tan'], list.map(t => baris(t.label, t)).concat([baris('<b>Total</b>', sum, usedRows)]));


    // ===== Tren Reject =====
    // rk_* = reject kebun, rp_* = reject prosesing (dari Code.gs Processing)
    const pre = sel.rScope === 'kebun' ? ['rk_'] : sel.rScope === 'prosesing' ? ['rp_'] : ['rk_', 'rp_'];
    const sufSet = new Set();
    rows.forEach(r => Object.keys(r).forEach(k => pre.forEach(p => { if (k.indexOf(p) === 0) sufSet.add(k.slice(p.length)); })));
    const sufs = [...sufSet].sort((x, y) => {
      const ix = RJ_URUT.indexOf(x), iy = RJ_URUT.indexOf(y);
      return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy) || x.localeCompare(y);
    });
    const sumSuf = (r, sf) => pre.reduce((t, p) => t + num(r[p + sf]), 0);
    const tersedia = [['total', 'Total Keseluruhan']].concat(sufs.filter(sf => rows.some(r => sumSuf(r, sf) > 0))
      .map(sf => [sf, RJ_LABEL[sf] || sf.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())]));
    sel.rTypes = sel.rTypes.filter(k => tersedia.some(t => t[0] === k));
    if (!sel.rTypes.length) sel.rTypes = ['total'];
    const rv = (r, k) => (k === 'total' ? sufs.reduce((t, sf) => t + sumSuf(r, sf), 0) : sumSuf(r, k));
    const rPer = new Map();
    (sel.rUnit === 'bulan' ? rows : dipilih).forEach(r => {
      const pr = periodOf(r.tgl, sel.rUnit);
      if (!rPer.has(pr.key)) rPer.set(pr.key, { label: pr.label, panen: 0, kg: {} });
      const t = rPer.get(pr.key);
      t.panen += total(vals(r).p);
      tersedia.forEach(j => { t.kg[j[0]] = (t.kg[j[0]] || 0) + rv(r, j[0]); });
    });
    const rList = [...rPer.keys()].sort().map(k => rPer.get(k));
    html += '<h3 class="proc-h">Tren Reject</h3>' +
      select('f-rscope', 'Data reject', [['gabungan', 'Gabungan (kebun + prosesing)'], ['kebun', 'Reject kebun saja'], ['prosesing', 'Reject prosesing saja']], sel.rScope) + '<div class="row-2">' +
      select('f-runit', 'Tampilan', [['hari', 'Per hari'], ['minggu', 'Per minggu'], ['bulan', 'Per bulan']], sel.rUnit) +
      select('f-rmetric', 'Satuan', [['pct', 'Persen dari panen (%)'], ['kg', 'Kilogram (kg)']], sel.rMetric) + '</div>' +
      '<p class="gh2-hint" id="rj-hint">Pilih jenis reject (maksimal 4 agar grafik tidak berantakan).</p><div class="gh2-toggles">' +
      tersedia.map(j => '<label class="gh2-toggle"><input type="checkbox" data-rj="' + j[0] + '"' + (sel.rTypes.indexOf(j[0]) >= 0 ? ' checked' : '') + '> ' + esc(j[1]) + '</label>').join('') + '</div>' +
      '<div class="rj-scroll"><div class="chart-container" style="margin-top:.8rem;min-width:' + Math.max(300, rList.length * (sel.rUnit === 'hari' ? 30 : 60)) + 'px"><canvas id="chart-rj"></canvas></div></div>' +
      '<p class="gh2-hint proc-note">Hari tanpa panen tidak digambar. Sentuh titik di grafik untuk melihat kg dan %.</p>';

    const hy = (data.hyoshii || []).filter(h => sel.bulan === 'all' || String(h.tgl).startsWith(sel.bulan));
    const terima = hy.reduce((s, h) => s + num(h.hk_hatsu) + num(h.hk_a11) + num(h.hk_a15) + num(h.hk_reject), 0);
    html += '<p class="gh2-hint proc-note">Diterima Hyoshii (estimasi), ' + (sel.bulan === 'all' ? 'semua bulan' : blnNama(sel.bulan)) + ': <b>' + fmt(terima, 1) + ' kg</b></p>';
    box.innerHTML = html;

    [['f-bulan', 'bulan'], ['f-unit', 'unit'], ['f-data', 'data'], ['f-batas', 'batas'], ['f-runit', 'rUnit'], ['f-rmetric', 'rMetric'], ['f-rscope', 'rScope']].forEach(f => {
      const el = $(f[0]);
      if (el) el.addEventListener('change', () => { sel[f[1]] = el.value; if (f[1] === 'rScope') sel.rTypes = ['total']; renderAll(last); });
    });

    box.querySelectorAll('[data-rj]').forEach(el => el.addEventListener('change', () => {
      const k = el.dataset.rj, i = sel.rTypes.indexOf(k);
      if (el.checked) {
        if (sel.rTypes.length >= 4) { el.checked = false; $('rj-hint').textContent = 'Maksimal 4 jenis. Hilangkan centang yang lain dulu.'; return; }
        sel.rTypes.push(k);
      } else if (i >= 0) {
        if (sel.rTypes.length === 1) { el.checked = true; return; }
        sel.rTypes.splice(i, 1);
      }
      renderAll(last);
    }));

    if (window.Chart && $('chart-rj')) {
      const persen = sel.rMetric === 'pct';
      chartReject = new Chart($('chart-rj'), {
        type: 'line',
        data: {
          labels: rList.map(t => t.label),
          datasets: sel.rTypes.map((k, n) => {
            const kgs = rList.map(t => t.panen > 0 ? +t.kg[k].toFixed(2) : null);
            const pcs = rList.map(t => t.panen > 0 ? +(t.kg[k] / t.panen * 100).toFixed(1) : null);
            return { label: (tersedia.find(t => t[0] === k) || [k, k])[1], data: persen ? pcs : kgs, kg: kgs, pct: pcs, borderColor: RJ_WARNA[n], backgroundColor: RJ_WARNA[n], borderWidth: 2, tension: .25, pointRadius: rList.length > 40 ? 2 : 3.5, spanGaps: true };
          })
        },
        options: {
          responsive: true, maintainAspectRatio: false, interaction: { mode: 'nearest', intersect: false },
          scales: { y: { beginAtZero: true, ticks: { callback: v => v + (persen ? '%' : ' kg') } }, x: { ticks: { maxRotation: 60, autoSkip: rList.length > 31 } } },
          plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } },
            tooltip: { callbacks: { label: c => c.dataset.label + ': ' + c.dataset.pct[c.dataIndex] + '% · ' + c.dataset.kg[c.dataIndex] + ' kg' } } }
        }
      });
    }

    if (window.Chart) {
      const warna = ['#2d5016', '#65a30d', '#d4a017', '#dc2626'], nama = ['Hatsuhana', 'Grade A', 'Grade B', 'Reject'];
      const sets = [];
      kinds.forEach(j => nama.forEach((n, i) => sets.push({ label: n, stack: j, backgroundColor: warna[i] + (j === 'k' && kinds.length > 1 ? '99' : ''), data: list.map(t => +t[j][i].toFixed(2)) })));
      chartPanen = new Chart($('chart-sebar'), {
        type: 'bar', data: { labels: list.map(t => t.label), datasets: sets },
        options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } },
          plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, filter: it => it.datasetIndex < 4 } } } }
      });
    }
  }

  // ===== INIT =====
  function init() {
    const btn = $('btn-refresh-proc');
    if (btn) btn.addEventListener('click', function () { fetchProcessing(true); });

    // Auto-fetch saat pertama kali (pakai cache kalau masih segar)
    fetchProcessing(false);

    // Refresh otomatis setiap 10 menit kalau online
    setInterval(function () {
      if (navigator.onLine) fetchProcessing(false);
    }, 10 * 60 * 1000);

    // Refresh saat kembali online
    window.addEventListener('online', function () { fetchProcessing(false); });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
