import React, {useEffect, useState} from 'react';
import {
  ArrowRightLeft,
  Check,
  Copy,
  Download,
  FileCode2,
  FileJson,
  FileText,
  Image as ImageIcon,
  Languages,
  Server,
} from 'lucide-react';
import {
  downloadDocx,
  downloadHtml,
  downloadJson,
  downloadTxt,
  type ExportMetadata,
} from '../services/export';
import {
  fetchLibreTranslateLanguages,
  LIBRETRANSLATE_FALLBACK_LANGUAGES,
  mapOcrLangToLibreTranslate,
  translateWithLibreTranslate,
  type LibreTranslateLanguage,
} from '../services/libreTranslate';
import {
  computeTextMetrics,
  formatLineStartPrefix,
  stripLineStartPrefix,
} from '../services/ocrEngine';
import type {OcrSettings, TranslationMode} from '../services/settings';

interface TranslatePanelProps {
  sourceText: string;
  ocrLanguage: string;
  fileName: string;
  settings: OcrSettings;
  onUpdateSettings: (patch: Partial<OcrSettings>) => void;
  onApplyToMainText?: (translatedText: string) => void;
  onApplyToImage?: (translatedText: string) => void;
}

export const TranslatePanel: React.FC<TranslatePanelProps> = ({
  sourceText,
  ocrLanguage,
  fileName,
  settings,
  onUpdateSettings,
  onApplyToMainText,
  onApplyToImage,
}) => {
  const [languages, setLanguages] = useState<LibreTranslateLanguage[]>(
    LIBRETRANSLATE_FALLBACK_LANGUAGES,
  );
  const [sourceLang, setSourceLang] = useState<string>(() =>
    mapOcrLangToLibreTranslate(ocrLanguage),
  );
  const [targetLang, setTargetLang] = useState<string>(
    settings.libreTranslate.defaultTargetLang || 'id',
  );
  const [translatedText, setTranslatedText] = useState('');
  const [detectedNote, setDetectedNote] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showEndpointConfig, setShowEndpointConfig] = useState(false);

  useEffect(() => {
    setSourceLang(mapOcrLangToLibreTranslate(ocrLanguage));
  }, [ocrLanguage]);

  useEffect(() => {
    let active = true;
    fetchLibreTranslateLanguages(settings.libreTranslate.url)
      .then((list) => {
        if (active && list.length > 0) {
          setLanguages(list);
        }
      })
      .catch(() => {
        // Keep fallback language list silently until user translates or tests connection
      });
    return () => {
      active = false;
    };
  }, [settings.libreTranslate.url]);

  const handleTranslate = async () => {
    if (!sourceText.trim() || isTranslating) return;
    setError(null);
    setDetectedNote(null);
    setIsTranslating(true);

    try {
      const cleanSourceForTranslate = stripLineStartPrefix(sourceText);
      const res = await translateWithLibreTranslate({
        text: cleanSourceForTranslate,
        source: sourceLang,
        target: targetLang,
        baseUrl: settings.libreTranslate.url,
        apiKey: settings.libreTranslate.apiKey,
        mode: settings.libreTranslate.mode,
      });
      const outputText = settings.prefixNewlinesWithDashColon
        ? formatLineStartPrefix(res.translatedText)
        : res.translatedText;
      setTranslatedText(outputText);
      if (res.detectedLanguage?.language) {
        setDetectedNote(
          `Detected: ${res.detectedLanguage.language} (${Math.round(
            res.detectedLanguage.confidence,
          )}%)`,
        );
      } else if (res.notice) {
        setDetectedNote(res.notice);
      }
      onUpdateSettings({
        libreTranslate: {
          ...settings.libreTranslate,
          defaultTargetLang: targetLang,
        },
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'LibreTranslate request failed.',
      );
    } finally {
      setIsTranslating(false);
    }
  };

  const handleSwapLangs = () => {
    if (sourceLang === 'auto') return;
    const prevSource = sourceLang;
    setSourceLang(targetLang);
    setTargetLang(prevSource);
  };

  const handleCopy = async () => {
    if (!translatedText) return;
    await navigator.clipboard.writeText(translatedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const metrics = computeTextMetrics(translatedText);
  const exportMeta: ExportMetadata = {
    fileName: `${fileName} (${targetLang})`,
    language: `${sourceLang}->${targetLang}`,
    confidence: 100,
    durationMs: 0,
    ...metrics,
  };

  return (
    <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-4 space-y-3">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Languages className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
          <h3 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
            Translate OCR Result (LibreTranslate)
          </h3>
        </div>

        <button
          type="button"
          onClick={() => setShowEndpointConfig((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
        >
          <Server className="w-3.5 h-3.5" />
          <span className="font-mono text-[11px] truncate max-w-[180px]">
            {settings.libreTranslate.url}
          </span>
        </button>
      </div>

      {/* Inline Server Quick Config */}
      {showEndpointConfig && (
        <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label
              htmlFor="lt-inline-mode"
              className="block font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Translation Mode
            </label>
            <select
              id="lt-inline-mode"
              value={settings.libreTranslate.mode}
              onChange={(e) =>
                onUpdateSettings({
                  libreTranslate: {
                    ...settings.libreTranslate,
                    mode: e.target.value as TranslationMode,
                  },
                })
              }
              className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="auto">Auto (LibreTranslate + Fallback)</option>
              <option value="libretranslate">LibreTranslate Only</option>
              <option value="mymemory">MyMemory (No Server)</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="lt-inline-url"
              className="block font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              LibreTranslate Server URL
            </label>
            <input
              id="lt-inline-url"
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
              className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label
              htmlFor="lt-inline-key"
              className="block font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              API Key (optional)
            </label>
            <input
              id="lt-inline-key"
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
              placeholder="Leave blank for local server"
              className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
      )}

      {/* Language Selection + Translate CTA */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Source translation language"
          value={sourceLang}
          onChange={(e) => setSourceLang(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100"
        >
          <option value="auto">Auto Detect</option>
          {languages.map((l) => (
            <option key={`src-${l.code}`} value={l.code}>
              {l.name} ({l.code})
            </option>
          ))}
        </select>

        <button
          type="button"
          disabled={sourceLang === 'auto'}
          onClick={handleSwapLangs}
          aria-label="Swap translation languages"
          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
        >
          <ArrowRightLeft className="w-3.5 h-3.5" />
        </button>

        <select
          aria-label="Target translation language"
          value={targetLang}
          onChange={(e) => setTargetLang(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100"
        >
          {languages.map((l) => (
            <option key={`tgt-${l.code}`} value={l.code}>
              {l.name} ({l.code})
            </option>
          ))}
        </select>

        <button
          type="button"
          disabled={!sourceText.trim() || isTranslating}
          onClick={() => void handleTranslate()}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-700 text-white hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-45 transition-colors whitespace-nowrap"
        >
          <Languages className="w-3.5 h-3.5" />
          {isTranslating ? 'Translating...' : 'Translate'}
        </button>

        {detectedNote && (
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {detectedNote}
          </span>
        )}
      </div>

      {error && (
        <div className="p-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 leading-relaxed">
          {error}
        </div>
      )}

      {translatedText && (
        <div className="space-y-2.5">
          <textarea
            value={translatedText}
            onChange={(e) => setTranslatedText(e.target.value)}
            rows={7}
            aria-label="Translated text output"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-sm font-mono leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-indigo-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Translation
                  </>
                )}
              </button>

              {onApplyToMainText && (
                <button
                  type="button"
                  onClick={() => onApplyToMainText(translatedText)}
                  className="px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Use as Main Text
                </button>
              )}

              {onApplyToImage && (
                <button
                  type="button"
                  onClick={() => onApplyToImage(translatedText)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-indigo-700 text-white hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-700"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Typeset onto Image
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  downloadTxt(translatedText, `${fileName}-${targetLang}`)
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <FileText className="w-3 h-3" />
                TXT
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadHtml(
                    translatedText,
                    exportMeta,
                    `${fileName}-${targetLang}`,
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <FileCode2 className="w-3 h-3" />
                HTML
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadDocx(
                    translatedText,
                    exportMeta,
                    `${fileName}-${targetLang}`,
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Download className="w-3 h-3" />
                DOCX
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadJson(
                    translatedText,
                    exportMeta,
                    `${fileName}-${targetLang}`,
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <FileJson className="w-3 h-3" />
                JSON
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
