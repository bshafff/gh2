# Kegiatan Grower GH 2 (PWA)

Isi folder ini = 1 PWA statis. Urutan pasang:

1. **Apps Script**: buka spreadsheet "Respon Kegiatan Grower GH 2" > Extensions > Apps Script > tempel `Code.gs`.
   Project Settings > Time zone = Jakarta. Deploy > New deployment > Web app (Execute as: Me, Access: Anyone). Salin URL `/exec`.
2. **config.js**: isi `SCRIPT_URL` dengan URL itu. `API_KEY` harus sama dengan di `Code.gs`.
3. **Hosting**: upload semua file (kecuali `Code.gs` dan `README.md`) ke GitHub Pages / Vercel, lalu buka di HP > Install.
4. **Tes dulu di salinan spreadsheet** (File > Make a copy), baru ganti `SPREADSHEET_ID`/`SHEET_GID` ke yang asli.
