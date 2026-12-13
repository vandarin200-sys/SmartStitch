import React, {useMemo, useState} from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileJson,
  FileText,
  Search,
  Trash2,
} from 'lucide-react';
import {
  downloadDocx,
  downloadHtml,
  downloadJson,
  downloadTxt,
} from '../services/export';
import type {HistoryRecord} from '../services/history';
import type {OcrSettings} from '../services/settings';
import {TranslatePanel} from './TranslatePanel';

interface HistoryViewProps {
  records: HistoryRecord[];
  settings: OcrSettings;
  onUpdateSettings: (patch: Partial<OcrSettings>) => void;
  onDeleteRecord: (id: string) => void;
  onClearAll: () => void;
  onOpenInWorkspace: (record: HistoryRecord) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  records,
  settings,
  onUpdateSettings,
  onDeleteRecord,
  onClearAll,
  onOpenInWorkspace,
}) => {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewAlign, setPreviewAlign] = useState<
    'left' | 'center' | 'right' | null
  >(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        r.fileName.toLowerCase().includes(q) ||
        r.text.toLowerCase().includes(q) ||
        r.language.toLowerCase().includes(q),
    );
  }, [records, query]);

  const selected =
    filtered.find((r) => r.id === selectedId) || filtered[0] || null;

  const activeAlign = previewAlign ?? selected?.textAlign ?? 'left';

  const handleCopy = async (rec: HistoryRecord) => {
    await navigator.clipboard.writeText(rec.text);
    setCopiedId(rec.id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Search & Clear Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by filename or extracted text..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600/40"
          />
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-4">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {filtered.length} {filtered.length === 1 ? 'record' : 'records'}
          </span>
          {records.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear History
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 py-14 px-6 text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            {records.length === 0
              ? 'No OCR history saved yet'
              : 'No matching history entries'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            {records.length === 0
              ? 'Run OCR in Image to Text or Batch OCR to automatically store results locally.'
              : 'Try clearing or adjusting your search query.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left List */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 max-h-[640px] overflow-y-auto">
            {filtered.map((rec) => {
              const isSelected = selected?.id === rec.id;
              return (
                <div
                  key={rec.id}
                  onClick={() => {
                    setSelectedId(rec.id);
                    setPreviewAlign(null);
                  }}
                  className={`p-4 flex items-center gap-3.5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-indigo-50/60 dark:bg-indigo-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <img
                    src={rec.thumbnailDataUrl}
                    alt={rec.fileName}
                    className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-white"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {rec.fileName}
                      </p>
                      <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                        {rec.confidence}%
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {rec.text || '(No text)'}
                    </p>
                    <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-1 font-mono tabular-nums">
                      {new Date(rec.createdAt).toLocaleDateString()} · {rec.language} ·{' '}
                      {rec.wordCount} words
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteRecord(rec.id);
                    }}
                    aria-label={`Delete ${rec.fileName}`}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Right Detail Panel */}
          {selected && (
            <div className="lg:col-span-7 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {selected.fileName}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                    {selected.wordCount} words · {selected.durationMs}ms ·{' '}
                    {selected.confidence}% confidence
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                    {(['left', 'center', 'right'] as const).map((al) => {
                      const Icon =
                        al === 'center'
                          ? AlignCenter
                          : al === 'right'
                            ? AlignRight
                            : AlignLeft;
                      return (
                        <button
                          key={al}
                          type="button"
                          onClick={() => setPreviewAlign(al)}
                          aria-label={`Align ${al}`}
                          className={`p-1.5 rounded-md transition-colors ${
                            activeAlign === al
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
                    onClick={() => onOpenInWorkspace(selected)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-700 text-white hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open in Workspace
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(selected)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {copiedId === selected.id ? (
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
                </div>
              </div>

              <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-5">
                <div className="md:col-span-5 rounded-xl bg-slate-50 dark:bg-slate-950 p-3 flex items-center justify-center">
                  <img
                    src={selected.imageDataUrl || selected.thumbnailDataUrl}
                    alt={selected.fileName}
                    className="max-h-64 w-auto object-contain rounded-lg"
                  />
                </div>
                <div className="md:col-span-7">
                  <textarea
                    readOnly
                    value={selected.text}
                    rows={11}
                    className={`w-full rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 p-4 text-sm leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none ${
                      activeAlign === 'center'
                        ? 'text-center'
                        : activeAlign === 'right'
                          ? 'text-right'
                          : 'text-left'
                    }`}
                  />
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Export
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => downloadTxt(selected.text, selected.fileName)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    TXT
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadHtml(
                        selected.text,
                        {...selected, textAlign: activeAlign},
                        selected.fileName,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    HTML
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void downloadDocx(
                        selected.text,
                        {...selected, textAlign: activeAlign},
                        selected.fileName,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5" />
                    DOCX
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadJson(
                        selected.text,
                        {...selected, textAlign: activeAlign},
                        selected.fileName,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <FileJson className="w-3.5 h-3.5" />
                    JSON
                  </button>
                </div>
              </div>

              {selected.text.trim() && (
                <TranslatePanel
                  sourceText={selected.text}
                  ocrLanguage={selected.language}
                  fileName={selected.fileName}
                  settings={settings}
                  onUpdateSettings={onUpdateSettings}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
