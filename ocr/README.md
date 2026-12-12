# VAN OCR – Image to Text Extractor

> **Catatan penggabungan:** Sumber ini adalah VAN-OCR dari `van-ocr-–-image-to-text-extractor.zip`
> yang kini menjadi **tab OCR** di SmartStitch Web (`public/index.html`). Build produksi
> berada di `../public/ocr/` dan disajikan pada path `/ocr/`. Perubahan khusus penggabungan:
> base Vite `/ocr/`, output `../public/ocr`, scope/start_url PWA `/ocr/`, dan semua URL aset
> bawaan (worker, core WASM, data bahasa `eng`/`ind`) memakai `import.meta.env.BASE_URL`
> lewat helper `appUrl()` di `src/services/ocrEngine.ts`. Tidak ada fitur yang dihapus.

Offline-first Optical Character Recognition (OCR) web application running 100% locally in your browser with zero server uploads and zero AI APIs.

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
