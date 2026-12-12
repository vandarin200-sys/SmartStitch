# SmartStitch Web + VAN-OCR

Satu aplikasi dengan **sistem tab pemilihan alat** di halaman utama:

| Tab | Alat | Cara kerja |
| --- | --- | --- |
| **SmartStitch** | Gabungkan, potong, dan resize gambar (PNG/JPG/WEBP/BMP/TIFF/TGA/PSD/PSB/ICO) menjadi ZIP | Server (`server.js`, `lib/processor.js`) dengan penyimpanan sementara Cloudflare R2 |
| **OCR** | VAN-OCR – Image to Text Extractor: dashboard, workspace gambar, batch OCR, riwayat (IndexedDB), pengaturan bahasa/preprocessing, ekspor TXT/DOCX/ZIP, terjemahan, PWA offline | 100% lokal di browser via Tesseract.js (WebAssembly + Web Worker), tanpa unggah gambar ke server |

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
api/, lib/, server.js   Backend SmartStitch (R2 presign/upload/process)
```

## Menjalankan

```bash
npm install
npm start          # http://127.0.0.1:3000  (server.js menyajikan public/ + /ocr/)
```

Tab SmartStitch membutuhkan kredensial Cloudflare R2 pada `.env`
(lihat `.env.example`). Tab OCR berjalan sepenuhnya offline setelah dimuat pertama kali
dan tidak membutuhkan konfigurasi server apa pun.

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
