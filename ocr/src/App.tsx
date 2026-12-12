import React, {useCallback, useEffect, useState} from 'react';
import {AboutView} from './components/AboutView';
import {BatchOcrView} from './components/BatchOcrView';
import {DashboardView} from './components/DashboardView';
import {Header} from './components/Header';
import {HistoryView} from './components/HistoryView';
import {
  ImageWorkspaceView,
  type WorkspaceImageItem,
} from './components/ImageWorkspaceView';
import {SettingsView} from './components/SettingsView';
import {Sidebar, type NavSection} from './components/Sidebar';
import type {BatchQueueItem} from './services/batchOcr';
import {
  clearAllHistory,
  deleteHistoryRecord,
  getAllHistoryRecords,
  type HistoryRecord,
} from './services/history';
import {fileToDataUrl} from './services/imageProcessing';
import {getCachedLanguageCodes, type OcrResult} from './services/ocrEngine';
import {
  applyTheme,
  loadSettings,
  saveSettings,
  type OcrSettings,
} from './services/settings';

const ACCEPTED_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/bmp',
  'image/x-ms-bmp',
]);

function isSupportedImageFile(file: File): boolean {
  if (ACCEPTED_MIME.has(file.type.toLowerCase())) return true;
  return /\.(jpe?g|png|webp|bmp)$/i.test(file.name);
}

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [settings, setSettings] = useState<OcrSettings>(() => {
    const initial = loadSettings();
    applyTheme(initial.theme);
    return initial;
  });

  const [workspaceImages, setWorkspaceImages] = useState<WorkspaceImageItem[]>(
    [],
  );
  const [activeImageId, setActiveImageId] = useState<string | null>(null);
  const [workspaceInitialText, setWorkspaceInitialText] = useState<
    string | undefined
  >(undefined);
  const [workspaceInitialMeta, setWorkspaceInitialMeta] = useState<
    Partial<OcrResult> | null
  >(null);

  const [batchItems, setBatchItems] = useState<BatchQueueItem[]>([]);
  const [history, setHistory] = useState<HistoryRecord[]>([]);
  const [cachedLanguages, setCachedLanguages] = useState<Set<string>>(
    () => new Set(['eng', 'ind']),
  );

  const updateSettings = useCallback((patch: Partial<OcrSettings>) => {
    setSettings((prev) => {
      const next: OcrSettings = {
        ...prev,
        ...patch,
        preprocessing: patch.preprocessing
          ? {...patch.preprocessing}
          : prev.preprocessing,
      };
      saveSettings(next);
      applyTheme(next.theme);
      return next;
    });
  }, []);

  const refreshHistory = useCallback(async () => {
    try {
      const records = await getAllHistoryRecords();
      setHistory(records);
    } catch {
      // IndexedDB unavailable
    }
  }, []);

  const refreshCachedLanguages = useCallback(async () => {
    const set = await getCachedLanguageCodes();
    setCachedLanguages(set);
  }, []);

  useEffect(() => {
    void refreshHistory();
    void refreshCachedLanguages();
  }, [refreshHistory, refreshCachedLanguages]);

  const addFilesToWorkspace = useCallback(
    async (files: File[], routeToBatch = false) => {
      const valid = files.filter(isSupportedImageFile);
      if (valid.length === 0) return;

      const dataUrls = await Promise.all(
        valid.map((f) => fileToDataUrl(f).catch(() => URL.createObjectURL(f))),
      );

      if (routeToBatch) {
        const queued: BatchQueueItem[] = valid.map((f, idx) => ({
          id: `${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 8)}`,
          fileName: f.name,
          fileSize: f.size,
          previewUrl: dataUrls[idx],
          file: f,
          status: 'queued',
          progress: 0,
          statusLabel: 'Queued',
          text: '',
          confidence: 0,
          durationMs: 0,
          charCount: 0,
          wordCount: 0,
          lineCount: 0,
        }));
        setBatchItems((prev) => [...prev, ...queued]);
        setActiveSection('batch');
        return;
      }

      const items: WorkspaceImageItem[] = valid.map((f, idx) => ({
        id: `${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 8)}`,
        fileName: f.name,
        fileSize: f.size,
        originalUrl: dataUrls[idx],
        file: f,
      }));
      setWorkspaceImages((prev) => [...prev, ...items]);
      setActiveImageId(items[0].id);
      setWorkspaceInitialText(undefined);
      setWorkspaceInitialMeta(null);
      setActiveSection('workspace');
    },
    [],
  );

  const addFilesToBatch = useCallback(async (files: File[]) => {
    const valid = files.filter(isSupportedImageFile);
    if (valid.length === 0) return;
    const dataUrls = await Promise.all(
      valid.map((f) => fileToDataUrl(f).catch(() => URL.createObjectURL(f))),
    );
    const queued: BatchQueueItem[] = valid.map((f, idx) => ({
      id: `${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 8)}`,
      fileName: f.name,
      fileSize: f.size,
      previewUrl: dataUrls[idx],
      file: f,
      status: 'queued',
      progress: 0,
      statusLabel: 'Queued',
      text: '',
      confidence: 0,
      durationMs: 0,
      charCount: 0,
      wordCount: 0,
      lineCount: 0,
    }));
    setBatchItems((prev) => [...prev, ...queued]);
  }, []);

  // Global clipboard paste support (Ctrl+V / Cmd+V)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      const items = Array.from(e.clipboardData?.items || []);
      const files: File[] = [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            files.push(
              new File([blob], `pasted-${Date.now()}.png`, {type: blob.type}),
            );
          }
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        if (activeSection === 'batch') {
          addFilesToBatch(files);
        } else {
          addFilesToWorkspace(files, false);
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [activeSection, addFilesToBatch, addFilesToWorkspace]);

  const handleRemoveWorkspaceImage = (id: string) => {
    setWorkspaceImages((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target?.originalUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.originalUrl);
      }
      const remaining = prev.filter((i) => i.id !== id);
      if (activeImageId === id) {
        setActiveImageId(remaining[0]?.id || null);
      }
      return remaining;
    });
  };

  const handleSendWorkspaceToBatch = () => {
    const newBatch: BatchQueueItem[] = workspaceImages.map((img, idx) => ({
      id: `${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 8)}`,
      fileName: img.fileName,
      fileSize: img.fileSize,
      previewUrl: img.originalUrl,
      file: img.file,
      status: 'queued',
      progress: 0,
      statusLabel: 'Queued',
      text: '',
      confidence: 0,
      durationMs: 0,
      charCount: 0,
      wordCount: 0,
      lineCount: 0,
    }));
    setBatchItems((prev) => [...prev, ...newBatch]);
    setActiveSection('batch');
  };

  const handleUpdateBatchItem = useCallback(
    (id: string, patch: Partial<BatchQueueItem>) => {
      setBatchItems((prev) =>
        prev.map((item) => (item.id === id ? {...item, ...patch} : item)),
      );
    },
    [],
  );

  const handleRemoveBatchItem = (id: string) => {
    setBatchItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target?.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((i) => i.id !== id);
    });
  };

  const handleClearBatch = () => {
    setBatchItems((prev) => {
      prev.forEach((item) => {
        if (item.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(item.previewUrl);
        }
      });
      return [];
    });
  };

  const handleDeleteHistory = async (id: string) => {
    await deleteHistoryRecord(id);
    await refreshHistory();
  };

  const handleClearHistory = async () => {
    await clearAllHistory();
    await refreshHistory();
  };

  const handleOpenHistoryInWorkspace = (record: HistoryRecord) => {
    const id = `hist_${record.id}`;
    const item: WorkspaceImageItem = {
      id,
      fileName: record.fileName,
      fileSize: 0,
      originalUrl: record.imageDataUrl || record.thumbnailDataUrl,
    };
    setWorkspaceImages((prev) => {
      const exists = prev.some((i) => i.id === id);
      return exists ? prev : [item, ...prev];
    });
    setActiveImageId(id);
    setWorkspaceInitialText(record.text);
    setWorkspaceInitialMeta({
      confidence: record.confidence,
      durationMs: record.durationMs,
      detectedAlignment: record.textAlign || 'left',
    });
    setActiveSection('workspace');
  };

  const handleLoadSampleDoc = (file: File, langCode: string) => {
    updateSettings({language: langCode});
    addFilesToWorkspace([file], false);
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        historyCount={history.length}
        batchCount={batchItems.length}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <Header
          activeSection={activeSection}
          theme={settings.theme}
          onToggleTheme={() =>
            updateSettings({
              theme: settings.theme === 'dark' ? 'light' : 'dark',
            })
          }
          onOpenSettings={() => setActiveSection('settings')}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="flex-1 px-5 py-6 sm:px-8 sm:py-8 max-w-6xl w-full mx-auto">
          {activeSection === 'dashboard' && (
            <DashboardView
              history={history}
              cachedLangCount={cachedLanguages.size}
              onAddFilesToWorkspace={addFilesToWorkspace}
              onLoadSampleDoc={handleLoadSampleDoc}
              onNavigate={setActiveSection}
              onOpenHistoryItem={handleOpenHistoryInWorkspace}
            />
          )}

          {activeSection === 'workspace' && (
            <ImageWorkspaceView
              images={workspaceImages}
              activeImageId={activeImageId}
              onAddFiles={(files) => addFilesToWorkspace(files, false)}
              onSelectImage={setActiveImageId}
              onRemoveImage={handleRemoveWorkspaceImage}
              onSendToBatch={handleSendWorkspaceToBatch}
              settings={settings}
              onUpdateSettings={updateSettings}
              onHistorySaved={() => void refreshHistory()}
              initialText={workspaceInitialText}
              initialResultMeta={workspaceInitialMeta}
            />
          )}

          {activeSection === 'batch' && (
            <BatchOcrView
              items={batchItems}
              onAddFiles={addFilesToBatch}
              onUpdateItem={handleUpdateBatchItem}
              onRemoveItem={handleRemoveBatchItem}
              onClearAll={handleClearBatch}
              settings={settings}
              onUpdateSettings={updateSettings}
              onHistorySaved={() => void refreshHistory()}
            />
          )}

          {activeSection === 'history' && (
            <HistoryView
              records={history}
              settings={settings}
              onUpdateSettings={updateSettings}
              onDeleteRecord={(id) => void handleDeleteHistory(id)}
              onClearAll={() => void handleClearHistory()}
              onOpenInWorkspace={handleOpenHistoryInWorkspace}
            />
          )}

          {activeSection === 'settings' && (
            <SettingsView
              settings={settings}
              cachedLanguages={cachedLanguages}
              onUpdateSettings={updateSettings}
              onRefreshCachedLanguages={refreshCachedLanguages}
            />
          )}

          {activeSection === 'about' && <AboutView />}
        </main>

        <footer className="border-t border-slate-200/80 dark:border-slate-800/80 px-5 sm:px-8 py-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                VAN OCR
              </span>
              <span aria-hidden="true">·</span>
              <span>Offline OCR Engine</span>
            </div>
            <div className="font-mono tabular-nums">v1.1.0</div>
          </div>
        </footer>
      </div>
    </div>
  );
}
