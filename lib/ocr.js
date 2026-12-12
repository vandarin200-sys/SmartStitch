'use strict';

// Mesin OCR serverless (Node) — padanan server dari Tesseract.js di browser.
// Dipakai oleh /api/ocr, /api/ocr-presign, dan /api/ocr-process, mengikuti
// pola SmartStitch: lib berisi logika, api/*.js hanya wrapper tipis,
// server.js (dev lokal) memakai handler yang sama.

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

// Kode bahasa sama dengan SUPPORTED_LANGUAGES di klien VAN-OCR (ocr/src/services/settings.ts).
const SUPPORTED_LANGUAGES = [
  'eng', 'ind', 'jpn', 'jpn_vert', 'kor', 'chi_sim', 'chi_tra',
  'ara', 'fra', 'deu', 'spa', 'rus'
];
const SUPPORTED_SET = new Set(SUPPORTED_LANGUAGES);
// Data bahasa yang ikut ter-bundle di repo (public/ocr/vendor/tesseract/lang-data).
const BUNDLED_LANGUAGES = ['eng', 'ind'];
const BUNDLED_SET = new Set(BUNDLED_LANGUAGES);

const OCR_MAX_FILE_SIZE = Number(process.env.OCR_MAX_FILE_SIZE) || 25 * 1024 * 1024;
const OCR_MAX_PIXELS = Number(process.env.OCR_MAX_PIXELS) || 40000000;

function isSupportedOcrInput(name) {
  return /\.(png|jpe?g|jfif|webp|bmp)$/i.test(String(name || ''));
}

function normalizeLanguageSpec(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) throw new Error('Bahasa OCR belum dipilih.');
  const parts = [];
  for (const part of raw.split('+').map((s) => s.trim()).filter(Boolean)) {
    if (!SUPPORTED_SET.has(part)) {
      throw new Error('Bahasa OCR tidak didukung: ' + part + '.');
    }
    if (!parts.includes(part)) parts.push(part);
  }
  if (!parts.length) throw new Error('Bahasa OCR belum dipilih.');
  if (parts.length > 3) throw new Error('Bahasa OCR terlalu banyak digabung (maksimal 3).');
  return parts.join('+');
}

function normalizeOcrSettings(fields) {
  const source = fields && typeof fields === 'object' ? fields : {};
  const language = normalizeLanguageSpec(source.language || 'eng');
  const psmRaw = String(source.psm == null ? '3' : source.psm).trim();
  const psm = /^(?:[1-9]|1[0-3])$/.test(psmRaw) ? psmRaw : '3';
  const accuracy = source.accuracy === 'high' || source.accuracy === 'fast'
    ? source.accuracy
    : 'balanced';
  const dpi = accuracy === 'high' ? '300' : accuracy === 'fast' ? '150' : '220';
  return {
    language,
    psm,
    accuracy,
    dpi,
    whitelist: String(source.whitelist || '').slice(0, 500),
    blacklist: String(source.blacklist || '').slice(0, 500)
  };
}

let bundledLangDirCache;
function resolveBundledLangDir() {
  if (bundledLangDirCache !== undefined) return bundledLangDirCache;
  const candidates = [];
  if (process.env.OCR_LANG_PATH) candidates.push(process.env.OCR_LANG_PATH);
  candidates.push(path.join(__dirname, '..', 'public', 'ocr', 'vendor', 'tesseract', 'lang-data'));
  candidates.push(path.join(process.cwd(), 'public', 'ocr', 'vendor', 'tesseract', 'lang-data'));
  bundledLangDirCache = candidates.find((dir) => {
    try {
      return fs.existsSync(path.join(dir, 'eng.traineddata.gz'));
    } catch (err) {
      return false;
    }
  }) || null;
  return bundledLangDirCache;
}

function extractLines(blocks) {
  const lines = [];
  if (!Array.isArray(blocks)) return lines;
  for (const block of blocks) {
    const paragraphs = block && Array.isArray(block.paragraphs) ? block.paragraphs : [];
    for (const paragraph of paragraphs) {
      const items = paragraph && Array.isArray(paragraph.lines) ? paragraph.lines : [];
      for (const line of items) {
        const text = String((line && line.text) || '').replace(/\s+$/g, '');
        if (!text.trim()) continue;
        const bbox = line.bbox || {};
        lines.push({
          text: text.trim(),
          confidence: Math.round(Number(line.confidence) || 0),
          bbox: {
            x0: Math.trunc(Number(bbox.x0) || 0),
            y0: Math.trunc(Number(bbox.y0) || 0),
            x1: Math.trunc(Number(bbox.x1) || 0),
            y1: Math.trunc(Number(bbox.y1) || 0)
          }
        });
      }
    }
  }
  return lines;
}

function mapTesseractData(data, durationMs) {
  const safe = data && typeof data === 'object' ? data : {};
  const text = String(safe.text || '');
  const lines = extractLines(safe.blocks);
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
  const lineCount = lines.length || (text.trim() ? text.replace(/\r\n/g, '\n').trim().split('\n').length : 0);
  return {
    text,
    confidence: Math.round(Number(safe.confidence) || 0),
    durationMs: Math.round(Number(durationMs) || 0),
    charCount: text.length,
    wordCount,
    lineCount,
    lines
  };
}

const workerCache = new Map();
let workerQueue = Promise.resolve();
let warnedNoBundled = false;

async function getWorker(languageSpec) {
  const cached = workerCache.get(languageSpec);
  if (cached) return cached;

  const promise = (async () => {
    // require malas: fungsi SmartStitch lain tidak ikut membayar biaya muat
    // saat dingin hanya untuk memuat server.js.
    const { createWorker, OEM } = require('tesseract.js');
    const options = { gzip: true, cacheMethod: 'none', logger: () => {} };

    const parts = languageSpec.split('+').filter(Boolean);
    const allBundled = parts.length > 0 && parts.every((code) => BUNDLED_SET.has(code));
    if (allBundled) {
      const bundledDir = resolveBundledLangDir();
      if (bundledDir) {
        options.langPath = bundledDir;
      } else if (!warnedNoBundled) {
        warnNoBundledLangDir();
        warnedNoBundled = true;
      }
    }

    // Path eksplisit membantu penelusuran bundler serverless (Vercel NFT)
    // menemukan skrip worker dan core WASM di dalam node_modules.
    try { options.workerPath = require.resolve('tesseract.js/src/worker-script/node/index.js'); } catch (err) { /* biarkan default */ }
    try { options.corePath = path.dirname(require.resolve('tesseract.js-core/tesseract-core-lstm.wasm.js')); } catch (err) { /* biarkan default */ }

    return createWorker(languageSpec, OEM.LSTM_ONLY, options);
  })();

  workerCache.set(languageSpec, promise);
  try {
    return await promise;
  } catch (err) {
    workerCache.delete(languageSpec);
    throw err;
  }
}

function warnNoBundledLangDir() {
  console.warn('[ocr] Data bahasa lokal (eng/ind) tidak ditemukan; memakai CDN jsDelivr.');
}

function enqueue(task) {
  const run = workerQueue.then(task, task);
  workerQueue = run.catch(() => {});
  return run;
}

function bmpDimensions(buffer) {
  // Header BMP: lebar int32 LE pada offset 18, tinggi int32 LE pada offset 22.
  if (!buffer || buffer.length < 26) return null;
  if (buffer[0] !== 0x42 || buffer[1] !== 0x4d) return null; // 'BM'
  const width = Math.abs(buffer.readInt32LE(18));
  const height = Math.abs(buffer.readInt32LE(22));
  return width > 0 && height > 0 ? { width, height } : null;
}

async function prepareImage(buffer, name) {
  const ext = path.extname(String(name || '')).toLowerCase();
  if (ext === '.bmp') {
    const dims = bmpDimensions(buffer);
    if (dims && dims.width * dims.height > OCR_MAX_PIXELS) {
      throw new Error('Dimensi gambar melebihi batas OCR: ' + name + ' (' + dims.width + 'x' + dims.height + ').');
    }
    // sharp tidak bisa membaca BMP; Tesseract WASM bisa, kirim apa adanya.
    return { buffer, width: dims ? dims.width : 0, height: dims ? dims.height : 0 };
  }

  let meta;
  try {
    meta = await sharp(buffer).metadata();
  } catch (err) {
    throw new Error('Gagal membaca gambar untuk OCR: ' + name + '.');
  }
  const width = meta.width || 0;
  const height = meta.height || 0;
  if (width * height > OCR_MAX_PIXELS) {
    throw new Error('Dimensi gambar melebihi batas OCR: ' + name + ' (' + width + 'x' + height + ').');
  }
  try {
    const png = await sharp(buffer)
      .rotate()
      .flatten({ background: '#ffffff' })
      .png()
      .toBuffer();
    return { buffer: png, width, height };
  } catch (err) {
    throw new Error('Gagal membaca gambar untuk OCR: ' + name + '.');
  }
}

async function runOcrOnBuffer(buffer, settings, name) {
  const fileName = path.basename(String(name || 'image.png'));
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw new Error('Tidak ada gambar yang dikirim.');
  }
  if (buffer.length > OCR_MAX_FILE_SIZE) {
    throw new Error('Ukuran file melebihi batas OCR: ' + fileName);
  }
  if (!isSupportedOcrInput(fileName)) {
    throw new Error('Format tidak didukung untuk OCR: ' + fileName);
  }

  const normalized = normalizeOcrSettings(settings);
  const prepared = await prepareImage(buffer, fileName);
  const started = Date.now();

  const mapped = await enqueue(async () => {
    const worker = await getWorker(normalized.language);
    await worker.setParameters({
      tessedit_pageseg_mode: normalized.psm,
      tessedit_char_whitelist: normalized.whitelist,
      tessedit_char_blacklist: normalized.blacklist,
      user_defined_dpi: normalized.dpi
    });
    let result;
    try {
      result = await worker.recognize(prepared.buffer, {}, { text: true, blocks: true });
    } catch (err) {
      // GetJSONText/blocks bisa melempar pada skrip tertentu; ulangi teks saja.
      result = await worker.recognize(prepared.buffer, {}, { text: true, blocks: false });
    }
    return mapTesseractData(result && result.data, Date.now() - started);
  });

  return Object.assign({
    name: fileName,
    language: normalized.language,
    width: prepared.width,
    height: prepared.height
  }, mapped);
}

async function shutdownOcrWorkers() {
  const pending = Array.from(workerCache.values());
  workerCache.clear();
  await Promise.all(pending.map(async (entry) => {
    try {
      const worker = await entry;
      await worker.terminate();
    } catch (err) { /* abaikan */ }
  }));
}

module.exports = {
  BUNDLED_LANGUAGES,
  OCR_MAX_FILE_SIZE,
  OCR_MAX_PIXELS,
  SUPPORTED_LANGUAGES,
  extractLines,
  isSupportedOcrInput,
  mapTesseractData,
  normalizeLanguageSpec,
  normalizeOcrSettings,
  resolveBundledLangDir,
  runOcrOnBuffer,
  shutdownOcrWorkers
};
