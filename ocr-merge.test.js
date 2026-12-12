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
