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
  const pct = (a, b) => (b > 0 ? (a / b * 100).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%' : '-');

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

    if (!navigator.onLine) {
      const c0 = loadCache();
      if (c0) { renderAll(c0); if (statusEl) { statusEl.textContent = '⚠ Offline, menampilkan data terakhir'; statusEl.className = 'proc-status warn'; } return; }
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
  const seg = (id, label, opts, val) => '<div class="pk-field"><div class="pk-label">' + label + '</div><div class="seg" data-seg="' + id + '">' +
    opts.map(o => '<button type="button" data-v="' + o[0] + '" class="' + (o[0] === val ? 'on' : '') + '">' + o[1] + '</button>').join('') + '</div></div>';
  const SEGMAP = { 'f-unit': 'unit', 'f-data': 'data', 'f-runit': 'rUnit', 'f-rmetric': 'rMetric' };
  const kpi = (label, val, sub, cls) => '<div class="pk-kpi ' + (cls || '') + '"><span>' + label + '</span><b>' + val + '</b><em>' + sub + '</em></div>';
  const ratioCls = r => (r >= 90 ? 'ok' : r >= 75 ? 'mid' : 'low');
  const TAB_PER = 10;
  let tabPage = 0;

  function renderAll(data) {
    last = data;
    const box = $('proc-content');
    const rows = ((data && data.panen) || []).filter(r => r.tgl).sort((a, b) => a.tgl.localeCompare(b.tgl));
    if (chartPanen) { chartPanen.destroy(); chartPanen = null; }
    if (chartReject) { chartReject.destroy(); chartReject = null; }
    if (!rows.length) { box.innerHTML = '<div class="card"><p class="gh2-hint" style="margin:0">Belum ada data panen GH 2.</p></div>'; return; }
    const pop = ((data.populasi) || []).filter(x => x.tgl).sort((a, b) => a.tgl.localeCompare(b.tgl));
    const months = [...new Set(rows.map(r => r.tgl.slice(0, 7)))].reverse();
    if (!sel.bulan || (sel.bulan !== 'all' && months.indexOf(sel.bulan) < 0)) sel.bulan = months[0];
    const dipilih = sel.bulan === 'all' ? rows : rows.filter(r => r.tgl.startsWith(sel.bulan));
    const bulanLabel = sel.bulan === 'all' ? 'semua bulan' : blnNama(sel.bulan);

    const now = produktivitas(dipilih, pop), akum = produktivitas(rows, pop);
    const g = v => (pop.length ? fmt(v, 1) : '-');
    const rejNow = dipilih.reduce((s, r) => s + vals(r).p[3], 0);
    const hy = (data.hyoshii || []).filter(h => sel.bulan === 'all' || String(h.tgl).startsWith(sel.bulan));
    const terima = hy.reduce((s, h) => s + num(h.hk_hatsu) + num(h.hk_a11) + num(h.hk_a15) + num(h.hk_reject), 0);

    // ---- Kartu 1: ringkasan ----
    let html = '<div class="card">' + select('f-bulan', 'Periode', months.map(m => [m, blnNama(m)]).concat([['all', 'Semua bulan']]), sel.bulan) +
      '<div class="pk-kpis">' +
      kpi('Panen total', fmt(now.panen, 1) + '<small> kg</small>', 'Akumulasi ' + fmt(akum.panen, 1) + ' kg') +
      kpi('Layak jual', fmt(now.layak, 1) + '<small> kg</small>', pct(now.layak, now.panen) + ' dari panen') +
      kpi('Per tanaman', g(now.gpt) + '<small> g</small>', 'Akumulasi ' + g(akum.gpt) + ' g') +
      kpi('Reject kebun', pct(rejNow, now.panen), fmt(rejNow, 1) + ' kg', 'k-rej') +
      '</div>' +
      (pop.length ? '' : '<p class="gh2-hint" style="margin:.6rem 0 0">Jumlah tanaman GH 2 belum terbaca dari Processing.</p>') +
      '<p class="gh2-hint" style="margin:.6rem 0 0">Diterima Hyoshii (estimasi), ' + bulanLabel + ': <b>' + fmt(terima, 1) + ' kg</b></p></div>';

    // ---- Agregasi per periode ----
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
    const both = kinds.length === 2, hasP = kinds.indexOf('p') >= 0;
    const sum = { p: [0, 0, 0, 0], k: [0, 0, 0, 0] };
    list.forEach(t => kinds.forEach(j => t[j].forEach((x, i) => { sum[j][i] += x; })));
    const usedRows = [].concat.apply([], list.map(t => t.rows));

    const cell = (t, i) => kinds.map(j => '<div class="' + (j === 'k' && both ? 'v-k' : 'v-p') + '">' + fmt(i < 4 ? t[j][i] : total(t[j]), 1) + '</div>').join('');
    const rowHtml = (label, t, rws, isTot) => {
      const tp = total(t.p), tk = total(t.k), pr = produktivitas(rws, pop);
      const ratio = both && tp > 0 ? tk / tp * 100 : null;
      return '<tr><th scope="row">' + label + '</th>' +
        [0, 1, 2, 3, 4].map(i => '<td>' + cell(t, i) + (i === 4 && ratio !== null ? '<span class="rt ' + ratioCls(ratio) + '">' + fmt(ratio, 0) + '% terkirim</span>' : '') + '</td>').join('') +
        '<td class="rr">' + (hasP ? pct(t.p[3], tp) : '-') + '</td><td class="rr">' + (pop.length && hasP ? fmt(pr.gpt, 1) : '-') + '</td></tr>';
    };
    const tabList = sel.unit === 'hari' ? list.slice().reverse() : list;
    const pages = Math.max(1, Math.ceil(tabList.length / TAB_PER));
    if (tabPage >= pages) tabPage = pages - 1;
    const colHead = [['Hatsu', '#2d5016'], ['A', '#65a30d'], ['B', '#d4a017'], ['Reject', '#dc2626'], ['Total', '#1b2a1d']];
    const wide = sel.unit === 'hari' ? 'min-width:' + Math.max(300, list.length * 30) + 'px' : '';

    html += '<div class="card"><h3 class="pk-sec-title">Panen &amp; Kirim</h3><div class="pk-controls">' +
      seg('f-unit', 'Tampilan', [['hari', 'Hari'], ['minggu', 'Minggu'], ['bulan', 'Bulan']], sel.unit) +
      seg('f-data', 'Data', [['both', 'Panen vs Kirim'], ['p', 'Panen'], ['k', 'Kirim']], sel.data) +
      (sel.unit === 'minggu' ? select('f-batas', 'Batas minggu', [['bulan', 'Dipotong tanggal bulan'], ['senin', 'Senin–Sabtu']], sel.batas) : '') + '</div>' +
      '<div class="rj-scroll"><div class="chart-container" style="' + wide + '"><canvas id="chart-sebar"></canvas></div></div>' +
      '<div class="pk-legend"><span><i style="background:#2d5016"></i>Hatsuhana</span><span><i style="background:#65a30d"></i>Grade A</span><span><i style="background:#d4a017"></i>Grade B</span><span><i style="background:#dc2626"></i>Reject</span>' +
      (both ? '<span>Warna penuh = panen, pudar = kirim</span>' : '') + '</div>' +
      '<div id="pk-tab-anchor" class="pk-table"><table><thead><tr><th>Periode</th>' + colHead.map(h => '<th style="background:' + h[1] + '">' + h[0] + '</th>').join('') + '<th class="neu">Rej %</th><th class="neu">g/tan</th></tr></thead><tbody>' +
      tabList.slice(tabPage * TAB_PER, (tabPage + 1) * TAB_PER).map(t => rowHtml(t.label, t, t.rows)).join('') +
      '</tbody><tfoot>' + rowHtml('Total', sum, usedRows, true).replace(/^<tr>/, '<tr>') + '</tfoot></table></div>' +
      (pages > 1 ? '<div class="gh2-pager"><button type="button" class="btn btn-sm" data-tpg="-1"' + (tabPage === 0 ? ' disabled' : '') + '>‹ Sebelumnya</button><span>Hal ' + (tabPage + 1) + ' / ' + pages + '</span><button type="button" class="btn btn-sm" data-tpg="1"' + (tabPage >= pages - 1 ? ' disabled' : '') + '>Berikutnya ›</button></div>' : '') +
      '<p class="gh2-hint pk-foot">' + (both ? 'Angka atas = panen, biru = kirim. ' : '') + 'Satuan kg. Reject dan Rej % = reject kebun dibanding total panen. g/tan = gram panen per tanaman.</p></div>';

    // ---- Tren reject ----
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
    html += '<div class="card"><h3 class="pk-sec-title">Tren Reject</h3><div class="pk-controls">' +
      select('f-rscope', 'Data reject', [['gabungan', 'Gabungan (kebun + prosesing)'], ['kebun', 'Reject kebun saja'], ['prosesing', 'Reject prosesing saja']], sel.rScope) +
      seg('f-runit', 'Tampilan', [['hari', 'Hari'], ['minggu', 'Minggu'], ['bulan', 'Bulan']], sel.rUnit) +
      seg('f-rmetric', 'Satuan', [['pct', '% dari panen'], ['kg', 'Kilogram']], sel.rMetric) + '</div>' +
      '<div class="pk-label">Jenis reject <span id="rj-hint" class="pk-sub">(maksimal 4)</span></div><div class="rj-chips">' +
      tersedia.map(j => '<label class="chip"><input type="checkbox" data-rj="' + j[0] + '"' + (sel.rTypes.indexOf(j[0]) >= 0 ? ' checked' : '') + '>' + esc(j[1]) + '</label>').join('') + '</div>' +
      '<div class="rj-scroll"><div class="chart-container" style="min-width:' + Math.max(300, rList.length * (sel.rUnit === 'hari' ? 30 : 60)) + 'px"><canvas id="chart-rj"></canvas></div></div>' +
      '<p class="gh2-hint pk-foot">Hari tanpa panen tidak digambar. Sentuh titik di grafik untuk melihat kg dan %.</p></div>';
    box.innerHTML = html;

    // ---- Interaksi ----
    box.querySelectorAll('[data-seg]').forEach(gp => gp.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-v]');
      if (!b) return;
      sel[SEGMAP[gp.dataset.seg]] = b.dataset.v; tabPage = 0; renderAll(last);
    }));
    [['f-bulan', 'bulan'], ['f-batas', 'batas'], ['f-rscope', 'rScope']].forEach(f => {
      const el = $(f[0]);
      if (el) el.addEventListener('change', () => { sel[f[1]] = el.value; tabPage = 0; if (f[1] === 'rScope') sel.rTypes = ['total']; renderAll(last); });
    });
    box.querySelectorAll('[data-tpg]').forEach(b => b.addEventListener('click', () => {
      tabPage += Number(b.dataset.tpg); renderAll(last);
      const a = $('pk-tab-anchor'); if (a) a.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
    box.querySelectorAll('[data-rj]').forEach(el => el.addEventListener('change', () => {
      const k = el.dataset.rj, i = sel.rTypes.indexOf(k);
      if (el.checked) {
        if (sel.rTypes.length >= 4) { el.checked = false; $('rj-hint').textContent = '(maksimal 4, hilangkan yang lain dulu)'; return; }
        sel.rTypes.push(k);
      } else if (i >= 0) {
        if (sel.rTypes.length === 1) { el.checked = true; return; }
        sel.rTypes.splice(i, 1);
      }
      renderAll(last);
    }));

    // ---- Grafik ----
    if (window.Chart) {
      if (Chart.defaults && Chart.defaults.font) { Chart.defaults.font.family = "'Plus Jakarta Sans', system-ui, sans-serif"; Chart.defaults.color = '#66715f'; }
      const grid = { color: '#eef2ea' };
      if ($('chart-rj')) {
        const persen = sel.rMetric === 'pct';
        chartReject = new Chart($('chart-rj'), {
          type: 'line',
          data: {
            labels: rList.map(t => t.label),
            datasets: sel.rTypes.map((k, n) => {
              const kgs = rList.map(t => t.panen > 0 ? +t.kg[k].toFixed(2) : null);
              const pcs = rList.map(t => t.panen > 0 ? +(t.kg[k] / t.panen * 100).toFixed(1) : null);
              return { label: (tersedia.find(t => t[0] === k) || [k, k])[1], data: persen ? pcs : kgs, kg: kgs, pct: pcs, borderColor: RJ_WARNA[n], backgroundColor: RJ_WARNA[n], borderWidth: 2.5, tension: .3, pointRadius: rList.length > 40 ? 2 : 3.5, spanGaps: true };
            })
          },
          options: {
            responsive: true, maintainAspectRatio: false, interaction: { mode: 'nearest', intersect: false },
            scales: { y: { beginAtZero: true, grid, ticks: { callback: v => v + (persen ? '%' : ' kg') } }, x: { grid: { display: false }, ticks: { maxRotation: 60, autoSkip: rList.length > 31 } } },
            plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, usePointStyle: true } },
              tooltip: { callbacks: { label: c => c.dataset.label + ': ' + c.dataset.pct[c.dataIndex] + '% · ' + c.dataset.kg[c.dataIndex] + ' kg' } } }
          }
        });
      }
      const warna = ['#2d5016', '#65a30d', '#d4a017', '#dc2626'], nama = ['Hatsuhana', 'Grade A', 'Grade B', 'Reject'];
      const sets = [];
      kinds.forEach(j => nama.forEach((n, i) => sets.push({ label: n, stack: j, backgroundColor: warna[i] + (j === 'k' && both ? '80' : ''), borderRadius: 3, maxBarThickness: 44, data: list.map(t => +t[j][i].toFixed(2)) })));
      chartPanen = new Chart($('chart-sebar'), {
        type: 'bar', data: { labels: list.map(t => t.label), datasets: sets },
        options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true, grid: { display: false }, ticks: { maxRotation: 60, autoSkip: list.length > 31 } }, y: { stacked: true, beginAtZero: true, grid } },
          plugins: { legend: { display: false } } }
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
