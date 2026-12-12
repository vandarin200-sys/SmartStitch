# SmartStitch Web + VAN-OCR

Satu aplikasi dengan **sistem tab pemilihan alat** di halaman utama:

| Tab | Alat | Cara kerja |
| --- | --- | --- |
| **SmartStitch** | Gabungkan, potong, dan resize gambar (PNG/JPG/WEBP/BMP/TIFF/TGA/PSD/PSB/ICO) menjadi ZIP | Server (`server.js`, `lib/processor.js`) dengan penyimpanan sementara Cloudflare R2 |
| **OCR** | VAN-OCR – Image to Text Extractor: dashboard, workspace gambar, batch OCR, riwayat (IndexedDB), pengaturan bahasa/preprocessing, ekspor TXT/DOCX/ZIP, terjemahan, PWA offline | **Serverless** seperti SmartStitch (default): presign → upload langsung ke Cloudflare R2 → Vercel Function `/api/ocr-process` (Tesseract.js di Node, `lib/ocr.js`). Bila server tidak terjangkau, otomatis fallback ke Tesseract lokal di browser; mode lokal 100% offline bisa dipilih di Pengaturan → OCR Engine |

Pilihan tab tersimpan di `localStorage` (`smartstitch_web_tool_v1`) dan juga bisa dipilih
lewat URL: `/#ocr`, `/#smartstitch`, `/?tool=ocr`, atau `/?tab=smartstitch`.
Di keyboard: `Alt+1` untuk SmartStitch, `Alt+2` untuk OCR. Iframe OCR dimuat malas pada
aktivasi pertama, lalu dipertahankan agar state VAN-OCR tidak hilang saat berpindah tab.

## Struktur

```
public/
  index.html        Halaman utama + tab SmartStitch/OCR
  tool-tabs.js      Logika tab pemilihan alat (persist, hash, keyboard, lazy-load iframe)
  app.js            Aplikasi SmartStitch (vanilla JS)
  styles.css        Gaya SmartStitch + tab alat + bingkai OCR
  ocr/              Hasil build VAN-OCR (disajikan di /ocr/, termasuk vendor Tesseract)
ocr/                Source VAN-OCR (React + Vite + TypeScript) — sumber tab OCR
api/, lib/, server.js   Backend serverless: SmartStitch (presign/process) + OCR
                        (/api/ocr, /api/ocr-presign, /api/ocr-process; lib/ocr.js)
```

### OCR serverless

Mengikuti pola SmartStitch persis:

1. Browser meminta `POST /api/ocr-presign` (format divalidasi: JPG/PNG/WEBP/BMP, maks. `OCR_MAX_FILES`=50 berkas).
2. Browser mengunggah langsung ke Cloudflare R2 dengan URL presign (seperti `app.js` SmartStitch).
3. Browser memanggil `POST /api/ocr-process` dengan `{jobId, inputs, settings:{language, psm, accuracy}}`;
   function mengunduh dari R2, menjalankan Tesseract.js (Node), mengembalikan JSON
   `{results:[{name, text, confidence, lines[]…}]}` per berkas, lalu menghapus objek temporer di R2.
4. Bila presign gagal (mis. R2 belum dikonfigurasi / 503), klien otomatis memakai jalur multipart
   langsung ke `/api/ocr-process`; bila server tetap tidak terjangkau, klien jatuh ke mesin lokal.

Khusus manga/manhwa: server mengikuti persis pipeline `/ocr` lokal — parameter worker yang
sama (PSM, dpi, whitelist/blacklist, `preserve_interword_spaces` dengan rumus lokal),
blok terstruktur (`blocks[].paragraphs[].lines[]` + bbox) yang dianalisis ulang oleh logika
layout lokal (pengelompokan gelembung, urutan baca termasuk kolom vertikal/kanan-ke-kiri
Jepang, perataan tengah), dan strip tinggi dimotong per tile 1600px di gutter antar-gelembung
(dedupe zona overlap) baik di server (`autoTileTallStrips`) maupun di klien sebelum unggah.
Server tidak mengarang override apa pun: pengaturan manga yang benar di `/ocr`
(`jpn_vert` + Vertical Block/5 untuk vertikal Jepang, Sparse Text/11 untuk gelembung manhwa)
berlaku sama di mode serverless.

Data bahasa `eng`/`ind` dibundel dari `public/ocr/vendor/tesseract/lang-data`
(di-include ke function lewat `includeFiles` di `vercel.json`; bahasa lain diambil dari CDN jsDelivr
oleh Tesseract.js). Di lokal, `node server.js` melayani endpoint yang sama persis.
API tunggal tanpa R2 juga tersedia: `POST /api/ocr` (multipart: `files`, `language`, `psm`, …).

## Menjalankan

```bash
npm install
npm start          # http://127.0.0.1:3000  (server.js menyajikan public/ + /ocr/)
```

Tab SmartStitch dan mode serverless OCR membutuhkan kredensial Cloudflare R2 pada `.env`
(lihat `.env.example`, termasuk `OCR_MAX_FILES`/`OCR_MAX_FILE_SIZE`/`OCR_MAX_PIXELS`).
Tanpa R2, OCR tetap bekerja lewat jalur multipart lokal (`node server.js`) maupun fallback
100% lokal di browser.

## Membangun ulang tab OCR

Hasil build sudah ter-commit di `public/ocr/`, jadi tidak perlu build untuk menjalankan.
Untuk membangun ulang dari source `ocr/`:

```bash
npm run build:ocr  # = npm --prefix ocr run build → ../public/ocr (base /ocr/)
```

Ketergantungan `ocr/` perlu diinstal sekali dengan `npm --prefix ocr install --legacy-peer-deps`
karena konflik peer `esbuild` pada versi Vite terbaru.

## Test

```bash
npm test           # processor SmartStitch + integrasi tab/OCR (ocr-merge.test.js)
```
