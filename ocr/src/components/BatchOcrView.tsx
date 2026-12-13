import React, {useRef, useState} from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Archive,
  Check,
  Copy,
  Download,
  FolderOpen,
  Play,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {runBatchQueue, type BatchQueueItem} from '../services/batchOcr';
import {downloadBatchZip, downloadTxt} from '../services/export';
import {
  formatLineStartPrefix,
  mergeTextBlocksToSingleLinePerBubble,
  ocrEngine,
  stripLineStartPrefix,
} from '../services/ocrEngine';
import {SUPPORTED_LANGUAGES, type OcrSettings} from '../services/settings';
import {TranslatePanel} from './TranslatePanel';

interface BatchOcrViewProps {
  items: BatchQueueItem[];
  onAddFiles: (files: File[]) => void;
  onUpdateItem: (id: string, patch: Partial<BatchQueueItem>) => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
  settings: OcrSettings;
  onUpdateSettings: (patch: Partial<OcrSettings>) => void;
  onHistorySaved: () => void;
}

export const BatchOcrView: React.FC<BatchOcrViewProps> = ({
  items,
  onAddFiles,
  onUpdateItem,
  onRemoveItem,
  onClearAll,
  settings,
  onUpdateSettings,
  onHistorySaved,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [overallProgress, setOverallProgress] = useState(0);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const cancelRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const completedItems = items.filter((item) => item.status === 'done');
  const selectedItem =
    items.find((i) => i.id === selectedItemId) ||
    completedItems[0] ||
    items[0] ||
    null;

  const handleStartBatch = async () => {
    if (isRunning || items.length === 0) return;
    cancelRef.current = false;
    setIsRunning(true);
    setOverallProgress(0);

    await runBatchQueue(items, settings, {
      onItemUpdate: (id, patch) => {
        onUpdateItem(id, patch);
        if (patch.status === 'done') {
          onHistorySaved();
        }
      },
      onOverallProgress: (pct) => setOverallProgress(pct),
      shouldCancel: () => cancelRef.current,
    });

    setIsRunning(false);
  };

  const handleCancelBatch = async () => {
    cancelRef.current = true;
    await ocrEngine.cancel();
    setIsRunning(false);
  };

  const handleDownloadAllZip = async () => {
    if (completedItems.length === 0) return;
    await downloadBatchZip(
      completedItems.map((i) => ({
        fileName: i.fileName,
        text: i.text,
        confidence: i.confidence,
        durationMs: i.durationMs,
        language: settings.language,
        charCount: i.charCount,
        wordCount: i.wordCount,
        lineCount: i.lineCount,
      })),
    );
  };

  const handleCopyItem = async (item: BatchQueueItem) => {
    if (!item.text) return;
    await navigator.clipboard.writeText(item.text);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Calm Upload & Action Bar */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const files = Array.from(e.dataTransfer.files || []);
          if (files.length > 0) onAddFiles(files);
        }}
        className={`rounded-2xl border border-dashed p-6 bg-white dark:bg-slate-900 transition-colors ${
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
            const files = Array.from(e.target.files || []);
            if (files.length > 0) onAddFiles(files);
            e.target.value = '';
          }}
          className="hidden"
        />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 flex items-center justify-center text-indigo-700 dark:text-indigo-400 shrink-0">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Batch Queue
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Drop multiple images to extract text sequentially and export everything in one ZIP.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Batch OCR Language"
              value={settings.language}
              disabled={isRunning}
              onChange={(e) => onUpdateSettings({language: e.target.value})}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={isRunning}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
            >
              <FolderOpen className="w-4 h-4" />
              Add Images
            </button>

            {isRunning ? (
              <button
                type="button"
                onClick={handleCancelBatch}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Cancel Processing
              </button>
            ) : (
              <button
                type="button"
                disabled={items.length === 0}
                onClick={handleStartBatch}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-700 text-white hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-45 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Start Batch OCR
              </button>
            )}
          </div>
        </div>

        {/* Overall Progress */}
        {items.length > 0 && (
          <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
              <span className="font-medium text-slate-600 dark:text-slate-400">
                Overall Progress ·{' '}
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {completedItems.length}/{items.length}
                </span>{' '}
                completed ·{' '}
                <span className="font-mono tabular-nums font-semibold">
                  {overallProgress}%
                </span>
              </span>
              <div className="flex items-center gap-3">
                {completedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDownloadAllZip}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white whitespace-nowrap"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    Download All (ZIP)
                  </button>
                )}
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={onClearAll}
                  className="text-xs text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 disabled:opacity-40"
                >
                  Clear Queue
                </button>
              </div>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-indigo-600 transition-all duration-150"
                style={{width: `${overallProgress}%`}}
              />
            </div>
          </div>
        )}
      </div>

      {/* Empty Queue */}
      {items.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 py-14 px-6 text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Batch queue is empty
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-md mx-auto leading-relaxed">
            Add multiple comic pages, screenshots, or scanned documents to process them sequentially and download everything in one ZIP file.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Queue List */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {items.map((item) => {
              const isSelected = selectedItem?.id === item.id;
              return (
                <div
                  key={item.id}
                  onClick={() => setSelectedItemId(item.id)}
                  className={`p-4 flex items-center gap-3.5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-indigo-50/60 dark:bg-indigo-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <img
                    src={item.previewUrl}
                    alt={item.fileName}
                    className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-white"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.fileName}
                      </p>
                      <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                        {item.progress}%
                      </span>
                    </div>

                    <div className="mt-1.5 h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-150 ${
                          item.status === 'error'
                            ? 'bg-red-600'
                            : item.status === 'done'
                              ? 'bg-emerald-600'
                              : 'bg-indigo-600'
                        }`}
                        style={{width: `${item.progress}%`}}
                      />
                    </div>

                    <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{item.statusLabel}</span>
                      {item.status === 'done' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {item.wordCount} words
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {item.confidence}%
                          </span>
                        </>
                      )}
                      {item.error && (
                        <span className="text-red-600 dark:text-red-400 truncate">
                          · {item.error}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isRunning && item.status === 'processing'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveItem(item.id);
                    }}
                    aria-label={`Remove ${item.fileName}`}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Selected Result Inspector */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 overflow-hidden">
            {selectedItem ? (
              <>
                <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {selectedItem.fileName}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                      {selectedItem.wordCount} words · {selectedItem.confidence}% confidence
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      {(['left', 'center', 'right'] as const).map((al) => {
                        const Icon =
                          al === 'center'
                            ? AlignCenter
                            : al === 'right'
                              ? AlignRight
                              : AlignLeft;
                        const active = (selectedItem.textAlign || 'left') === al;
                        return (
                          <button
                            key={al}
                            type="button"
                            onClick={() =>
                              onUpdateItem(selectedItem.id, {textAlign: al})
                            }
                            aria-label={`Align ${al}`}
                            className={`p-1.5 rounded-md transition-colors ${
                              active
                                ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-xs'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const nextEnabled =
                          !settings.prefixNewlinesWithDashColon;
                        onUpdateSettings({
                          prefixNewlinesWithDashColon: nextEnabled,
                        });
                        if (selectedItem.text.trim()) {
                          onUpdateItem(selectedItem.id, {
                            text: nextEnabled
                              ? formatLineStartPrefix(selectedItem.text)
                              : stripLineStartPrefix(selectedItem.text),
                          });
                        }
                      }}
                      title="Tambahkan -: di setiap awal baris / Enter"
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-medium transition-colors whitespace-nowrap ${
                        settings.prefixNewlinesWithDashColon
                          ? 'text-indigo-700 dark:text-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40'
                          : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      -: Prefix
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const nextEnabled = !settings.singleLinePerBubble;
                        onUpdateSettings({singleLinePerBubble: nextEnabled});
                        if (nextEnabled && selectedItem.text.trim()) {
                          onUpdateItem(selectedItem.id, {
                            text: mergeTextBlocksToSingleLinePerBubble(
                              selectedItem.text,
                              settings.language,
                              settings.prefixNewlinesWithDashColon,
                            ),
                          });
                        }
                      }}
                      title="Gabungkan 1 bubble manga/manhwa menjadi 1 kalimat / 1 kali Enter"
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        settings.singleLinePerBubble
                          ? 'text-indigo-700 dark:text-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40'
                          : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      1 Bubble = 1 Line
                    </button>

                    <button
                      type="button"
                      disabled={!selectedItem.text}
                      onClick={() => void handleCopyItem(selectedItem)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                    >
                      {copiedId === selectedItem.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-indigo-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={!selectedItem.text}
                      onClick={() =>
                        downloadTxt(selectedItem.text, selectedItem.fileName)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                    >
                      <Download className="w-3.5 h-3.5" />
                      TXT
                    </button>
                  </div>
                </div>
                <div className="p-5">
                  <textarea
                    value={selectedItem.text}
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, {text: e.target.value})
                    }
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        settings.prefixNewlinesWithDashColon &&
                        !e.ctrlKey &&
                        !e.metaKey &&
                        !e.altKey
                      ) {
                        e.preventDefault();
                        const el = e.currentTarget;
                        const start =
                          el.selectionStart ?? selectedItem.text.length;
                        const end = el.selectionEnd ?? start;
                        const insertion = '\n-: ';
                        const nextValue =
                          selectedItem.text.slice(0, start) +
                          insertion +
                          selectedItem.text.slice(end);
                        onUpdateItem(selectedItem.id, {text: nextValue});
                        const nextCursor = start + insertion.length;
                        requestAnimationFrame(() => {
                          el.selectionStart = nextCursor;
                          el.selectionEnd = nextCursor;
                        });
                      }
                    }}
                    rows={13}
                    placeholder={
                      selectedItem.status === 'queued'
                        ? 'Click Start Batch OCR to extract text from this image...'
                        : 'No text recognized yet.'
                    }
                    className={`w-full rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 p-4 text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600/40 ${
                      selectedItem.textAlign === 'center'
                        ? 'text-center'
                        : selectedItem.textAlign === 'right'
                          ? 'text-right'
                          : 'text-left'
                    }`}
                  />
                </div>
                {selectedItem.text.trim() && (
                  <TranslatePanel
                    sourceText={selectedItem.text}
                    ocrLanguage={settings.language}
                    fileName={selectedItem.fileName}
                    settings={settings}
                    onUpdateSettings={onUpdateSettings}
                    onApplyToMainText={(translated) =>
                      onUpdateItem(selectedItem.id, {text: translated})
                    }
                  />
                )}
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};
