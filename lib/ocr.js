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
  // Paritas dengan /ocr lokal: PSM dari pengaturan dipakai apa adanya.
  // (Pengaturan manga yang benar di /ocr — misalnya jpn_vert + PSM 5 untuk
  // vertikal, atau Sparse Text/11 untuk gelembung manhwa — berlaku sama di
  // server; server tidak lagi mengarang override PSM sendiri.)
  const psm = /^(?:[1-9]|1[0-3])$/.test(psmRaw) ? psmRaw : '3';

  const accuracy = source.accuracy === 'high' || source.accuracy === 'fast'
    ? source.accuracy
    : 'balanced';
  const dpi = accuracy === 'high' ? '300' : accuracy === 'fast' ? '150' : '220';
  const autoTileTallStrips = !(source.autoTileTallStrips === false ||
    source.autoTileTallStrips === 'false' || source.autoTileTallStrips === '0');

  // Rumus preserve_interword_spaces persis seperti runOcrLocal di klien:
  // '0' bila centeredTextOptimization atau textAlignment==='center',
  // selain itu mengikuti preserveInterwordSpaces (default '1').
  const preserveFlag = source.preserveInterwordSpaces;
  const preserve = !(preserveFlag === false || preserveFlag === 'false' || preserveFlag === '0');
  const centered = source.centeredTextOptimization === true || source.centeredTextOptimization === 'true';
  const preserveSpaces = (centered || source.textAlignment === 'center')
    ? '0'
    : (preserve ? '1' : '0');

  return {
    language,
    psm,
    accuracy,
    dpi,
    autoTileTallStrips,
    preserveSpaces,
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

function leanBbox(bbox) {
  if (!bbox || typeof bbox !== 'object') return { x0: 0, y0: 0, x1: 0, y1: 0 };
  return {
    x0: Math.trunc(Number(bbox.x0) || 0),
    y0: Math.trunc(Number(bbox.y0) || 0),
    x1: Math.trunc(Number(bbox.x1) || 0),
    y1: Math.trunc(Number(bbox.y1) || 0)
  };
}

// Bentuk blok ramping (tanpa words/symbols/choices): cukup untuk analisis
// layout manga di klien (pengelompokan gelembung, urutan baca, perataan).
function toLeanBlocks(blocks) {
  if (!Array.isArray(blocks)) return [];
  const out = [];
  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue;
    const paragraphs = [];
    for (const paragraph of Array.isArray(block.paragraphs) ? block.paragraphs : []) {
      if (!paragraph || typeof paragraph !== 'object') continue;
      const lines = [];
      for (const line of Array.isArray(paragraph.lines) ? paragraph.lines : []) {
        if (!line || typeof line !== 'object') continue;
        const text = String(line.text || '').replace(/\s+$/g, '');
        if (!text.trim()) continue;
        lines.push({
          text,
          confidence: Math.round(Number(line.confidence) || 0),
          bbox: leanBbox(line.bbox)
        });
      }
      if (lines.length) {
        paragraphs.push({
          text: String(paragraph.text || lines.map((l) => l.text).join('\n')),
          confidence: Math.round(Number(paragraph.confidence) || 0),
          bbox: leanBbox(paragraph.bbox),
          lines
        });
      }
    }
    if (paragraphs.length) {
      out.push({
        text: String(block.text || paragraphs.map((p) => p.text).join('\n')),
        confidence: Math.round(Number(block.confidence) || 0),
        bbox: leanBbox(block.bbox),
        paragraphs
      });
    }
  }
  return out;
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
    lines,
    blocks: toLeanBlocks(safe.blocks)
  };
}

function offsetBboxY(bbox, offsetY) {
  return {
    x0: bbox.x0,
    y0: bbox.y0 + offsetY,
    x1: bbox.x1,
    y1: bbox.y1 + offsetY
  };
}

function offsetLeanBlocks(blocks, offsetY) {
  if (!offsetY) return blocks;
  return (blocks || []).map((block) => Object.assign({}, block, {
    bbox: offsetBboxY(block.bbox, offsetY),
    paragraphs: (block.paragraphs || []).map((paragraph) => Object.assign({}, paragraph, {
      bbox: offsetBboxY(paragraph.bbox, offsetY),
      lines: (paragraph.lines || []).map((line) => Object.assign({}, line, {
        bbox: offsetBboxY(line.bbox, offsetY)
      }))
    }))
  }));
}

function normalizeLineKey(text) {
  return String(text || '').trim().replace(/\s+/g, ' ');
}

function bboxOverlapRatio(a, b) {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const inter = ix * iy;
  const areaA = Math.max(1, (a.x1 - a.x0) * (a.y1 - a.y0));
  const areaB = Math.max(1, (b.x1 - b.x0) * (b.y1 - b.y0));
  return inter / Math.min(areaA, areaB);
}

// Gabungkan baris antar-tile strip tinggi: baris yang sama di zona overlap
// (teks sama + kotak tumpang tindih) hanya dipertahankan sekali.
function dedupeLines(lines) {
  const sorted = (lines || []).slice().sort((a, b) => (a.bbox.y0 - b.bbox.y0) || (a.bbox.x0 - b.bbox.x0));
  const out = [];
  for (const line of sorted) {
    const key = normalizeLineKey(line.text);
    if (!key) continue;
    const dup = out.find((existing) =>
      normalizeLineKey(existing.text) === key &&
      (bboxOverlapRatio(existing.bbox, line.bbox) > 0.45 ||
        (Math.abs(existing.bbox.x0 - line.bbox.x0) <= 4 && Math.abs(existing.bbox.y0 - line.bbox.y0) <= 4)));
    if (dup) {
      if (line.text.length > dup.text.length) {
        out[out.indexOf(dup)] = line;
      }
      continue;
    }
    out.push(line);
  }
  return out;
}

function blocksFromLines(lines) {
  return (lines || []).map((line) => ({
    text: line.text,
    confidence: line.confidence,
    bbox: line.bbox,
    paragraphs: [{
      text: line.text,
      confidence: line.confidence,
      bbox: line.bbox,
      lines: [{ text: line.text, confidence: line.confidence, bbox: line.bbox }]
    }]
  }));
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
    // Tiling strip tinggi dilewati untuk BMP karena sharp tidak bisa memotongnya.
    return { buffer, width: dims ? dims.width : 0, height: dims ? dims.height : 0, skipTile: true };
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
  // Paritas piksel dengan /ocr lokal: canvas klien sudah tegak (EXIF
  // diterapkan createImageBitmap) dan berlatar putih, jadi server tidak
  // memutar/meratakan apa pun. PNG diteruskan apa adanya; format lain
  // didekode ulang lossless ke PNG tanpa mengubah piksel.
  if (meta.format === 'png') {
    return { buffer, width, height };
  }
  try {
    const png = await sharp(buffer).png().toBuffer();
    return { buffer: png, width, height };
  } catch (err) {
    throw new Error('Gagal membaca gambar untuk OCR: ' + name + '.');
  }
}

const TILE_HEIGHT = 1600;
const TILE_OVERLAP = 320;

async function recognizePrepared(buffer, normalized, started) {
  return enqueue(async () => {
    const worker = await getWorker(normalized.language);
    await worker.setParameters({
      tessedit_pageseg_mode: normalized.psm,
      tessedit_char_whitelist: normalized.whitelist,
      tessedit_char_blacklist: normalized.blacklist,
      preserve_interword_spaces: normalized.preserveSpaces,
      user_defined_dpi: normalized.dpi
    });
    let result;
    try {
      result = await worker.recognize(buffer, {}, { text: true, blocks: true });
    } catch (err) {
      // GetJSONText/blocks bisa melempar pada skrip tertentu; ulangi teks saja.
      result = await worker.recognize(buffer, {}, { text: true, blocks: false });
    }
    return mapTesseractData(result && result.data, Date.now() - started);
  });
}

// Mencari baris potong bersih (gutter antar-gelembung) di pita sekitar titik
// ideal — cerminan findCleanCutRow di klien (sliceTallCanvasWithOffsets).
async function findCleanCutRow(pngBuffer, width, height, idealEnd, minEnd, maxEnd) {
  const clampedMin = Math.max(200, Math.floor(minEnd));
  const clampedMax = Math.min(height - 1, Math.floor(maxEnd));
  if (clampedMax <= clampedMin || width <= 0) return idealEnd;
  const bandH = clampedMax - clampedMin + 1;

  let raw;
  try {
    raw = await sharp(pngBuffer)
      .extract({ left: 0, top: clampedMin, width, height: bandH })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch (err) {
    return idealEnd;
  }
  const { data, info } = raw;
  const channels = info.channels || 4;
  const stepX = Math.max(2, Math.floor(width / 180));

  let bestY = idealEnd;
  let bestScore = Infinity;
  for (let dy = 0; dy < bandH; dy += 2) {
    const rowOffset = dy * width * channels;
    let inkCount = 0;
    let transitions = 0;
    let prevLum = -1;
    for (let x = 0; x < width; x += stepX) {
      const idx = rowOffset + x * channels;
      const lum = 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
      if (lum < 190) inkCount++;
      if (prevLum >= 0 && Math.abs(lum - prevLum) > 28) transitions++;
      prevLum = lum;
    }
    const absY = clampedMin + dy;
    const distPenalty = Math.abs(absY - idealEnd) * 0.015;
    const score = transitions * 2 + inkCount + distPenalty;
    if (score < bestScore) {
      bestScore = score;
      bestY = absY;
    }
  }
  return bestY;
}

async function sliceTallImage(pngBuffer, width, height) {
  if (height <= TILE_HEIGHT + 220) {
    return [{ buffer: pngBuffer, offsetY: 0 }];
  }
  const slices = [];
  let y = 0;
  while (y < height) {
    const remaining = height - y;
    let h = Math.min(TILE_HEIGHT, remaining);
    if (remaining > TILE_HEIGHT + 120) {
      const idealEnd = y + TILE_HEIGHT;
      const cutEnd = await findCleanCutRow(pngBuffer, width, height, idealEnd, idealEnd - 180, idealEnd + 100);
      h = Math.max(400, Math.min(remaining, cutEnd - y));
    }
    const buffer = await sharp(pngBuffer)
      .extract({ left: 0, top: y, width, height: h })
      .png()
      .toBuffer();
    slices.push({ buffer, offsetY: y });
    if (y + h >= height) break;
    y += Math.max(240, h - TILE_OVERLAP);
  }
  return slices;
}

function isTallStrip(width, height) {
  return height > 2200 && height / Math.max(1, width) > 2.2;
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

  let mapped;
  if (normalized.autoTileTallStrips && !prepared.skipTile && prepared.width > 0 &&
      isTallStrip(prepared.width, prepared.height)) {
    // Strip manhwa/webtoon panjang: OCR per tile 1600px (potongan di gutter),
    // lalu gabungkan dengan dedupe zona overlap — sama seperti engine lokal.
    const slices = await sliceTallImage(prepared.buffer, prepared.width, prepared.height);
    const tileResults = [];
    for (const slice of slices) {
      const tile = await recognizePrepared(slice.buffer, normalized, started);
      tileResults.push({
        confidence: tile.confidence,
        textLength: tile.text.trim().length,
        lines: tile.lines.map((line) => Object.assign({}, line, {
          bbox: offsetBboxY(line.bbox, slice.offsetY)
        })),
        blocks: offsetLeanBlocks(tile.blocks, slice.offsetY)
      });
    }

    const allLines = [];
    for (const tile of tileResults) allLines.push.apply(allLines, tile.lines);
    const lines = dedupeLines(allLines);
    const text = lines.length ? lines.map((line) => line.text).join('\n') + '\n' : '';
    const withText = tileResults.filter((tile) => tile.textLength > 0);
    const confidence = withText.length
      ? Math.round(withText.reduce((sum, tile) => sum + tile.confidence, 0) / withText.length)
      : 0;
    mapped = {
      text,
      confidence,
      durationMs: Math.round(Date.now() - started),
      charCount: text.length,
      wordCount: text.trim() ? text.trim().split(/\s+/).length : 0,
      lineCount: lines.length,
      lines,
      // Blok dibangun ulang per baris hasil dedupe; klien mengelompokkannya
      // kembali menjadi gelembung (analyzeCenteredLayoutAndFormat).
      blocks: blocksFromLines(lines)
    };
  } else {
    mapped = await recognizePrepared(prepared.buffer, normalized, started);
  }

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
  blocksFromLines,
  dedupeLines,
  extractLines,
  isSupportedOcrInput,
  isTallStrip,
  mapTesseractData,
  normalizeLanguageSpec,
  normalizeOcrSettings,
  resolveBundledLangDir,
  runOcrOnBuffer,
  shutdownOcrWorkers,
  toLeanBlocks
};
