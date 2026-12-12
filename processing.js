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
  const CACHE_KEY = 'gh2_proc_cache_v1';
  const CACHE_TS_KEY = 'gh2_proc_ts_v1';
  const CACHE_TTL = 5 * 60 * 1000; // 5 menit

  // Chart instances (agar bisa destroy saat re-render)
  let chartPanen = null;
  let chartReject = null;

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
        const box = $('proc-table');
        $('proc-content').classList.add('empty');
        if (box) box.innerHTML = '<p class="gh2-hint">Gagal memuat data. Periksa koneksi lalu tekan Refresh.</p>';
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Refresh'; }
    }
  }

  // ===== AGREGASI =====
  function aggregate(data) {
    const panen = data.panen || [];
    const hyoshii = data.hyoshii || [];

    // Index hyoshii per tanggal
    const hyByDate = {};
    hyoshii.forEach(function (h) { hyByDate[h.tgl] = h; });

    // Gabungkan per tanggal
    const rows = panen.map(function (p) {
      const h = hyByDate[p.tgl] || {};
      const panenKg = (p.p_hatsu || 0) + (p.p_gradea || 0) + (p.p_gradeb || 0);
      const rk = (p.rk_crack || 0) + (p.rk_poli || 0) + (p.rk_hpt || 0);
      const rp = (p.rp_crack || 0) + (p.rp_poli || 0) + (p.rp_hpt || 0) + (p.rp_bruise || 0) +
                 (p.rp_overripe || 0) + (p.rp_kuning || 0) + (p.rp_frozen || 0) + (p.rp_albino || 0);
      const rejectAll = rk + rp;
      const kirimKg = (p.k_hatsu || 0) + (p.k_a11 || 0) + (p.k_a15 || 0) + (p.k_frozen || 0) + (p.k_rfresh || 0);
      const terimaKg = (h.hk_hatsu || 0) + (h.hk_a11 || 0) + (h.hk_a15 || 0) + (h.hk_reject || 0);
      const selisih = kirimKg - terimaKg;
      return {
        tgl: p.tgl,
        panenKg: panenKg,
        rejectKebun: rk,
        rejectProc: rp,
        rejectTotal: rejectAll,
        rejectRate: panenKg > 0 ? (rejectAll / panenKg * 100) : 0,
        kirimKg: kirimKg,
        terimaKg: terimaKg,
        selisih: selisih,
        // Detail per grade
        p_hatsu: p.p_hatsu || 0, p_gradea: p.p_gradea || 0, p_gradeb: p.p_gradeb || 0,
        k_hatsu: p.k_hatsu || 0, k_a11: p.k_a11 || 0, k_a15: p.k_a15 || 0,
        hk_hatsu: h.hk_hatsu || 0, hk_a11: h.hk_a11 || 0, hk_a15: h.hk_a15 || 0, hk_reject: h.hk_reject || 0
      };
    });

    // Sortir tanggal terbaru dulu
    rows.sort(function (a, b) { return b.tgl.localeCompare(a.tgl); });

    // Total 7 hari terakhir
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const iso7 = sevenDaysAgo.getFullYear() + '-' + String(sevenDaysAgo.getMonth() + 1).padStart(2, '0') + '-' + String(sevenDaysAgo.getDate()).padStart(2, '0');

    let sum7 = { panen: 0, reject: 0, kirim: 0, terima: 0 };
    rows.forEach(function (r) {
      if (r.tgl >= iso7) {
        sum7.panen += r.panenKg;
        sum7.reject += r.rejectTotal;
        sum7.kirim += r.kirimKg;
        sum7.terima += r.terimaKg;
      }
    });

    return { rows: rows, sum7: sum7 };
  }

  // ===== RENDER =====
  function renderAll(data) {
    $('proc-content').classList.toggle('empty', !((data && data.panen) || []).length);
    const agg = aggregate(data);
    renderKpi(agg);
    renderCharts(agg.rows);
    renderTable(agg.rows);
  }

  function renderKpi(agg) {
    const box = $('proc-kpi');
    if (!box) return;
    const s = agg.sum7;
    const rr = s.panen > 0 ? (s.reject / s.panen * 100).toFixed(1) : '-';
    box.innerHTML =
      '<div class="kpi-grid">' +
      '<div class="kpi-card"><div class="kpi-label">Panen 7 Hari</div><div class="kpi-value">' + kg(s.panen) + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">Reject 7 Hari</div><div class="kpi-value" style="color:' + (rr > 5 ? '#dc2626' : '#16a34a') + ';">' + kg(s.reject) + ' <small>(' + rr + '%)</small></div></div>' +
      '<div class="kpi-card"><div class="kpi-label">Kirim 7 Hari</div><div class="kpi-value">' + kg(s.kirim) + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">Diterima 7 Hari (estimasi)</div><div class="kpi-value">' + kg(s.terima) + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">Selisih (estimasi)</div><div class="kpi-value" style="color:' + (s.kirim - s.terima > 0.5 ? '#dc2626' : '#16a34a') + ';">' + kg(s.kirim - s.terima) + '</div></div>' +
      '</div>';
  }

  function renderCharts(rows) {
    // Ambil 30 hari terakhir untuk grafik
    const chartRows = rows.slice(0, 30).reverse(); // urut lama -> baru untuk grafik
    const labels = chartRows.map(function (r) { return fmtTgl(r.tgl); });

    // Grafik 1: Panen vs Kirim vs Terima
    const ctx1 = $('chart-panen');
    if (ctx1 && window.Chart) {
      if (chartPanen) chartPanen.destroy();
      chartPanen = new Chart(ctx1, {
        type: 'line',
        data: {
          labels: labels,
          datasets: [
            { label: 'Panen (kg)', data: chartRows.map(function (r) { return r.panenKg; }), borderColor: '#16a34a', backgroundColor: 'rgba(22,163,74,0.1)', fill: true, tension: 0.3 },
            { label: 'Kirim (kg)', data: chartRows.map(function (r) { return r.kirimKg; }), borderColor: '#2563eb', backgroundColor: 'rgba(37,99,235,0.1)', fill: true, tension: 0.3 },
            { label: 'Diterima, estimasi (kg)', data: chartRows.map(function (r) { return r.terimaKg; }), borderColor: '#9333ea', backgroundColor: 'rgba(147,51,234,0.1)', fill: true, tension: 0.3 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } },
          scales: { y: { beginAtZero: true, title: { display: true, text: 'Kg' } } }
        }
      });
    }

    // Grafik 2: Reject Rate (%)
    const ctx2 = $('chart-reject');
    if (ctx2 && window.Chart) {
      if (chartReject) chartReject.destroy();
      chartReject = new Chart(ctx2, {
        type: 'line',
        data: {
          labels: labels,
          datasets: [{
            label: 'Reject Rate (%)',
            data: chartRows.map(function (r) { return r.rejectRate.toFixed(2); }),
            borderColor: '#dc2626',
            backgroundColor: 'rgba(220,38,38,0.1)',
            fill: true,
            tension: 0.3,
            yAxisID: 'y'
          }]
        },
        options: {
          responsive: true,
          plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } },
          scales: {
            y: { beginAtZero: true, title: { display: true, text: '%' }, suggestedMax: 10 }
          }
        }
      });
    }
  }

  function renderTable(rows) {
    const box = $('proc-table');
        $('proc-content').classList.add('empty');
    if (!box) return;
    if (!rows.length) {
      box.innerHTML = '<p class="gh2-hint">Belum ada data.</p>';
      return;
    }
    let html = '<div class="proc-table-wrap"><table class="recap-table"><thead><tr>' +
      '<th>Tanggal</th><th class="text-right">Panen</th><th class="text-right">Reject</th><th class="text-right">Rate</th>' +
      '<th class="text-right">Kirim</th><th class="text-right">Diterima (est.)</th><th class="text-right">Selisih (est.)</th>' +
      '</tr></thead><tbody>';
    rows.slice(0, 20).forEach(function (r) {
      const selColor = r.selisih > 0.5 ? '#dc2626' : (r.selisih < -0.5 ? '#2563eb' : '#16a34a');
      html += '<tr>' +
        '<td>' + fmtTgl(r.tgl) + '</td>' +
        '<td class="text-right">' + kg(r.panenKg) + '</td>' +
        '<td class="text-right">' + kg(r.rejectTotal) + '</td>' +
        '<td class="text-right">' + r.rejectRate.toFixed(1) + '%</td>' +
        '<td class="text-right">' + kg(r.kirimKg) + '</td>' +
        '<td class="text-right">' + kg(r.terimaKg) + '</td>' +
        '<td class="text-right" style="color:' + selColor + ';font-weight:600;">' + (r.selisih > 0 ? '+' : '') + kg(r.selisih) + '</td>' +
        '</tr>';
    });
    html += '</tbody></table></div>';
    box.innerHTML = html;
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
