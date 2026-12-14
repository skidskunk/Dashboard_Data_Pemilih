# Dashboard Pemutakhiran Data Pemilih Provinsi Sulawesi Barat

Dashboard web interaktif untuk memantau perkembangan data pemilih (DPT & PDPB) Provinsi Sulawesi Barat dengan sumber data utama dari Google Sheets + Google Apps Script.

## Struktur File

- `index.html` — Struktur utama halaman dashboard
- `style.css` — Tema formal KPU (dominan putih, aksen merah KPU & biru navy) dan layout responsif
- `app.js` — Logika fetch API, peta Leaflet, grafik dinamika Chart.js, ringkasan, dan tabel interaktif
- `data_contoh.json` — Data contoh offline (6 kabupaten x 6 periode = 72 baris) sebagai fallback
- `icon/logo-kpu.png` — Logo KPU yang ditampilkan di header dan watermark setiap card

---

## 1. Cara Paste `CONFIG_SHEET_URL`

1. Buka file `app.js`.
2. Pada baris paling atas, temukan konstanta:
   ```js
   const CONFIG_SHEET_URL = "PASTE_URL_WEB_APP_APPS_SCRIPT_DISINI";
   ```
3. Ganti `"PASTE_URL_WEB_APP_APPS_SCRIPT_DISINI"` dengan URL Web App hasil deploy Google Apps Script Anda, contoh:
   ```js
   const CONFIG_SHEET_URL = "https://script.google.com/macros/s/AKfycbx.../exec";
   ```
4. Simpan file `app.js`, lalu buka `index.html` di browser (atau jalankan lewat local web server).

> Jika `CONFIG_SHEET_URL` belum diisi atau gagal diakses, dashboard otomatis menampilkan banner peringatan dan memuat `data_contoh.json` agar tampilan tetap dapat diuji.

---

## 2. Cara Deploy Google Apps Script

1. Buka Google Spreadsheet yang berisi sheet **`Data_Pemilih`**.
2. Klik menu **Extensions (Ekstensi)** > **Apps Script**.
3. Pastikan file `Code.gs` sudah terisi script endpoint Web App Anda yang mengembalikan JSON sesuai kontrak API.
4. Klik tombol **Deploy** > **New deployment** (atau **Manage deployments** jika memperbarui).
5. Pilih tipe **Web app**:
   - **Execute as**: `Me` (Akun pemilik spreadsheet)
   - **Who has access**: `Anyone` (Siapa saja)
6. Klik **Deploy**, lalu salin **Web app URL** yang muncul (berakhiran `/exec`).
7. Paste URL tersebut ke `CONFIG_SHEET_URL` di `app.js`.

---

## 3. Cara Tambah Data Baru di Google Sheet

Buka sheet **`Data_Pemilih`** dan ikuti struktur kolom yang wajib sama persis:

| Kolom | Nama Header | Keterangan |
| :--- | :--- | :--- |
| A | `kode_kab` | Kode wilayah kabupaten (contoh: `7601`) |
| B | `kabupaten` | Nama kabupaten huruf kecil (contoh: `pasangkayu`, `mamuju`, `mamasa`, `polewali mandar`, `majene`, `mamuju tengah`) |
| C | `jumlah_kec` | Jumlah kecamatan (angka) |
| D | `Jumlah_kel_desa` | Jumlah kelurahan/desa (angka) |
| E | `jenis_kelamin` | Hanya `L` atau `P` |
| F | `keterangan` | Kode periode (contoh: `pdpb2025_sem1_2027`) |
| G | `jumlah_pemilih` | Jumlah pemilih (angka bulat) |

**Aturan penting:**
- Setiap kabupaten wajib memiliki **2 baris per periode**: 1 baris `L` dan 1 baris `P`.
- Jika Anda menambahkan periode baru di kolom `keterangan` (misalnya `pdpb2025_sem1_2027`), dropdown **PERIODE PEMUTAKHIRAN** di dashboard akan otomatis bertambah setelah klik **Refresh Data** tanpa perlu mengubah kode.

---

## 4. Cara Ganti Logo di Folder `icon`

1. Siapkan file logo baru berformat PNG (disarankan latar transparan).
2. Ganti atau timpa file di `icon/logo-kpu.png` dengan nama file yang sama persis (`logo-kpu.png`).
3. Muat ulang halaman dashboard di browser (hard refresh `Ctrl + F5` jika cache browser masih menyimpan logo lama).
4. Jika file `icon/logo-kpu.png` tidak ditemukan, dashboard otomatis menampilkan kotak placeholder `"LOGO KPU"` agar tata letak tetap rapi.
