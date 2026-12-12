# VAN OCR – Image to Text Extractor

> **Catatan penggabungan:** Sumber ini adalah VAN-OCR dari `van-ocr-–-image-to-text-extractor.zip`
> yang kini menjadi **tab OCR** di SmartStitch Web (`public/index.html`). Build produksi
> berada di `../public/ocr/` dan disajikan pada path `/ocr/`. Perubahan khusus penggabungan:
> base Vite `/ocr/`, output `../public/ocr`, scope/start_url PWA `/ocr/`, dan semua URL aset
> bawaan (worker, core WASM, data bahasa `eng`/`ind`) memakai `import.meta.env.BASE_URL`
> lewat helper `appUrl()` di `src/services/ocrEngine.ts`. Tidak ada fitur yang dihapus.

Offline-first Optical Character Recognition (OCR) web application. Since the SmartStitch
merge it has **two engines** (Settings → OCR Engine, default `server`):

- **Serverless** — same flow as SmartStitch: `POST /api/ocr-presign` → direct upload to
  Cloudflare R2 → `POST /api/ocr-process` (Vercel Function, Tesseract.js in Node, `lib/ocr.js`
  in the repo root), temporary R2 objects deleted afterwards. Falls back to a direct
  multipart request, then to the local engine when the server is unreachable.
- **Local** — the original 100% in-browser Tesseract.js WASM engine, zero uploads, fully offline.

Image preprocessing (Canvas) always runs locally before recognition in both modes.

## Core Technologies

- **Tesseract.js (WebAssembly + Web Workers)** for conventional pattern-matching OCR
- **HTML5 Canvas API** for local digital image preprocessing (Grayscale, Black & White / Otsu, Bradley-Roth Adaptive Thresholding, Contrast, Brightness, Sharpen, Median Noise Reduction, Rotation, Cropping, Upscaling)
- **IndexedDB** for persistent local OCR history with image previews and search
- **LocalStorage** for user preferences and theme state
- **JSZip** for local `.docx` document generation and Batch OCR `.zip` archive exports
- **Progressive Web App (PWA)** with Service Worker offline caching for engine assets and downloaded language packs

## Run Locally

Standalone (di root `/` pada origin dev):

```bash
npm install --legacy-peer-deps
npm run dev
```

Open `http://localhost:3000/ocr/` (base penggabungan SmartStitch).

Build produksi ke `../public/ocr/` (tab OCR SmartStitch):

```bash
npm install --legacy-peer-deps
npm run build
```

Dari root repo SmartStitch, build yang sama tersedia lewat `npm run build:ocr`.
