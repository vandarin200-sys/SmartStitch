import React, {useState} from 'react';
import {Check, Download, HardDrive, Languages, RotateCcw, Server, Trash2} from 'lucide-react';
import {
  fetchLibreTranslateLanguages,
  LIBRETRANSLATE_FALLBACK_LANGUAGES,
} from '../services/libreTranslate';
import {
  prefetchLanguagePack,
  removeCachedLanguagePack,
} from '../services/ocrEngine';
import {
  DEFAULT_LIBRETRANSLATE,
  DEFAULT_PREPROCESSING,
  DEFAULT_SETTINGS,
  PSM_OPTIONS,
  SUPPORTED_LANGUAGES,
  type OcrAccuracy,
  type OcrSettings,
  type TextAlignment,
  type TranslationMode,
} from '../services/settings';

interface SettingsViewProps {
  settings: OcrSettings;
  cachedLanguages: Set<string>;
  onUpdateSettings: (patch: Partial<OcrSettings>) => void;
  onRefreshCachedLanguages: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  cachedLanguages,
  onUpdateSettings,
  onRefreshCachedLanguages,
}) => {
  const [downloadingLang, setDownloadingLang] = useState<string | null>(null);
  const [packError, setPackError] = useState<string | null>(null);
  const [ltTesting, setLtTesting] = useState(false);
  const [ltStatus, setLtStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const selectedLangs = settings.language.split('+').filter(Boolean);

  const toggleLanguageInMulti = (code: string) => {
    const exists = selectedLangs.includes(code);
    if (exists && selectedLangs.length === 1) return;
    const next = exists
      ? selectedLangs.filter((c) => c !== code)
      : [...selectedLangs, code];
    onUpdateSettings({language: next.join('+')});
  };

  const handleDownloadPack = async (code: string) => {
    setPackError(null);
    setDownloadingLang(code);
    try {
      await prefetchLanguagePack(code);
      await onRefreshCachedLanguages();
    } catch (err) {
      setPackError(
        err instanceof Error
          ? err.message
          : 'Failed to download language pack.',
      );
    } finally {
      setDownloadingLang(null);
    }
  };

  const handleRemovePack = async (code: string) => {
    await removeCachedLanguagePack(code);
    await onRefreshCachedLanguages();
  };

  return (
    <div className="space-y-8 max-w-4xl mx-auto">
      {/* Recognition Engine Parameters */}
      <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-6 space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              OCR Engine Parameters
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Preferences are stored locally in LocalStorage and applied to single and batch OCR jobs.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({
                ...DEFAULT_SETTINGS,
                theme: settings.theme,
                preprocessing: {...DEFAULT_PREPROCESSING},
                libreTranslate: {...DEFAULT_LIBRETRANSLATE},
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset All Defaults
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Accuracy */}
          <div>
            <label
              htmlFor="setting-accuracy"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              OCR Accuracy & DPI Target
            </label>
            <select
              id="setting-accuracy"
              value={settings.accuracy}
              onChange={(e) =>
                onUpdateSettings({accuracy: e.target.value as OcrAccuracy})
              }
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              <option value="fast">Fast (150 DPI · Quick Pass)</option>
              <option value="balanced">Balanced (220 DPI · Recommended)</option>
              <option value="high">High Accuracy (300 DPI · Dense Text)</option>
            </select>
          </div>

          {/* Page Segmentation Mode */}
          <div>
            <label
              htmlFor="setting-psm"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Page Segmentation Mode (PSM)
            </label>
            <select
              id="setting-psm"
              value={settings.psm}
              onChange={(e) => onUpdateSettings({psm: e.target.value})}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              {PSM_OPTIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  PSM {p.value}: {p.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {PSM_OPTIONS.find((p) => p.value === settings.psm)?.description}
            </p>
          </div>

          {/* Whitelist */}
          <div>
            <label
              htmlFor="setting-whitelist"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Character Whitelist (optional)
            </label>
            <input
              id="setting-whitelist"
              type="text"
              value={settings.whitelist}
              onChange={(e) => onUpdateSettings({whitelist: e.target.value})}
              placeholder="e.g. 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          {/* Blacklist */}
          <div>
            <label
              htmlFor="setting-blacklist"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Character Blacklist (optional)
            </label>
            <input
              id="setting-blacklist"
              type="text"
              value={settings.blacklist}
              onChange={(e) => onUpdateSettings({blacklist: e.target.value})}
              placeholder="Characters to ignore, e.g. |~`"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          {/* Default Result Text Alignment */}
          <div>
            <label
              htmlFor="setting-text-align"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Default Text Alignment
            </label>
            <select
              id="setting-text-align"
              value={settings.textAlignment}
              onChange={(e) =>
                onUpdateSettings({
                  textAlignment: e.target.value as TextAlignment,
                })
              }
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              <option value="auto">Auto-Detect (Centered / Left / Right)</option>
              <option value="left">Always Left (Rata Kiri)</option>
              <option value="center">Always Center (Rata Tengah)</option>
              <option value="right">Always Right (Rata Kanan)</option>
            </select>
          </div>

          {/* Max Image Dimension */}
          <div>
            <label
              htmlFor="setting-maxdim"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Max Processing Dimension ({settings.maxDimension}px)
            </label>
            <input
              id="setting-maxdim"
              type="range"
              min={1200}
              max={4200}
              step={200}
              value={settings.maxDimension}
              onChange={(e) =>
                onUpdateSettings({maxDimension: Number(e.target.value)})
              }
              className="w-full accent-indigo-700"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Safely resizes ultra-high-resolution images to keep browser memory stable.
            </p>
          </div>

          {/* Boolean toggles */}
          <div className="space-y-3 pt-1">
            <label className="flex items-start gap-2.5 cursor-pointer text-sm text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={settings.preserveInterwordSpaces}
                onChange={(e) =>
                  onUpdateSettings({preserveInterwordSpaces: e.target.checked})
                }
                className="mt-1 rounded border-slate-300 dark:border-slate-600 text-indigo-700 focus:ring-indigo-600"
              />
              <span>
                <span className="font-medium block">
                  Preserve Interword Spaces
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Maintains horizontal spacing and column alignment across paragraphs.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer text-sm text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={settings.autoSaveHistory}
                onChange={(e) =>
                  onUpdateSettings({autoSaveHistory: e.target.checked})
                }
                className="mt-1 rounded border-slate-300 dark:border-slate-600 text-indigo-700 focus:ring-indigo-600"
              />
              <span>
                <span className="font-medium block">
                  Auto-Save Extractions to History
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Stores image preview and extracted text locally in IndexedDB.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer text-sm text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={settings.comicCleanup}
                onChange={(e) =>
                  onUpdateSettings({comicCleanup: e.target.checked})
                }
                className="mt-1 rounded border-slate-300 dark:border-slate-600 text-indigo-700 focus:ring-indigo-600"
              />
              <span>
                <span className="font-medium block">
                  Comic / Manga Text Cleanup
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Removes CJK inter-character spacing artifacts and stray panel border symbols after OCR.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer text-sm text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={settings.autoTileTallStrips}
                onChange={(e) =>
                  onUpdateSettings({autoTileTallStrips: e.target.checked})
                }
                className="mt-1 rounded border-slate-300 dark:border-slate-600 text-indigo-700 focus:ring-indigo-600"
              />
              <span>
                <span className="font-medium block">
                  Auto-Slice Tall Webtoon / Manhwa Strips
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Splits ultra-tall vertical comic strips into overlapping windows so text stays sharp during OCR.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2.5 cursor-pointer text-sm text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={settings.centeredTextOptimization}
                onChange={(e) =>
                  onUpdateSettings({
                    centeredTextOptimization: e.target.checked,
                  })
                }
                className="mt-1 rounded border-slate-300 dark:border-slate-600 text-indigo-700 focus:ring-indigo-600"
              />
              <span>
                <span className="font-medium block">
                  Centered Text Layout Optimization
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Groups centered lines in posters, titles, and speech bubbles cleanly without spurious indentation spaces.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer text-sm text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={settings.prefixNewlinesWithDashColon}
                onChange={(e) =>
                  onUpdateSettings({
                    prefixNewlinesWithDashColon: e.target.checked,
                  })
                }
                className="mt-1 rounded border-slate-300 dark:border-slate-600 text-indigo-700 focus:ring-indigo-600"
              />
              <span>
                <span className="font-medium block">
                  Prefix Every New Line with &quot;-: &quot;
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Automatically starts every OCR line and every Enter / newline with &quot;-: &quot; at the beginning of text.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer text-sm text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={settings.singleLinePerBubble}
                onChange={(e) =>
                  onUpdateSettings({
                    singleLinePerBubble: e.target.checked,
                  })
                }
                className="mt-1 rounded border-slate-300 dark:border-slate-600 text-indigo-700 focus:ring-indigo-600"
              />
              <span>
                <span className="font-medium block">
                  1 Bubble = 1 Line / 1 Sentence (Manga &amp; Manhwa)
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Joins wrapped lines inside each speech bubble into one single sentence separated by 1 Enter between bubbles.
                </span>
              </span>
            </label>
          </div>
        </div>
      </section>

      {/* OCR Engine: Serverless (SmartStitch) / Local browser */}
      <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            OCR Engine
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Serverless follows the SmartStitch flow: presigned upload to Cloudflare R2, then the
            Vercel function <span className="font-mono">/api/ocr-process</span> runs Tesseract.
            If the server is unreachable, VAN-OCR automatically falls back to the local engine.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className={`flex items-start gap-3 rounded-xl border px-4 py-3 cursor-pointer transition-colors ${
            settings.engine === 'server'
              ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/40'
              : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
          }`}>
            <input
              type="radio"
              name="ocr-engine"
              checked={settings.engine === 'server'}
              onChange={() => onUpdateSettings({engine: 'server'})}
              className="mt-0.5 accent-indigo-700"
            />
            <span>
              <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Server className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
                Serverless (recommended)
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400 mt-1">
                <span className="font-mono">/api/ocr-presign</span> → R2 → <span className="font-mono">/api/ocr-process</span> ·
                best for large images and batch jobs; local fallback stays available offline.
              </span>
            </span>
          </label>

          <label className={`flex items-start gap-3 rounded-xl border px-4 py-3 cursor-pointer transition-colors ${
            settings.engine === 'local'
              ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/40'
              : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
          }`}>
            <input
              type="radio"
              name="ocr-engine"
              checked={settings.engine === 'local'}
              onChange={() => onUpdateSettings({engine: 'local'})}
              className="mt-0.5 accent-indigo-700"
            />
            <span>
              <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <HardDrive className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
                Local (browser)
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400 mt-1">
                Tesseract.js runs 100% in this browser with zero uploads — fully offline, slower on large images.
              </span>
            </span>
          </label>
        </div>
      </section>

      {/* Languages & Offline Language Packs */}
      <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            OCR Languages & Offline Packs
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Select one or multiple active languages ({settings.language}). Bundled and cached packs work with zero internet access.
          </p>
        </div>

        {packError && (
          <p className="text-xs text-red-600 dark:text-red-400">{packError}</p>
        )}

        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          {SUPPORTED_LANGUAGES.map((lang) => {
            const isActive = selectedLangs.includes(lang.code);
            const isCached = cachedLanguages.has(lang.code);
            const isDownloading = downloadingLang === lang.code;

            return (
              <div
                key={lang.code}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900"
              >
                <label className="flex items-center gap-3 cursor-pointer min-w-[200px]">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={() => toggleLanguageInMulti(lang.code)}
                    className="rounded border-slate-300 dark:border-slate-600 text-indigo-700 focus:ring-indigo-600"
                  />
                  <div>
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {lang.name}
                    </span>
                    <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                      {lang.nativeName} ·{' '}
                      <span className="font-mono">{lang.code}</span>
                    </span>
                  </div>
                </label>

                <div className="flex items-center gap-3 text-xs">
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {lang.approxSizeMB}
                  </span>

                  {lang.bundled ? (
                    <span className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-400 font-medium">
                      <Check className="w-3.5 h-3.5" />
                      Bundled Offline
                    </span>
                  ) : isCached ? (
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-400 font-medium">
                        <Check className="w-3.5 h-3.5" />
                        Cached Offline
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleRemovePack(lang.code)}
                        aria-label={`Remove cached ${lang.name} pack`}
                        className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isDownloading}
                      onClick={() => void handleDownloadPack(lang.code)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {isDownloading ? 'Caching...' : 'Cache Offline'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* LibreTranslate Integration */}
      <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Languages className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
              LibreTranslate Translation Server
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Connect to a local self-hosted or compatible LibreTranslate instance to translate OCR results.
            </p>
          </div>
          <button
            type="button"
            disabled={ltTesting}
            onClick={async () => {
              setLtTesting(true);
              setLtStatus(null);
              try {
                const langs = await fetchLibreTranslateLanguages(
                  settings.libreTranslate.url,
                );
                setLtStatus({
                  ok: true,
                  message: `Connected · ${langs.length} languages available`,
                });
              } catch (err) {
                setLtStatus({
                  ok: false,
                  message:
                    err instanceof Error ? err.message : 'Connection failed.',
                });
              } finally {
                setLtTesting(false);
              }
            }}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            {ltTesting ? 'Testing...' : 'Test Connection'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="lt-mode"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Translation Mode
            </label>
            <select
              id="lt-mode"
              value={settings.libreTranslate.mode}
              onChange={(e) =>
                onUpdateSettings({
                  libreTranslate: {
                    ...settings.libreTranslate,
                    mode: e.target.value as TranslationMode,
                  },
                })
              }
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              <option value="auto">Auto (LibreTranslate + Fallback)</option>
              <option value="libretranslate">LibreTranslate Only</option>
              <option value="mymemory">MyMemory (No Server Needed)</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="lt-url"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              LibreTranslate Server URL
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="lt-url"
                type="url"
                value={settings.libreTranslate.url}
                onChange={(e) =>
                  onUpdateSettings({
                    libreTranslate: {
                      ...settings.libreTranslate,
                      url: e.target.value,
                    },
                  })
                }
                placeholder="http://localhost:5000"
                className="flex-1 min-w-[200px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    libreTranslate: {
                      ...settings.libreTranslate,
                      url: 'http://localhost:5000',
                    },
                  })
                }
                className="px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Localhost
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    libreTranslate: {
                      ...settings.libreTranslate,
                      url: 'https://libretranslate.com',
                    },
                  })
                }
                className="px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                LibreTranslate.com
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="lt-target"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Default Target Language
            </label>
            <select
              id="lt-target"
              value={settings.libreTranslate.defaultTargetLang}
              onChange={(e) =>
                onUpdateSettings({
                  libreTranslate: {
                    ...settings.libreTranslate,
                    defaultTargetLang: e.target.value,
                  },
                })
              }
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              {LIBRETRANSLATE_FALLBACK_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name} ({l.code})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="lt-apikey"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              API Key (optional — only if your LibreTranslate server requires one)
            </label>
            <input
              id="lt-apikey"
              type="password"
              value={settings.libreTranslate.apiKey}
              onChange={(e) =>
                onUpdateSettings({
                  libreTranslate: {
                    ...settings.libreTranslate,
                    apiKey: e.target.value,
                  },
                })
              }
              placeholder="Optional LibreTranslate API key"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>
        </div>

        {ltStatus && (
          <p
            className={`text-xs font-medium ${
              ltStatus.ok
                ? 'text-indigo-700 dark:text-indigo-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {ltStatus.message}
          </p>
        )}

        <div className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
          Run LibreTranslate locally with Docker:{' '}
          <code className="font-mono text-slate-800 dark:text-slate-200">
            docker run -ti --rm -p 5000:5000 libretranslate/libretranslate
          </code>
        </div>
      </section>
    </div>
  );
};
