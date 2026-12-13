import React, {useRef, useState} from 'react';
import {
  ArrowRight,
  Clipboard,
  FolderOpen,
  Layers,
  Upload,
} from 'lucide-react';
import type {HistoryRecord} from '../services/history';
import {generateSampleImageBlob, SAMPLE_DOCS} from '../services/sampleImages';
import {SUPPORTED_LANGUAGES} from '../services/settings';
import type {NavSection} from './Sidebar';

interface DashboardViewProps {
  history: HistoryRecord[];
  cachedLangCount: number;
  onAddFilesToWorkspace: (files: File[], goBatch?: boolean) => void;
  onLoadSampleDoc: (file: File, langCode: string) => void;
  onNavigate: (section: NavSection) => void;
  onOpenHistoryItem: (record: HistoryRecord) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  history,
  cachedLangCount,
  onAddFilesToWorkspace,
  onLoadSampleDoc,
  onNavigate,
  onOpenHistoryItem,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [loadingSampleId, setLoadingSampleId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const totalWords = history.reduce((acc, r) => acc + (r.wordCount || 0), 0);
  const avgConfidence =
    history.length > 0
      ? Math.round(
          history.reduce((acc, r) => acc + (r.confidence || 0), 0) /
            history.length,
        )
      : null;

  const handleFiles = (files: File[]) => {
    if (files.length === 0) return;
    onAddFilesToWorkspace(files, files.length > 1);
  };

  const handleSampleClick = async (
    sampleId: string,
    fileName: string,
    language: string,
  ) => {
    setLoadingSampleId(sampleId);
    try {
      const blob = await generateSampleImageBlob(sampleId);
      const file = new File([blob], fileName, {type: 'image/png'});
      onLoadSampleDoc(file, language);
    } finally {
      setLoadingSampleId(null);
    }
  };

  const handlePaste = async () => {
    if (!navigator.clipboard?.read) return;
    try {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) {
          const blob = await item.getType(type);
          files.push(
            new File([blob], `clipboard-${Date.now()}.png`, {type}),
          );
        }
      }
      if (files.length > 0) handleFiles(files);
    } catch {
      // User can use Ctrl+V directly
    }
  };

  return (
    <div className="space-y-10 max-w-5xl mx-auto">
      {/* Spacious Focal Upload Area */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFiles(Array.from(e.dataTransfer.files || []));
        }}
        className={`rounded-2xl border border-dashed p-8 sm:p-12 bg-white dark:bg-slate-900 transition-colors ${
          isDragging
            ? 'border-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/30'
            : 'border-slate-300 dark:border-slate-700'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".jpg,.jpeg,.png,.webp,.bmp,image/jpeg,image/png,image/webp,image/bmp"
          onChange={(e) => {
            handleFiles(Array.from(e.target.files || []));
            e.target.value = '';
          }}
          className="hidden"
        />

        <div className="max-w-2xl">
          <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">
            Serverless OCR Engine · Local Fallback · Offline Ready
          </p>
          <h2 className="mt-2.5 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            Extract clean text from documents, centered layouts, and manga
          </h2>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Drop an image here or paste with Ctrl+V to start immediately. Drop multiple files to open the Batch queue.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-indigo-700 text-white hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 transition-colors whitespace-nowrap"
            >
              <FolderOpen className="w-4 h-4" />
              Browse Images
            </button>
            <button
              type="button"
              onClick={handlePaste}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Clipboard className="w-4 h-4" />
              Paste Clipboard
            </button>
            <button
              type="button"
              onClick={() => onNavigate('batch')}
              className="inline-flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
            >
              <Layers className="w-4 h-4" />
              Batch OCR
            </button>
          </div>
        </div>
      </section>

      {/* Clean Single-Row Summary Strip (No Box Clutter) */}
      <section className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-y border-slate-200/80 dark:border-slate-800/80 py-5">
        <div className="px-4 py-2 sm:py-0 first:pl-0">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Saved Extractions
          </div>
          <div className="mt-1 text-2xl font-display font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {history.length}
          </div>
        </div>
        <div className="px-4 py-2 sm:py-0">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Total Words
          </div>
          <div className="mt-1 text-2xl font-display font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {totalWords.toLocaleString()}
          </div>
        </div>
        <div className="px-4 py-2 sm:py-0">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Mean Confidence
          </div>
          <div className="mt-1 text-2xl font-display font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {avgConfidence !== null ? `${avgConfidence}%` : '—'}
          </div>
        </div>
        <div className="px-4 py-2 sm:py-0">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Offline Languages
          </div>
          <div className="mt-1 text-2xl font-display font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {cachedLangCount} / {SUPPORTED_LANGUAGES.length}
          </div>
        </div>
      </section>

      {/* Calm Two-Column Lower Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Sample Images */}
        <section className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Try Sample Images
            </h3>
            <Upload className="w-4 h-4 text-slate-400" />
          </div>
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {SAMPLE_DOCS.map((doc) => (
              <button
                key={doc.id}
                type="button"
                disabled={loadingSampleId !== null}
                onClick={() =>
                  void handleSampleClick(doc.id, doc.fileName, doc.language)
                }
                className="w-full text-left px-4 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {doc.title}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {doc.description}
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        </section>

        {/* Recent History */}
        <section className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Local History
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:underline inline-flex items-center gap-1"
            >
              View All
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 overflow-hidden">
            {history.length === 0 ? (
              <div className="py-12 px-6 text-center">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No extractions saved yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Run OCR on any image to store results locally in IndexedDB.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.slice(0, 5).map((rec) => (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => onOpenHistoryItem(rec)}
                    className="w-full text-left px-4 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors flex items-center gap-4"
                  >
                    <img
                      src={rec.thumbnailDataUrl}
                      alt={rec.fileName}
                      className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-white"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {rec.fileName}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                          {rec.confidence}%
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {rec.text || '(Empty text)'}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
