import React from 'react';
import {Archive, Download} from 'lucide-react';
import {useOnlineStatus, usePWAInstall} from '../hooks/usePWA';

export const AboutView: React.FC = () => {
  const isOnline = useOnlineStatus();
  const {isInstallable, isInstalled, install} = usePWAInstall();

  return (
    <div className="space-y-8 max-w-3xl mx-auto">
      <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-8 space-y-6">
        <div className="flex items-start gap-4">
          <img
            src={`${import.meta.env.BASE_URL}icon.svg`}
            alt="VAN OCR icon"
            className="w-12 h-12 rounded-xl shrink-0"
          />
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              VAN OCR – Image to Text Extractor
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
              A local-first optical character recognition studio powered by Tesseract.js WebAssembly and Canvas 2D image processing. The default engine is serverless (SmartStitch&apos;s presigned R2 flow into a Vercel function) with automatic fallback to the 100% in-browser engine — switch anytime in Settings → OCR Engine. No cloud AI APIs in either mode.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6 pt-4 border-t border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Privacy by Engine Choice
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
              In Local mode images never leave your browser. In Serverless mode the processed image is uploaded to temporary R2 storage, OCR runs on the server, and the temporary objects are deleted right after. Settings stay in LocalStorage and history in local IndexedDB either way.
            </p>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Manga, Manhwa &amp; Centered Text
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
              Supports vertical Japanese manga, tall webtoon strip slicing, halftone despeckling, and automatic center-aligned layout detection.
            </p>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Offline PWA Support
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
              Status: {isOnline ? 'Online' : 'Offline'}. Service Worker caches the app shell, OCR worker, and downloaded language packs.
            </p>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Keyboard Shortcut
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
              Press <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono">Ctrl+V</kbd> / <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono">Cmd+V</kbd> anywhere to paste an image directly from clipboard.
            </p>
          </div>
        </div>

        <div className="pt-5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3">
          <a
            href="/van-ocr-project.zip"
            download="van-ocr-project.zip"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-indigo-700 text-white hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 transition-colors"
          >
            <Archive className="w-4 h-4" />
            Download Complete Project (ZIP)
          </a>

          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={() => void install()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Download className="w-4 h-4" />
              Install PWA to Device
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
