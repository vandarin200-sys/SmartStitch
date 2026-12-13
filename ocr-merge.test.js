'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('./server');

const ROOT = __dirname;

let server;
let baseUrl;

test.before(async () => {
  server = createApp();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

test.after(async () => {
  try {
    const { shutdownOcrWorkers } = require('./lib/ocr');
    await shutdownOcrWorkers();
  } catch (err) { /* engine belum pernah dipakai */ }
  if (!server) return;
  await new Promise((resolve) => server.close(resolve));
  server = null;
});

async function get(pathname) {
  const res = await fetch(baseUrl + pathname);
  const text = await res.text();
  return { res, text };
}

test('halaman utama memuat sistem tab SmartStitch/OCR', async () => {
  const { res, text } = await get('/');
  assert.equal(res.status, 200);
  assert.match(text, /class="tool-tab[^"]*"[^>]*data-tool="smartstitch"/);
  assert.match(text, /class="tool-tab[^"]*"[^>]*data-tool="ocr"/);
  assert.match(text, /id="tool-smartstitch"/);
  assert.match(text, /id="tool-ocr"[^>]*hidden/);
  assert.match(text, /<iframe[^>]*id="ocrFrame"/);
  assert.match(text, /<script src="\.\/tool-tabs\.js"><\/script>/);
  assert.match(text, /<script src="\.\/app\.js"><\/script>/);
});

test('/api/config mengumumkan kedua alat', async () => {
  const { res, text } = await get('/api/config');
  assert.equal(res.status, 200);
  const config = JSON.parse(text);
  assert.equal(config.tools.smartstitch.path, '/');
  assert.equal(config.tools.ocr.path, '/ocr/');
  assert.equal(config.ocr.path, '/ocr/');
});

test('/ocr/ dan /ocr menyajikan aplikasi VAN-OCR hasil build', async () => {
  for (const url of ['/ocr/', '/ocr']) {
    const { res, text } = await get(url);
    assert.equal(res.status, 200, url);
    assert.match(text, /VAN OCR/);
    const script = text.match(/src="(\/ocr\/assets\/[^"]+\.js)"/);
    assert.ok(script, 'index OCR mereferensikan bundle /ocr/assets');
    const bundle = await get(script[1]);
    assert.equal(bundle.res.status, 200, script[1]);
    assert.ok(bundle.text.length > 100000, 'bundle hasil build terisi');
    assert.ok(bundle.text.includes('vendor/tesseract/worker.min.js'), 'worker Tesseract relatif terhadap base /ocr/');
    assert.ok(bundle.text.includes('/ocr/sw.js'), 'service worker terdaftar dari /ocr/');
    assert.ok(!bundle.text.includes('"/vendor/'), 'tidak ada path vendor absolut di root');
  }
});

test('aset Tesseract VAN-OCR tersaji dengan MIME yang benar', async () => {
  const wasm = await fetch(baseUrl + '/ocr/vendor/tesseract/tesseract-core-simd-lstm.wasm');
  assert.equal(wasm.status, 200);
  assert.match(wasm.headers.get('content-type') || '', /application\/wasm/);
  await wasm.body.cancel();

  const lang = await fetch(baseUrl + '/ocr/vendor/tesseract/lang-data/ind.traineddata.gz');
  assert.equal(lang.status, 200);
  assert.match(lang.headers.get('content-type') || '', /application\/gzip/);
  await lang.body.cancel();

  const manifest = await get('/ocr/manifest.webmanifest');
  assert.equal(manifest.res.status, 200);
  const parsed = JSON.parse(manifest.text);
  assert.equal(parsed.scope, '/ocr/');
  assert.equal(parsed.start_url, '/ocr/');
  assert.ok(parsed.icons.every((icon) => icon.src.startsWith('/ocr/')));
});

test('source VAN-OCR dan hasil build lengkap di repo', () => {
  const required = [
    'ocr/src/App.tsx',
    'ocr/src/components/ImageWorkspaceView.tsx',
    'ocr/src/components/BatchOcrView.tsx',
    'ocr/src/components/DashboardView.tsx',
    'ocr/src/components/HistoryView.tsx',
    'ocr/src/components/SettingsView.tsx',
    'ocr/src/services/ocrEngine.ts',
    'ocr/public/vendor/tesseract/worker.min.js',
    'public/ocr/index.html',
    'public/ocr/sw.js',
    'public/ocr/vendor/tesseract/lang-data/eng.traineddata.gz',
    'public/ocr/vendor/tesseract/lang-data/ind.traineddata.gz',
    'public/tool-tabs.js'
  ];
  for (const file of required) {
    assert.ok(fs.existsSync(path.join(ROOT, file)), file + ' harus ada');
  }
  const viteConfig = fs.readFileSync(path.join(ROOT, 'ocr/vite.config.ts'), 'utf8');
  assert.match(viteConfig, /base: '\/ocr\/'/);
  assert.match(viteConfig, /outDir: '\.\.\/public\/ocr'/);
});

test('lib/ocr: validasi bahasa, format, dan pemetaan hasil Tesseract', () => {
  const ocr = require('./lib/ocr');
  assert.equal(ocr.isSupportedOcrInput('foto.JPG'), true);
  assert.equal(ocr.isSupportedOcrInput('foto.bmp'), true);
  assert.equal(ocr.isSupportedOcrInput('arsip.psd'), false);
  assert.equal(ocr.normalizeLanguageSpec('eng+ind'), 'eng+ind');
  assert.throws(() => ocr.normalizeLanguageSpec('eng+zzz'), /Bahasa OCR tidak didukung/);
  assert.throws(() => ocr.normalizeLanguageSpec(''), /belum dipilih/);
  assert.equal(ocr.normalizeOcrSettings({ language: 'ind', psm: '99', accuracy: 'high' }).psm, '3');
  assert.equal(ocr.normalizeOcrSettings({ language: 'ind', accuracy: 'high' }).dpi, '300');

  // Paritas /ocr: PSM dari pengaturan dipakai apa adanya — server tidak
  // mengarang override. Pengaturan manga yang benar (jpn_vert+5, kor+11)
  // dikirim klien dan berlaku sama di server.
  assert.equal(ocr.normalizeOcrSettings({ language: 'jpn_vert' }).psm, '3');
  assert.equal(ocr.normalizeOcrSettings({ language: 'jpn_vert', psm: '5' }).psm, '5');
  assert.equal(ocr.normalizeOcrSettings({ language: 'kor', psm: '11' }).psm, '11');
  assert.equal(ocr.normalizeOcrSettings({ language: 'kor' }).psm, '3');
  assert.equal(ocr.normalizeOcrSettings({ language: 'eng' }).psm, '3');
  // preserve_interword_spaces mengikuti rumus lokal runOcrLocal persis.
  assert.equal(ocr.normalizeOcrSettings({}).preserveSpaces, '1');
  assert.equal(ocr.normalizeOcrSettings({ centeredTextOptimization: true }).preserveSpaces, '0');
  assert.equal(ocr.normalizeOcrSettings({ textAlignment: 'center' }).preserveSpaces, '0');
  assert.equal(ocr.normalizeOcrSettings({ preserveInterwordSpaces: false }).preserveSpaces, '0');
  assert.equal(ocr.normalizeOcrSettings({ preserveInterwordSpaces: 'false' }).preserveSpaces, '0');
  assert.equal(ocr.normalizeOcrSettings({ preserveInterwordSpaces: true }).preserveSpaces, '1');
  assert.equal(ocr.normalizeOcrSettings({}).autoTileTallStrips, true);
  assert.equal(ocr.normalizeOcrSettings({ autoTileTallStrips: 'false' }).autoTileTallStrips, false);
  assert.equal(ocr.isTallStrip(700, 3600), true);
  assert.equal(ocr.isTallStrip(1700, 1250), false);

  // Blok ramping untuk analisis layout di klien (words/symbols dibuang).
  const lean = ocr.toLeanBlocks([{
    text: 'HALO\n', confidence: 90, bbox: { x0: 1, y0: 2, x1: 50, y1: 20 },
    paragraphs: [{
      text: 'HALO\n', confidence: 90, bbox: { x0: 1, y0: 2, x1: 50, y1: 20 },
      lines: [{
        text: 'HALO\n', confidence: 91, bbox: { x0: 1, y0: 2, x1: 50, y1: 20 },
        words: [{ text: 'HALO', symbols: [{ text: 'H' }] }]
      }]
    }]
  }]);
  assert.equal(lean[0].paragraphs[0].lines[0].text, 'HALO');
  assert.equal(lean[0].paragraphs[0].lines[0].words, undefined);

  // Dedupe baris overlap antar-tile strip tinggi.
  const deduped = ocr.dedupeLines([
    { text: 'SAMA', confidence: 90, bbox: { x0: 10, y0: 100, x1: 200, y1: 140 } },
    { text: 'SAMA', confidence: 95, bbox: { x0: 10, y0: 100, x1: 200, y1: 140 } },
    { text: 'LAIN', confidence: 88, bbox: { x0: 10, y0: 200, x1: 200, y1: 240 } }
  ]);
  assert.deepEqual(deduped.map((l) => l.text), ['SAMA', 'LAIN']);
  assert.equal(ocr.blocksFromLines(deduped)[0].paragraphs[0].lines[0].text, 'SAMA');

  const mapped = ocr.mapTesseractData({
    text: 'HALO DUNIA\nBARIS KEDUA\n',
    confidence: 92.4,
    blocks: [{
      paragraphs: [{
        lines: [
          { text: 'HALO DUNIA\n', confidence: 95, bbox: { x0: 1, y0: 2, x1: 100, y1: 20 } },
          { text: 'BARIS KEDUA\n', confidence: 89, bbox: { x0: 1, y0: 30, x1: 90, y1: 48 } }
        ]
      }]
    }]
  }, 123);
  assert.equal(mapped.confidence, 92);
  assert.equal(mapped.lineCount, 2);
  assert.equal(mapped.wordCount, 4);
  assert.equal(mapped.lines[1].bbox.y0, 30);
});

test('endpoint OCR serverless terdaftar di config dan permukaan API', async () => {
  const { text } = await get('/api/config');
  const config = JSON.parse(text);
  assert.equal(config.ocr.engine, 'serverless');
  assert.equal(config.ocr.presign, '/api/ocr-presign');
  assert.equal(config.ocr.process, '/api/ocr-process');
  assert.ok(config.ocr.languages.includes('ind'));
  assert.deepEqual(config.ocr.bundledLanguages, ['eng', 'ind']);
  assert.ok(config.ocr.maxFiles >= 1);

  for (const file of ['api/ocr.js', 'api/ocr-presign.js', 'api/ocr-process.js', 'lib/ocr.js']) {
    assert.ok(fs.existsSync(path.join(ROOT, file)), file);
  }
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  assert.equal(vercel.functions['api/ocr-process.js'].maxDuration, 300);
  assert.match(vercel.functions['api/ocr-process.js'].includeFiles, /lang-data/);
});

test('POST /api/ocr tanpa berkas dan bahasa invalid ditolak 400', async () => {
  const form = new FormData();
  form.append('language', 'eng');
  let res = await fetch(baseUrl + '/api/ocr', { method: 'POST', body: form });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /Tidak ada gambar/);

  const sharp = require('sharp');
  const png = await sharp({
    create: { width: 20, height: 20, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } }
  }).png().toBuffer();
  const badLang = new FormData();
  badLang.append('files', new Blob([png], { type: 'image/png' }), 'a.png');
  badLang.append('language', 'zzz');
  res = await fetch(baseUrl + '/api/ocr', { method: 'POST', body: badLang });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /Bahasa OCR tidak didukung/);
});

test('POST /api/ocr-presign menolak format non-OCR atau 503 bila R2 mati', async () => {
  const res = await fetch(baseUrl + '/api/ocr-presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ files: [{ name: 'arsip.psd', size: 100, relativePath: 'arsip.psd' }] })
  });
  const body = await res.text();
  if (res.status === 503) {
    assert.match(body, /R2 belum dikonfigurasi/);
  } else {
    assert.equal(res.status, 400);
    assert.match(body, /Format tidak didukung/);
  }
});

test('bundle VAN-OCR memakai alur serverless sebagai default', () => {
  const assetsDir = path.join(ROOT, 'public', 'ocr', 'assets');
  const js = fs.readdirSync(assetsDir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8'))
    .join('\n');
  for (const needle of ['/api/ocr-presign', '/api/ocr-process', '/api/upload-cleanup', 'Server OCR tidak terjangkau']) {
    assert.ok(js.includes(needle), 'bundle memuat ' + needle);
  }
  const settings = fs.readFileSync(path.join(ROOT, 'ocr/src/services/settings.ts'), 'utf8');
  assert.match(settings, /engine: 'server'/);
});

test('OCR serverless nyata membaca teks (gated OCR_SERVER_TEST=1)', { skip: !process.env.OCR_SERVER_TEST }, async () => {
  const sharp = require('sharp');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="160">' +
    '<rect width="700" height="160" fill="white"/>' +
    '<text x="30" y="95" font-family="Arial" font-size="52" fill="black">HELLO OCR</text></svg>';
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  const form = new FormData();
  form.append('files', new Blob([png], { type: 'image/png' }), 'hello.png');
  form.append('language', 'eng');
  const res = await fetch(baseUrl + '/api/ocr', { method: 'POST', body: form });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.engine, 'serverless');
  assert.equal(body.results[0].status, 'done');
  assert.match(body.results[0].text, /HELLO/);
  assert.ok(body.results[0].lines.length >= 1);
  assert.ok(body.results[0].blocks.length >= 1, 'blok terstruktur untuk analisis manga di klien');
});

test('OCR serverless strip manhwa tinggi: tiling + dedupe (gated OCR_SERVER_TEST=1)', { skip: !process.env.OCR_SERVER_TEST }, async () => {
  const sharp = require('sharp');
  const texts = ['PART ONE OPENING LINE', 'PART TWO MIDDLE LINE', 'PART THREE CLOSING LINE'];
  const ys = [300, 1800, 3300];
  const rows = texts.map((t, i) => '<text x="40" y="' + ys[i] + '" font-family="Arial" font-size="44" fill="black">' + t + '</text>').join('');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="3600"><rect width="700" height="3600" fill="white"/>' + rows + '</svg>';
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  const form = new FormData();
  form.append('files', new Blob([png], { type: 'image/png' }), 'manhwa-strip.png');
  form.append('language', 'eng');
  const res = await fetch(baseUrl + '/api/ocr-process', { method: 'POST', body: form });
  assert.equal(res.status, 200);
  const body = await res.json();
  const result = body.results[0];
  assert.equal(result.status, 'done');
  assert.equal(result.height, 3600);
  assert.deepEqual(result.lines.map((l) => l.text), texts);
  assert.ok(result.blocks.length >= 3);
  assert.ok(result.blocks.every((b) => b.paragraphs[0].lines[0].bbox));
});

test('prefix "-:" masuk per baris: fallback dipecah per kalimat dan grup blok tidak lintas paragraf', () => {
  const engine = fs.readFileSync(path.join(ROOT, 'ocr/src/services/ocrEngine.ts'), 'utf8');
  // Fallback teks polos: segmen dipotong pada akhir kalimat, bukan hanya baris kosong.
  assert.match(engine, /hasTerminalSentenceStop\(joined\)/);
  // Analisis blok: baris dari paragraf berbeda (gelembung berbeda) tidak digabung.
  assert.match(engine, /line\.paraId !== last\.paraId/);
  assert.match(engine, /paraId,/);
});

test('paritas /ocr: hasil mentah server identik dengan parameter lokal (gated OCR_SERVER_TEST=1)', { skip: !process.env.OCR_SERVER_TEST }, async () => {
  const sharp = require('sharp');
  const { createWorker, OEM } = require('tesseract.js');
  const ocr = require('./lib/ocr');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="300"><rect width="900" height="300" fill="white"/>' +
    '<text x="40" y="110" font-family="Arial" font-size="44" fill="black">PARITY CHECK LINE ONE</text>' +
    '<text x="40" y="200" font-family="Arial" font-size="44" fill="black">PARITY CHECK LINE TWO</text></svg>';
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  const settings = { language: 'eng', psm: '3', accuracy: 'balanced', whitelist: '', blacklist: '', preserveInterwordSpaces: true, centeredTextOptimization: true, textAlignment: 'auto' };

  // Cara /ocr lokal menjalankan Tesseract (worker + setParameters yang sama):
  const langDir = ocr.resolveBundledLangDir();
  const worker = await createWorker('eng', OEM.LSTM_ONLY, { langPath: langDir, gzip: true, cacheMethod: 'none' });
  await worker.setParameters({
    tessedit_pageseg_mode: settings.psm,
    tessedit_char_whitelist: '',
    tessedit_char_blacklist: '',
    preserve_interword_spaces: '0', // centeredTextOptimization=true pada lokal
    user_defined_dpi: '220'
  });
  const local = await worker.recognize(png, {}, { text: true, blocks: true });
  await worker.terminate();

  const viaServer = await ocr.runOcrOnBuffer(png, settings, 'parity.png');
  assert.equal(viaServer.text, local.data.text);
  assert.equal(viaServer.confidence, Math.round(local.data.confidence));
});

test('klien memakai analisis layout lokal pada blok server (bukan gabung baris polos)', () => {
  const engine = fs.readFileSync(path.join(ROOT, 'ocr/src/services/ocrEngine.ts'), 'utf8');
  assert.match(engine, /analyzeCenteredLayoutAndFormat\(\s*item\.blocks/);
  assert.match(engine, /autoTileTallStrips: settings\.autoTileTallStrips/);
  assert.match(engine, /preserveInterwordSpaces: settings\.preserveInterwordSpaces/);
  assert.match(engine, /centeredTextOptimization: settings\.centeredTextOptimization/);
  assert.match(engine, /sliceTallCanvasWithOffsets\(imageSource, 1600, 320\)/);
  assert.match(engine, /mergeSliceTexts\(/);
});
