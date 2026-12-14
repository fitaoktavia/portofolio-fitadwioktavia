# Fita Dwi Oktavia — Portfolio + GitHub Auto Editor

Website ini mempertahankan desain dan isi portofolio dari proyek awal. Editor mengirim file gambar ke backend Node.js, backend menyimpan gambar sebagai file biner di repository GitHub melalui GitHub Contents API, lalu memperbarui `index.html`. Setiap commit memicu deployment GitHub Pages otomatis.

## File dan folder

```text
.
├── index.html
├── portofolio.html
├── server.js                 # backend API (deploy terpisah)
└── documentation/
    ├── about/
    ├── achievement/
    ├── experience/
    ├── hero/
    └── project/
```

## 1. Buat GitHub token

Buat fine-grained Personal Access Token di GitHub untuk repository `portofolio-fitadwioktavia` saja. Berikan **Contents: Read and write** pada repository tersebut. Simpan token sebagai secret environment variable `GITHUB_TOKEN` di layanan backend. Jangan masukkan token ke `portofolio.html`, `index.html`, atau repository.

## 2. Deploy backend Node.js

Deploy `server.js` sebagai Node.js web service di Render, Railway, atau VPS. Runtime harus mendukung Node.js 18+ (global `fetch`). Set environment variables berikut:

| Variable | Value |
|---|---|
| `GITHUB_OWNER` | `fitaoktavia` (sesuaikan dengan pemilik repository) |
| `GITHUB_REPO` | `portofolio-fitadwioktavia` |
| `GITHUB_BRANCH` | `main` (sesuaikan dengan branch default repository) |
| `GITHUB_TOKEN` | Fine-grained token, Contents read/write |
| `ALLOWED_ORIGINS` | `https://fitaoktavia.github.io` |
| `ADMIN_PASSWORD` | Password admin rahasia (minimal 16 karakter disarankan) |
| `PORT` | Diatur otomatis oleh hosting (lokal default 3000) |

Health check: `https://URL-BACKEND/api/health`. Pastikan `githubConfigured` dan `adminConfigured` bernilai `true`.

## 3. Hubungkan editor ke backend

Buka `portofolio.html`, cari baris:

```js
const API_BASE = 'https://YOUR-PORTFOLIO-API.onrender.com';
```

Ganti dengan URL backend yang benar, tanpa slash di akhir. Commit `portofolio.html` ke repository GitHub Pages.

## 4. Keamanan editor

- Saat editor dibuka, browser meminta password admin lalu menerima token sesi bertanda tangan HMAC. Token tidak disimpan dalam memori server, sehingga tetap dapat diverifikasi setelah Render restart atau request berpindah instance.
- Endpoint penyimpanan, upload, dan hapus gambar memerlukan token sesi. Masa berlaku token maksimal 8 jam.
- Token disimpan di `sessionStorage`, sehingga tetap tersedia saat halaman editor dimuat ulang pada tab yang sama dan dihapus saat tab ditutup.
- Atur `SESSION_SECRET` di Render (gunakan nilai acak panjang). `render.yaml` mengatur agar Render membuat nilainya otomatis. Jika mengubah `SESSION_SECRET`, semua sesi lama akan tidak berlaku dan pengguna perlu login sekali lagi.
- CORS mengizinkan header `Authorization` agar token dapat dikirim dari halaman GitHub Pages ke backend Render.
- `ADMIN_PASSWORD` hanya disimpan di Environment Variables backend. Jangan menaruh password atau `GITHUB_TOKEN` di HTML.
- Sesi disimpan di memori proses; restart/instance sleep akan meminta login ulang. Gunakan hanya satu instance backend kecuali sesi dipindahkan ke penyimpanan bersama.

## 5. Cara kerja

1. Editor membaca `index.html` terbaru dari GitHub API.
2. Saat gambar diunggah, browser mengirim gambar ke backend.
3. Backend menyimpan bytes gambar ke `documentation/<kategori>/<nama>-<timestamp>.<ext>` sebagai file asli, bukan Base64 di HTML.
4. Backend mengembalikan path relatif, misalnya `documentation/experience/foto-....jpg`.
5. Editor menambahkan path tersebut ke HTML lalu mengirim `index.html` ke backend.
6. Backend membuat commit; GitHub Pages membangun ulang website secara otomatis.

## Catatan operasional

- Gambar maksimal 8 MB; format JPG, PNG, GIF, WEBP, SVG.
- Satu upload gambar dan satu simpan HTML menghasilkan dua commit berurutan. Website publik diperbarui setelah commit `index.html` diproses GitHub Pages.
- Backend harus tetap aktif agar editor online bisa digunakan.
- Jika branch repository bukan `main`, ubah `GITHUB_BRANCH`.
- Jangan mengaktifkan CORS untuk `*` dan jangan pernah mengekspos token GitHub di browser.
- Untuk menjalankan backend lokal: `node server.js`, lalu buka `http://localhost:3000/portofolio.html`. Untuk pemakaian lokal, `API_BASE` dapat diarahkan ke `http://localhost:3000` dan `ALLOWED_ORIGINS` perlu memuat origin halaman editor.

## Pembaruan editor gambar
- `portofolio.html` menggunakan backend Render `https://fita-portfolio-api.onrender.com`.
- Upload gambar untuk Experience, Projects, dan Achievements menyimpan file asli ke `documentation/<kategori>/` di repository GitHub dan langsung menampilkan preview di editor.
- Tombol hapus pada setiap thumbnail menghapus file gambar dari repository GitHub melalui endpoint admin `DELETE /api/delete-image`, lalu menyimpan perubahan `index.html`.
- Setelah mengganti file backend, lakukan redeploy service Render. Pastikan environment variable `GITHUB_TOKEN`, `ADMIN_PASSWORD`, `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH`, dan `ALLOWED_ORIGINS` sudah benar. Token GitHub harus memiliki akses Contents: Read and write.

## Pembaruan perbaikan gambar
- Thumbnail editor mengambil gambar dari URL raw GitHub, bukan dari domain Render, sehingga path relatif tidak lagi salah diarahkan ke backend.
- Upload memvalidasi tipe gambar dan menampilkan notifikasi SweetAlert Toast untuk keberhasilan maupun kegagalan. Jika CDN SweetAlert tidak tersedia, editor tetap memiliki notifikasi cadangan.
- Foto utama dapat dihapus. Saat foto utama diganti, editor menyimpan path baru terlebih dahulu lalu mencoba menghapus file lama dari folder `documentation/hero/`.
- Penghapusan galeri menyimpan perubahan HTML terlebih dahulu sebelum menghapus file dari GitHub, untuk mengurangi risiko halaman publik menunjuk ke file yang sudah terhapus.
- Setelah deploy ZIP ini, pastikan `API_BASE` di `portofolio.html` menunjuk ke URL backend Render yang aktif dan origin GitHub Pages tercantum di `ALLOWED_ORIGINS`.


## Pembaruan pengurutan dan pendidikan
- Editor Experience, Projects, dan Achievements menyediakan tombol panah atas/bawah untuk memindahkan item satu posisi per klik. Tombol nonaktif ketika item sudah berada di posisi paling atas atau paling bawah. Perubahan urutan langsung disimpan ke `index.html` di GitHub.
- Urutan halaman publik mengikuti urutan DOM yang disimpan editor; nomor project diperbarui otomatis setelah pengurutan.
- Bagian About menyediakan tombol Tambah Pendidikan, hapus pendidikan, edit institusi/detail, serta tombol panah atas/bawah untuk mengatur urutan pendidikan satu posisi per klik.
- Penyimpanan HTML diserialisasi agar request commit tidak saling mendahului. Tombol simpan juga dikunci selama proses submit sehingga satu klik menjalankan satu proses penyimpanan.
