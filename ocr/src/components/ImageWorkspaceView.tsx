import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Clipboard,
  Copy,
  Crop,
  Download,
  Edit3,
  FileCode2,
  FileJson,
  FileText,
  Focus,
  FolderOpen,
  Image as ImageIcon,
  Languages,
  Layers,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import {TranslatePanel} from './TranslatePanel';
import {
  computeOtsuThreshold,
  createThumbnailDataUrl,
  fileToDataUrl,
  processImageWithCanvas,
} from '../services/imageProcessing';
import {
  mapTextToRegions,
  typesetRegionsOnCanvas,
  type TypesetFontStyle,
  type TypesetOptions,
} from '../services/imageTypeset';
import {addHistoryRecord} from '../services/history';
import {
  computeTextMetrics,
  formatLineStartPrefix,
  mergeTextBlocksToSingleLinePerBubble,
  ocrEngine,
  stripLineStartPrefix,
  type DetectedTextAlignment,
  type OcrBubbleRegion,
  type OcrResult,
} from '../services/ocrEngine';
import {
  downloadDocx,
  downloadHtml,
  downloadJson,
  downloadTxt,
} from '../services/export';
import {generateSampleImageBlob} from '../services/sampleImages';
import {
  DEFAULT_PREPROCESSING,
  PSM_OPTIONS,
  SUPPORTED_LANGUAGES,
  type OcrSettings,
  type PreprocessingOptions,
} from '../services/settings';

export interface WorkspaceImageItem {
  id: string;
  fileName: string;
  fileSize: number;
  originalUrl: string;
  file?: Blob;
}

type QuickMode =
  | 'standard'
  | 'centered'
  | 'manga_vert'
  | 'manga_horiz'
  | 'dark_box';

interface ImageWorkspaceViewProps {
  images: WorkspaceImageItem[];
  activeImageId: string | null;
  onAddFiles: (files: File[]) => void;
  onSelectImage: (id: string) => void;
  onRemoveImage: (id: string) => void;
  onSendToBatch: () => void;
  settings: OcrSettings;
  onUpdateSettings: (patch: Partial<OcrSettings>) => void;
  onHistorySaved: () => void;
  initialText?: string;
  initialResultMeta?: Partial<OcrResult> | null;
}

export const ImageWorkspaceView: React.FC<ImageWorkspaceViewProps> = ({
  images,
  activeImageId,
  onAddFiles,
  onSelectImage,
  onRemoveImage,
  onSendToBatch,
  settings,
  onUpdateSettings,
  onHistorySaved,
  initialText,
  initialResultMeta,
}) => {
  const activeImage =
    images.find((img) => img.id === activeImageId) || images[0] || null;

  const [isDragging, setIsDragging] = useState(false);
  const [leftTab, setLeftTab] = useState<'preview' | 'adjust'>('preview');
  const [previewMode, setPreviewMode] = useState<
    'processed' | 'original' | 'typeset'
  >('processed');
  const [quickMode, setQuickMode] = useState<QuickMode>('standard');

  const [processedPreviewUrl, setProcessedPreviewUrl] = useState<string>('');
  const [processedDims, setProcessedDims] = useState<{w: number; h: number}>({
    w: 0,
    h: 0,
  });
  const [isProcessingPreview, setIsProcessingPreview] = useState(false);

  // Interactive crop / bubble box state
  const [isCropping, setIsCropping] = useState(false);
  const [scanBubbleMode, setScanBubbleMode] = useState(false);
  const [addBoxMode, setAddBoxMode] = useState(false);
  const [cropDraft, setCropDraft] = useState<{
    startX: number;
    startY: number;
    endX: number;
    endY: number;
  } | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);

  // OCR & Typeset state
  const [isRunningOcr, setIsRunningOcr] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrStatus, setOcrStatus] = useState('Ready');
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrRegions, setOcrRegions] = useState<OcrBubbleRegion[]>([]);
  const [typesetPreviewUrl, setTypesetPreviewUrl] = useState<string>('');
  const [typesetSourceText, setTypesetSourceText] = useState<string | null>(
    null,
  );
  const [typesetCleanOnly, setTypesetCleanOnly] = useState(false);
  const [typesetFontStyle, setTypesetFontStyle] =
    useState<TypesetFontStyle>('comic');
  const [typesetFontScale, setTypesetFontScale] = useState(1.0);
  const [typesetCleanMode, setTypesetCleanMode] = useState<'lines' | 'box'>(
    'lines',
  );

  const [text, setText] = useState(initialText || '');
  const [isEditable, setIsEditable] = useState(true);
  const [resultAlign, setResultAlign] = useState<DetectedTextAlignment>(() =>
    settings.textAlignment === 'auto' ? 'left' : settings.textAlignment,
  );
  const [confidence, setConfidence] = useState<number | null>(
    initialResultMeta?.confidence ?? null,
  );
  const [durationMs, setDurationMs] = useState<number | null>(
    initialResultMeta?.durationMs ?? null,
  );
  const [copied, setCopied] = useState(false);
  const [clipboardNotice, setClipboardNotice] = useState<string | null>(null);
  const [showTranslate, setShowTranslate] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const processedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const colorBaseCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (initialText !== undefined) {
      setText(initialText);
    }
    if (initialResultMeta) {
      setConfidence(initialResultMeta.confidence ?? null);
      setDurationMs(initialResultMeta.durationMs ?? null);
      if (initialResultMeta.detectedAlignment) {
        setResultAlign(initialResultMeta.detectedAlignment);
      }
      setOcrProgress(100);
      setOcrStatus('Loaded from history');
    }
  }, [initialText, initialResultMeta]);

  const updatePre = useCallback(
    (patch: Partial<PreprocessingOptions>) => {
      onUpdateSettings({
        preprocessing: {
          ...settings.preprocessing,
          ...patch,
        },
      });
    },
    [onUpdateSettings, settings.preprocessing],
  );

  // Re-render canvas preview whenever image or preprocessing changes
  useEffect(() => {
    let cancelled = false;
    if (!activeImage) {
      setProcessedPreviewUrl('');
      setProcessedDims({w: 0, h: 0});
      processedCanvasRef.current = null;
      colorBaseCanvasRef.current = null;
      setOcrRegions([]);
      setTypesetPreviewUrl('');
      setPreviewMode('processed');
      setOcrError(null);
      return;
    }

    setOcrError(null);
    setTypesetPreviewUrl('');
    setOcrRegions([]);
    colorBaseCanvasRef.current = null;
    if (previewMode === 'typeset') {
      setPreviewMode('processed');
    }
    setIsProcessingPreview(true);
    const timer = window.setTimeout(() => {
      processImageWithCanvas(
        activeImage.originalUrl,
        settings.preprocessing,
        settings.maxDimension,
        activeImage.file,
      )
        .then((res) => {
          if (cancelled) return;
          processedCanvasRef.current = res.canvas;
          setProcessedPreviewUrl(res.dataUrl);
          setProcessedDims({w: res.width, h: res.height});
          setIsProcessingPreview(false);
        })
        .catch((err) => {
          if (cancelled) return;
          setIsProcessingPreview(false);
          setOcrError(
            err instanceof Error ? err.message : 'Image preprocessing failed.',
          );
        });
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeImage, settings.preprocessing, settings.maxDimension]);

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      onAddFiles(files);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      onAddFiles(files);
    }
  };

  const handlePasteButton = async () => {
    setClipboardNotice(null);
    if (!navigator.clipboard || !navigator.clipboard.read) {
      setClipboardNotice(
        'Press Ctrl+V (or Cmd+V) anywhere on this page to paste an image.',
      );
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      const imageFiles: File[] = [];
      for (const item of items) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const ext = imageType.split('/')[1] || 'png';
          imageFiles.push(
            new File([blob], `clipboard-${Date.now()}.${ext}`, {
              type: imageType,
            }),
          );
        }
      }
      if (imageFiles.length > 0) {
        onAddFiles(imageFiles);
      } else {
        setClipboardNotice('No image found in clipboard.');
      }
    } catch {
      setClipboardNotice(
        'Clipboard access blocked. Press Ctrl+V (Cmd+V) directly to paste.',
      );
    }
  };

  const handleLoadQuickSample = async (
    sampleId: string,
    fileName: string,
    mode: QuickMode,
  ) => {
    const blob = await generateSampleImageBlob(sampleId);
    const file = new File([blob], fileName, {type: 'image/png'});
    await fileToDataUrl(file);
    applyQuickMode(mode);
    onAddFiles([file]);
  };

  const applyQuickMode = (mode: QuickMode) => {
    setQuickMode(mode);
    if (mode === 'standard') {
      onUpdateSettings({
        psm: '3',
        centeredTextOptimization: true,
        singleLinePerBubble: false,
        textAlignment: 'auto',
        preprocessing: {
          ...DEFAULT_PREPROCESSING,
          crop: settings.preprocessing.crop,
          rotation: settings.preprocessing.rotation,
        },
      });
    } else if (mode === 'centered') {
      setResultAlign('center');
      onUpdateSettings({
        psm: '6',
        centeredTextOptimization: true,
        singleLinePerBubble: false,
        textAlignment: 'center',
        preprocessing: {
          ...settings.preprocessing,
          grayscale: true,
          adaptiveThreshold: true,
          blackAndWhite: false,
          comicDescreen: false,
          bubbleIsolation: false,
          invert: false,
          contrast: 16,
          brightness: 0,
          scale: 1.5,
        },
      });
    } else if (mode === 'manga_vert') {
      onUpdateSettings({
        language: 'jpn_vert',
        psm: '5',
        comicCleanup: true,
        centeredTextOptimization: false,
        singleLinePerBubble: true,
        preprocessing: {
          ...settings.preprocessing,
          grayscale: true,
          adaptiveThreshold: true,
          blackAndWhite: false,
          comicDescreen: true,
          bubbleIsolation: true,
          invert: false,
          sharpen: false,
          noiseReduction: false,
          contrast: 15,
          brightness: 0,
          scale: 2.0,
        },
      });
    } else if (mode === 'manga_horiz') {
      onUpdateSettings({
        psm: '11',
        comicCleanup: true,
        autoTileTallStrips: true,
        centeredTextOptimization: true,
        singleLinePerBubble: true,
        preprocessing: {
          ...settings.preprocessing,
          grayscale: true,
          adaptiveThreshold: true,
          blackAndWhite: false,
          comicDescreen: true,
          bubbleIsolation: true,
          invert: false,
          sharpen: false,
          noiseReduction: false,
          contrast: 18,
          brightness: 0,
          scale: 2.0,
        },
      });
    } else if (mode === 'dark_box') {
      onUpdateSettings({
        psm: '6',
        centeredTextOptimization: true,
        singleLinePerBubble: true,
        preprocessing: {
          ...settings.preprocessing,
          invert: true,
          grayscale: true,
          adaptiveThreshold: true,
          blackAndWhite: false,
          comicDescreen: true,
          bubbleIsolation: false,
          contrast: 25,
          brightness: 0,
          scale: 2.2,
        },
      });
    }
  };

  const handleStartOcr = async (
    overrideSettings?: OcrSettings,
    runOptions?: {forceSingleBubble?: boolean},
  ) => {
    const activeSettings = overrideSettings ?? settings;
    if (!activeImage || isRunningOcr) return;
    setOcrError(null);
    setIsRunningOcr(true);
    setOcrProgress(2);
    setOcrStatus('Preparing image');

    try {
      const processed = await processImageWithCanvas(
        activeImage.originalUrl,
        activeSettings.preprocessing,
        activeSettings.maxDimension,
        activeImage.file,
      );
      processedCanvasRef.current = processed.canvas;

      const result = await ocrEngine.runOcr(
        processed.canvas,
        activeSettings,
        (prog) => {
          setOcrProgress(prog.progress);
          setOcrStatus(prog.status);
        },
        runOptions,
      );

      setText(result.text);
      setOcrRegions(result.regions);
      setTypesetSourceText(null);
      setTypesetPreviewUrl('');
      setConfidence(result.confidence);
      setDurationMs(result.durationMs);
      const nextAlign: DetectedTextAlignment =
        activeSettings.textAlignment === 'auto'
          ? result.detectedAlignment
          : activeSettings.textAlignment;
      setResultAlign(nextAlign);
      setOcrProgress(100);
      setOcrStatus('Completed');

      if (activeSettings.autoSaveHistory) {
        const thumbUrl = createThumbnailDataUrl(processed.canvas, 280);
        await addHistoryRecord({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          fileName: activeImage.fileName,
          thumbnailDataUrl: thumbUrl,
          imageDataUrl: processed.dataUrl,
          text: result.text,
          confidence: result.confidence,
          durationMs: result.durationMs,
          charCount: result.charCount,
          wordCount: result.wordCount,
          lineCount: result.lineCount,
          language: result.language,
          textAlign: nextAlign,
          createdAt: Date.now(),
        });
        onHistorySaved();
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setOcrStatus('Stopped by user');
      } else {
        setOcrError(
          err instanceof Error
            ? err.message
            : 'OCR engine encountered an unexpected error.',
        );
        setOcrStatus('Error');
      }
    } finally {
      setIsRunningOcr(false);
    }
  };

  const handleTypesetImage = useCallback(
    async (
      overrideText?: string,
      overrideRegions?: OcrBubbleRegion[],
      overrideOpts?: Partial<TypesetOptions>,
    ) => {
      if (!activeImage) return;
      const regionsToUse = overrideRegions ?? ocrRegions;
      if (regionsToUse.length === 0) {
        setOcrError(
          'Jalankan Start OCR terlebih dahulu atau gunakan "+ Bubble Box" untuk menandai area balon teks yang akan dihapus & diisi ulang.',
        );
        return;
      }

      setOcrError(null);
      try {
        let baseColor = colorBaseCanvasRef.current;
        if (!baseColor) {
          const colorRes = await processImageWithCanvas(
            activeImage.originalUrl,
            {
              ...DEFAULT_PREPROCESSING,
              rotation: settings.preprocessing.rotation,
              crop: settings.preprocessing.crop,
              scale: settings.preprocessing.scale,
            },
            settings.maxDimension,
            activeImage.file,
          );
          baseColor = colorRes.canvas;
          colorBaseCanvasRef.current = baseColor;
        }

        // Teks yang sedang tampil (state `text`) selalu menang atas snapshot
        // typeset sebelumnya: jalur "Apply to Image" dari Translate sudah
        // memanggil setText + meneruskan override, jadi memprioritaskan
        // typesetSourceText hanya membuat edit terbaru pengguna terabaikan
        // saat tombol font/clean-mode ditekan ulang.
        const effectiveText = overrideText ?? text;
        if (overrideText !== undefined) {
          setTypesetSourceText(overrideText);
        }

        const mappedLines = mapTextToRegions(
          effectiveText,
          regionsToUse.length,
          settings.singleLinePerBubble,
        );

        const resolvedAlign: 'left' | 'center' | 'right' =
          overrideOpts?.align ??
          (resultAlign === 'right'
            ? 'right'
            : resultAlign === 'left'
              ? 'left'
              : 'center');

        const tsResult = typesetRegionsOnCanvas(
          baseColor,
          regionsToUse,
          mappedLines,
          {
            cleanOnly: overrideOpts?.cleanOnly ?? typesetCleanOnly,
            fontStyle: overrideOpts?.fontStyle ?? typesetFontStyle,
            fontScale: overrideOpts?.fontScale ?? typesetFontScale,
            cleanMode: overrideOpts?.cleanMode ?? typesetCleanMode,
            align: resolvedAlign,
          },
        );

        setTypesetPreviewUrl(tsResult.dataUrl);
        setLeftTab('preview');
        setPreviewMode('typeset');
      } catch (err) {
        setOcrError(
          err instanceof Error
            ? err.message
            : 'Gagal merender ulang teks ke gambar.',
        );
      }
    },
    [
      activeImage,
      ocrRegions,
      settings.preprocessing.rotation,
      settings.preprocessing.crop,
      settings.preprocessing.scale,
      settings.maxDimension,
      settings.singleLinePerBubble,
      typesetSourceText,
      text,
      resultAlign,
      typesetCleanOnly,
      typesetFontStyle,
      typesetFontScale,
      typesetCleanMode,
    ],
  );

  const handleDownloadTypesetPng = () => {
    if (!typesetPreviewUrl || !activeImage) return;
    const base = activeImage.fileName.replace(/\.[^.]+$/, '');
    const a = document.createElement('a');
    a.href = typesetPreviewUrl;
    a.download = `${base}-typeset.png`;
    a.click();
  };

  const handleStopOcr = async () => {
    if (!isRunningOcr) return;
    setOcrStatus('Stopping...');
    await ocrEngine.cancel();
    setIsRunningOcr(false);
    setOcrStatus('Stopped');
  };

  const handleResetWorkspace = async () => {
    if (isRunningOcr) {
      await handleStopOcr();
    }
    setText('');
    setOcrRegions([]);
    setTypesetPreviewUrl('');
    setTypesetSourceText(null);
    setPreviewMode('processed');
    setConfidence(null);
    setDurationMs(null);
    setOcrProgress(0);
    setOcrStatus('Ready');
    setOcrError(null);
    setIsCropping(false);
    setScanBubbleMode(false);
    setAddBoxMode(false);
    setCropDraft(null);
    setQuickMode('standard');
    setResultAlign('left');
    onUpdateSettings({
      psm: '3',
      textAlignment: 'auto',
      preprocessing: {...DEFAULT_PREPROCESSING},
    });
  };

  const handleAutoOtsu = () => {
    if (!processedCanvasRef.current) return;
    const otsu = computeOtsuThreshold(processedCanvasRef.current);
    updatePre({
      grayscale: true,
      blackAndWhite: true,
      adaptiveThreshold: false,
      thresholdValue: otsu,
    });
  };

  // Crop mouse handlers
  const getRelativeCoords = (clientX: number, clientY: number) => {
    const el = previewContainerRef.current;
    if (!el) return {x: 0, y: 0};
    const rect = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const onCropPointerDown = (e: React.PointerEvent) => {
    if (!isCropping) return;
    const pt = getRelativeCoords(e.clientX, e.clientY);
    setCropDraft({startX: pt.x, startY: pt.y, endX: pt.x, endY: pt.y});
  };

  const onCropPointerMove = (e: React.PointerEvent) => {
    if (!isCropping || !cropDraft) return;
    const pt = getRelativeCoords(e.clientX, e.clientY);
    setCropDraft((prev) => (prev ? {...prev, endX: pt.x, endY: pt.y} : null));
  };

  const onCropPointerUp = () => {
    if (!isCropping || !cropDraft) return;
    const x = Math.min(cropDraft.startX, cropDraft.endX);
    const y = Math.min(cropDraft.startY, cropDraft.endY);
    const width = Math.abs(cropDraft.endX - cropDraft.startX);
    const height = Math.abs(cropDraft.endY - cropDraft.startY);
    const triggerAutoScan = scanBubbleMode;
    const triggerAddBox = addBoxMode;
    setCropDraft(null);
    setIsCropping(false);
    setScanBubbleMode(false);
    setAddBoxMode(false);

    if (width > 0.025 && height > 0.025) {
      if (triggerAddBox) {
        const wRef =
          colorBaseCanvasRef.current?.width || processedDims.w || 1000;
        const hRef =
          colorBaseCanvasRef.current?.height || processedDims.h || 1000;
        const x0 = Math.round(x * wRef);
        const y0 = Math.round(y * hRef);
        const x1 = Math.round((x + width) * wRef);
        const y1 = Math.round((y + height) * hRef);
        const newReg: OcrBubbleRegion = {
          id: `manual_${Date.now()}`,
          x0,
          y0,
          x1,
          y1,
          lineBoxes: [{x0, y0, x1, y1}],
          text: '',
        };
        const nextRegions = [...ocrRegions, newReg];
        setOcrRegions(nextRegions);
        void handleTypesetImage(undefined, nextRegions);
        return;
      }

      const nextPre: PreprocessingOptions = {
        ...settings.preprocessing,
        crop: {x, y, width, height},
      };
      if (triggerAutoScan) {
        const bubblePsm = settings.language.includes('jpn_vert') ? '5' : '6';
        const nextSettings: OcrSettings = {
          ...settings,
          psm: bubblePsm,
          singleLinePerBubble: true,
          preprocessing: nextPre,
        };
        onUpdateSettings({
          psm: bubblePsm,
          singleLinePerBubble: true,
          preprocessing: nextPre,
        });
        setPreviewMode('processed');
        void handleStartOcr(nextSettings, {forceSingleBubble: true});
      } else {
        updatePre({crop: {x, y, width, height}});
      }
    }
  };

  const metrics = computeTextMetrics(text);

  const exportMeta = {
    fileName: activeImage?.fileName || 'van-ocr-document',
    language: settings.language,
    confidence: confidence ?? 0,
    durationMs: durationMs ?? 0,
    textAlign: resultAlign,
    ...metrics,
  };

  const handleCopyAll = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      textareaRef.current?.select();
    }
  };

  const handleSelectAll = () => {
    if (!textareaRef.current) return;
    textareaRef.current.focus();
    textareaRef.current.select();
  };

  const alignClass =
    resultAlign === 'center'
      ? 'text-center'
      : resultAlign === 'right'
        ? 'text-right'
        : 'text-left';

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className="space-y-5 max-w-6xl mx-auto"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,.bmp,image/jpeg,image/png,image/webp,image/bmp"
        multiple
        onChange={handleFileInput}
        className="hidden"
      />

      {/* Empty State: Calm, Spacious Focal Upload Canvas */}
      {!activeImage ? (
        <section
          className={`rounded-2xl border border-dashed p-10 sm:p-16 text-center bg-white dark:bg-slate-900 transition-colors ${
            isDragging
              ? 'border-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/30'
              : 'border-slate-300 dark:border-slate-700'
          }`}
        >
          <div className="max-w-lg mx-auto">
            <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-400 flex items-center justify-center mx-auto">
              <Upload className="w-6 h-6" />
            </div>
            <h2 className="mt-5 font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 text-balance">
              Drop an image here or paste to extract text
            </h2>
            <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Supports JPG, PNG, WEBP, BMP · Automatic centered-text detection, manga/manhwa mode, and offline processing.
            </p>

            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-indigo-700 text-white hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 transition-colors whitespace-nowrap"
              >
                <FolderOpen className="w-4 h-4" />
                Browse Files
              </button>
              <button
                type="button"
                onClick={handlePasteButton}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Clipboard className="w-4 h-4" />
                Paste Clipboard
              </button>
            </div>

            {clipboardNotice && (
              <p className="mt-4 text-xs text-amber-700 dark:text-amber-300">
                {clipboardNotice}
              </p>
            )}

            <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-center gap-4 text-xs text-slate-500 dark:text-slate-400">
              <span>Quick test:</span>
              <button
                type="button"
                onClick={() =>
                  void handleLoadQuickSample(
                    'centered',
                    'sample-centered-poster.png',
                    'centered',
                  )
                }
                className="font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
              >
                Centered Poster
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() =>
                  void handleLoadQuickSample(
                    'manga',
                    'sample-comic-bubbles.png',
                    'manga_horiz',
                  )
                }
                className="font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
              >
                Manga Bubbles
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() =>
                  void handleLoadQuickSample(
                    'invoice',
                    'sample-invoice-receipt.png',
                    'standard',
                  )
                }
                className="font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
              >
                Invoice Receipt
              </button>
            </div>
          </div>
        </section>
      ) : (
        <>
          {/* Slim Top Command Strip */}
          <div
            className={`rounded-xl border bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center justify-between gap-3 transition-colors ${
              isDragging
                ? 'border-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/30'
                : 'border-slate-200/80 dark:border-slate-800/80'
            }`}
          >
            {/* File Switcher + Add */}
            <div className="flex items-center gap-2 overflow-x-auto max-w-full py-0.5">
              {images.map((item) => {
                const isActive = activeImage.id === item.id;
                return (
                  <div
                    key={item.id}
                    className={`inline-flex items-center gap-2 pl-2 pr-1.5 py-1 rounded-lg border text-xs shrink-0 transition-colors ${
                      isActive
                        ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectImage(item.id)}
                      className="flex items-center gap-2 max-w-[150px] truncate font-medium"
                    >
                      <img
                        src={item.originalUrl}
                        alt={item.fileName}
                        className="w-5 h-5 rounded object-cover shrink-0 bg-white"
                      />
                      <span className="truncate">{item.fileName}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveImage(item.id)}
                      aria-label={`Remove ${item.fileName}`}
                      className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Image
              </button>

              {images.length > 1 && (
                <button
                  type="button"
                  onClick={onSendToBatch}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 whitespace-nowrap shrink-0"
                >
                  <Layers className="w-3.5 h-3.5" />
                  Batch ({images.length})
                </button>
              )}
            </div>

            {/* Mode + Language + Primary CTA */}
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="OCR Mode"
                value={quickMode}
                onChange={(e) => applyQuickMode(e.target.value as QuickMode)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              >
                <option value="standard">Mode: Standard Document</option>
                <option value="centered">Mode: Centered Text (Rata Tengah)</option>
                <option value="manga_vert">Mode: Manga Vertical (JP)</option>
                <option value="manga_horiz">Mode: Comic / Webtoon</option>
                <option value="dark_box">Mode: Dark Box / White Text</option>
              </select>

              <select
                aria-label="OCR Language"
                value={settings.language}
                onChange={(e) => {
                  const nextLang = e.target.value;
                  const patch: Partial<OcrSettings> = {language: nextLang};
                  if (nextLang === 'jpn_vert') {
                    patch.psm = '5';
                    setQuickMode('manga_vert');
                  }
                  onUpdateSettings(patch);
                }}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
                {!SUPPORTED_LANGUAGES.some(
                  (l) => l.code === settings.language,
                ) && (
                  <option value={settings.language}>
                    Multi ({settings.language})
                  </option>
                )}
              </select>

              {isRunningOcr ? (
                <button
                  type="button"
                  onClick={handleStopOcr}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors whitespace-nowrap"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop OCR
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStartOcr()}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-xs font-semibold bg-indigo-700 text-white hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 transition-colors whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Start OCR
                </button>
              )}

              <button
                type="button"
                onClick={handleResetWorkspace}
                title="Reset Workspace"
                aria-label="Reset"
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Spacious 2-Column Workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Left Column: Preview & Tabbed Adjustments */}
            <section className="lg:col-span-6 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                {/* Segmented Tab Control */}
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setLeftTab('preview')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      leftTab === 'preview'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeftTab('adjust')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      leftTab === 'adjust'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Adjust &amp; Filters
                  </button>
                </div>

                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  {processedDims.w > 0 && (
                    <span className="hidden xl:inline font-mono tabular-nums">
                      {processedDims.w} × {processedDims.h}
                    </span>
                  )}
                  <div
                    className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800/80 rounded-lg"
                    role="group"
                    aria-label="Preview layer"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewMode('processed')}
                      className={`px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        previewMode === 'processed'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Processed
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode('original')}
                      className={`px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        previewMode === 'original'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Original
                    </button>
                    {typesetPreviewUrl && (
                      <button
                        type="button"
                        onClick={() => setPreviewMode('typeset')}
                        className={`px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          previewMode === 'typeset'
                            ? 'bg-indigo-700 text-white shadow-xs'
                            : 'text-indigo-700 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                        }`}
                      >
                        Typeset
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {leftTab === 'preview' ? (
                <>
                  {/* Airy Image Canvas */}
                  <div className="flex-1 p-5 bg-slate-100/60 dark:bg-slate-950/60 flex items-center justify-center min-h-[380px] max-h-[520px] overflow-auto">
                    <div
                      ref={previewContainerRef}
                      onPointerDown={onCropPointerDown}
                      onPointerMove={onCropPointerMove}
                      onPointerUp={onCropPointerUp}
                      className={`relative inline-block select-none ${
                        isCropping ? 'cursor-crosshair' : ''
                      }`}
                    >
                      <img
                        src={
                          previewMode === 'typeset' && typesetPreviewUrl
                            ? typesetPreviewUrl
                            : previewMode === 'original' || !processedPreviewUrl
                              ? activeImage.originalUrl
                              : processedPreviewUrl
                        }
                        alt={activeImage.fileName}
                        draggable={false}
                        className="max-h-[460px] w-auto object-contain rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white"
                      />
                      {isCropping && cropDraft && (
                        <div
                          className="absolute border-2 border-indigo-500 bg-indigo-500/20 pointer-events-none"
                          style={{
                            left: `${Math.min(cropDraft.startX, cropDraft.endX) * 100}%`,
                            top: `${Math.min(cropDraft.startY, cropDraft.endY) * 100}%`,
                            width: `${Math.abs(cropDraft.endX - cropDraft.startX) * 100}%`,
                            height: `${Math.abs(cropDraft.endY - cropDraft.startY) * 100}%`,
                          }}
                        />
                      )}
                      {isProcessingPreview && (
                        <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-md bg-slate-900/80 text-white text-[11px] font-mono">
                          Rendering...
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Clean Quick Tools Footer */}
                  <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isRunningOcr}
                          onClick={() => {
                            setPreviewMode('original');
                            if (isCropping && scanBubbleMode) {
                              setIsCropping(false);
                              setScanBubbleMode(false);
                            } else {
                              setAddBoxMode(false);
                              setScanBubbleMode(true);
                              setIsCropping(true);
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                            isCropping && scanBubbleMode
                              ? 'bg-indigo-700 text-white'
                              : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                          }`}
                        >
                          <Focus className="w-3.5 h-3.5" />
                          {isCropping && scanBubbleMode
                            ? 'Drag Area...'
                            : 'Scan Bubble'}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setPreviewMode('original');
                            if (isCropping && !scanBubbleMode && !addBoxMode) {
                              setIsCropping(false);
                            } else {
                              setScanBubbleMode(false);
                              setAddBoxMode(false);
                              setIsCropping(true);
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                            isCropping && !scanBubbleMode && !addBoxMode
                              ? 'bg-indigo-700 text-white'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Crop className="w-3.5 h-3.5" />
                          {isCropping && !scanBubbleMode && !addBoxMode
                            ? 'Drag Crop...'
                            : 'Crop'}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (isCropping && addBoxMode) {
                              setIsCropping(false);
                              setAddBoxMode(false);
                            } else {
                              setScanBubbleMode(false);
                              setAddBoxMode(true);
                              setIsCropping(true);
                            }
                          }}
                          title="Tandai kotak balon teks secara manual untuk dibersihkan & diisi teks"
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                            isCropping && addBoxMode
                              ? 'bg-indigo-700 text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {isCropping && addBoxMode ? 'Drag Box...' : 'Bubble Box'}
                        </button>

                        {settings.preprocessing.crop && (
                          <button
                            type="button"
                            onClick={() => updatePre({crop: null})}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 whitespace-nowrap"
                          >
                            Clear Crop
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          updatePre({
                            rotation:
                              ((settings.preprocessing.rotation + 90 + 540) %
                                360) -
                              180,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        Rotate 90°
                      </button>
                    </div>

                    {previewMode === 'typeset' && typesetPreviewUrl && (
                      <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const next = !typesetCleanOnly;
                              setTypesetCleanOnly(next);
                              void handleTypesetImage(undefined, undefined, {
                                cleanOnly: next,
                              });
                            }}
                            className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                              typesetCleanOnly
                                ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {typesetCleanOnly ? 'Clean Only (Hapus Saja)' : 'Replace Text'}
                          </button>

                          <select
                            aria-label="Typeset clean mode"
                            value={typesetCleanMode}
                            onChange={(e) => {
                              const next = e.target.value as 'lines' | 'box';
                              setTypesetCleanMode(next);
                              void handleTypesetImage(undefined, undefined, {
                                cleanMode: next,
                              });
                            }}
                            className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs text-slate-800 dark:text-slate-100"
                          >
                            <option value="lines">Clean: Tight Lines</option>
                            <option value="box">Clean: Full Box</option>
                          </select>

                          {!typesetCleanOnly && (
                            <>
                              <select
                                aria-label="Typeset font style"
                                value={typesetFontStyle}
                                onChange={(e) => {
                                  const next = e.target
                                    .value as TypesetFontStyle;
                                  setTypesetFontStyle(next);
                                  void handleTypesetImage(
                                    undefined,
                                    undefined,
                                    {fontStyle: next},
                                  );
                                }}
                                className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs text-slate-800 dark:text-slate-100"
                              >
                                <option value="comic">Font: Comic</option>
                                <option value="sans">Font: Clean Sans</option>
                                <option value="serif">Font: Serif</option>
                              </select>

                              <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-1.5 py-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = Math.max(
                                      0.7,
                                      Number((typesetFontScale - 0.1).toFixed(1)),
                                    );
                                    setTypesetFontScale(next);
                                    void handleTypesetImage(
                                      undefined,
                                      undefined,
                                      {fontScale: next},
                                    );
                                  }}
                                  className="px-1.5 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded font-mono"
                                  aria-label="Decrease font scale"
                                >
                                  -
                                </button>
                                <span className="font-mono tabular-nums text-[11px] px-1">
                                  {Math.round(typesetFontScale * 100)}%
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = Math.min(
                                      1.5,
                                      Number((typesetFontScale + 0.1).toFixed(1)),
                                    );
                                    setTypesetFontScale(next);
                                    void handleTypesetImage(
                                      undefined,
                                      undefined,
                                      {fontScale: next},
                                    );
                                  }}
                                  className="px-1.5 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded font-mono"
                                  aria-label="Increase font scale"
                                >
                                  +
                                </button>
                              </div>
                            </>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={handleDownloadTypesetPng}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md font-semibold bg-indigo-700 text-white hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 whitespace-nowrap"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          Download PNG
                        </button>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                /* Adjust & Filters Tab (Uncluttered & Generously Spaced) */
                <div className="flex-1 p-6 space-y-6 overflow-y-auto max-h-[570px]">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Image Filters
                    </h3>
                    <div className="flex items-center gap-3 text-xs">
                      <button
                        type="button"
                        onClick={handleAutoOtsu}
                        className="font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
                      >
                        Auto Otsu
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            preprocessing: {...DEFAULT_PREPROCESSING},
                          })
                        }
                        className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                      >
                        Reset Filters
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    {[
                      {key: 'grayscale', label: 'Grayscale'},
                      {key: 'adaptiveThreshold', label: 'Adaptive Threshold'},
                      {key: 'blackAndWhite', label: 'Black & White'},
                      {key: 'comicDescreen', label: 'Descreen Halftone'},
                      {key: 'bubbleIsolation', label: 'Suppress Panel Art'},
                      {key: 'invert', label: 'Invert Colors'},
                      {key: 'sharpen', label: 'Sharpen Edges'},
                      {key: 'noiseReduction', label: 'Noise Reduction'},
                    ].map((opt) => {
                      const checked = Boolean(
                        settings.preprocessing[
                          opt.key as keyof PreprocessingOptions
                        ],
                      );
                      return (
                        <label
                          key={opt.key}
                          className="flex items-center gap-2.5 cursor-pointer select-none text-slate-700 dark:text-slate-300 py-1"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const val = e.target.checked;
                              if (opt.key === 'adaptiveThreshold' && val) {
                                updatePre({
                                  adaptiveThreshold: true,
                                  blackAndWhite: false,
                                });
                              } else if (opt.key === 'blackAndWhite' && val) {
                                updatePre({
                                  blackAndWhite: true,
                                  adaptiveThreshold: false,
                                });
                              } else {
                                updatePre({[opt.key]: val});
                              }
                            }}
                            className="rounded border-slate-300 dark:border-slate-600 text-indigo-700 focus:ring-indigo-600"
                          />
                          <span>{opt.label}</span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4 text-xs">
                    <div>
                      <div className="flex justify-between mb-1.5">
                        <span className="text-slate-600 dark:text-slate-400">
                          Contrast
                        </span>
                        <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {settings.preprocessing.contrast > 0 ? '+' : ''}
                          {settings.preprocessing.contrast}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-100}
                        max={100}
                        value={settings.preprocessing.contrast}
                        onChange={(e) =>
                          updatePre({contrast: Number(e.target.value)})
                        }
                        className="w-full accent-indigo-700"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between mb-1.5">
                        <span className="text-slate-600 dark:text-slate-400">
                          Brightness
                        </span>
                        <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {settings.preprocessing.brightness > 0 ? '+' : ''}
                          {settings.preprocessing.brightness}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-100}
                        max={100}
                        value={settings.preprocessing.brightness}
                        onChange={(e) =>
                          updatePre({brightness: Number(e.target.value)})
                        }
                        className="w-full accent-indigo-700"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between mb-1.5">
                        <span className="text-slate-600 dark:text-slate-400">
                          B&amp;W Threshold
                        </span>
                        <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {settings.preprocessing.thresholdValue}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={255}
                        value={settings.preprocessing.thresholdValue}
                        onChange={(e) =>
                          updatePre({
                            thresholdValue: Number(e.target.value),
                            blackAndWhite: true,
                            adaptiveThreshold: false,
                          })
                        }
                        className="w-full accent-indigo-700"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between mb-1.5">
                        <span className="text-slate-600 dark:text-slate-400">
                          Upscaling / Resize
                        </span>
                        <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {settings.preprocessing.scale.toFixed(1)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={3.0}
                        step={0.1}
                        value={settings.preprocessing.scale}
                        onChange={(e) =>
                          updatePre({scale: Number(e.target.value)})
                        }
                        className="w-full accent-indigo-700"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between mb-1.5">
                        <span className="text-slate-600 dark:text-slate-400">
                          Rotation
                        </span>
                        <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {settings.preprocessing.rotation}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        value={settings.preprocessing.rotation}
                        onChange={(e) =>
                          updatePre({rotation: Number(e.target.value)})
                        }
                        className="w-full accent-indigo-700"
                      />
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                    <label
                      htmlFor="adjust-psm"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Page Segmentation (PSM)
                    </label>
                    <select
                      id="adjust-psm"
                      value={settings.psm}
                      onChange={(e) => onUpdateSettings({psm: e.target.value})}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                    >
                      {PSM_OPTIONS.map((p) => (
                        <option key={p.value} value={p.value}>
                          PSM {p.value}: {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </section>

            {/* Right Column: Clean Result Editor & Exports */}
            <section className="lg:col-span-6 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
              {/* Header: Text Alignment Toggle + Quiet Metadata */}
              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div
                  className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg"
                  role="group"
                  aria-label="Text alignment"
                >
                  <button
                    type="button"
                    onClick={() => setResultAlign('left')}
                    title="Rata Kiri (Left)"
                    aria-label="Align Left"
                    className={`p-1.5 rounded-md transition-colors ${
                      resultAlign === 'left'
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <AlignLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setResultAlign('center')}
                    title="Rata Tengah (Center)"
                    aria-label="Align Center"
                    className={`p-1.5 rounded-md transition-colors ${
                      resultAlign === 'center'
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <AlignCenter className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setResultAlign('right')}
                    title="Rata Kanan (Right)"
                    aria-label="Align Right"
                    className={`p-1.5 rounded-md transition-colors ${
                      resultAlign === 'right'
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <AlignRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Quiet Unboxed Summary */}
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {isRunningOcr ? (
                    <span className="text-indigo-700 dark:text-indigo-400 font-medium">
                      {ocrStatus} · {ocrProgress}%
                    </span>
                  ) : text ? (
                    <span>
                      {metrics.wordCount} words · {metrics.lineCount} lines
                      {confidence !== null ? ` · ${confidence}%` : ''}
                      {durationMs !== null
                        ? ` · ${durationMs >= 1000 ? `${(durationMs / 1000).toFixed(1)}s` : `${durationMs}ms`}`
                        : ''}
                    </span>
                  ) : (
                    <span>{ocrStatus}</span>
                  )}
                </div>
              </div>

              {/* Subtle Progress Line (Visible when running or > 0 & < 100) */}
              {(isRunningOcr || (ocrProgress > 0 && ocrProgress < 100)) && (
                <div className="h-1 w-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full bg-indigo-600 transition-all duration-150"
                    style={{width: `${ocrProgress}%`}}
                  />
                </div>
              )}

              {ocrError && (
                <div className="px-5 py-2.5 bg-red-50 dark:bg-red-950/30 border-b border-red-100 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
                  {ocrError}
                </div>
              )}

              {/* Spacious Text Output Area */}
              <div className="flex-1 p-5 flex flex-col">
                <textarea
                  ref={textareaRef}
                  value={text}
                  readOnly={!isEditable}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      isEditable &&
                      settings.prefixNewlinesWithDashColon &&
                      !e.ctrlKey &&
                      !e.metaKey &&
                      !e.altKey
                    ) {
                      e.preventDefault();
                      const el = e.currentTarget;
                      const start = el.selectionStart ?? text.length;
                      const end = el.selectionEnd ?? start;
                      const insertion = '\n-: ';
                      const nextValue =
                        text.slice(0, start) + insertion + text.slice(end);
                      setText(nextValue);
                      const nextCursor = start + insertion.length;
                      requestAnimationFrame(() => {
                        if (textareaRef.current) {
                          textareaRef.current.selectionStart = nextCursor;
                          textareaRef.current.selectionEnd = nextCursor;
                        }
                      });
                    }
                  }}
                  placeholder="Click Start OCR (or use Scan Bubble on a speech bubble) to extract text here..."
                  rows={14}
                  aria-label="Extracted OCR text"
                  className={`w-full flex-1 min-h-[340px] rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/60 p-5 text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600/40 resize-none ${alignClass}`}
                />
              </div>

              {/* Clean Combined Action & Export Footer */}
              <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!text}
                    onClick={handleCopyAll}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-indigo-600" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy All Text
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={!text}
                    onClick={handleSelectAll}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditable((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      isEditable
                        ? 'text-indigo-700 dark:text-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {isEditable ? 'Editable' : 'Locked'}
                  </button>
                  <button
                    type="button"
                    disabled={!text}
                    onClick={() => setText('')}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-40 whitespace-nowrap"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextEnabled = !settings.prefixNewlinesWithDashColon;
                      onUpdateSettings({
                        prefixNewlinesWithDashColon: nextEnabled,
                      });
                      if (text.trim()) {
                        setText(
                          nextEnabled
                            ? formatLineStartPrefix(text)
                            : stripLineStartPrefix(text),
                        );
                      }
                    }}
                    title="Tambahkan -: di setiap awal baris / Enter"
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-medium transition-colors whitespace-nowrap ${
                      settings.prefixNewlinesWithDashColon
                        ? 'text-indigo-700 dark:text-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    -: Prefix
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextEnabled = !settings.singleLinePerBubble;
                      onUpdateSettings({singleLinePerBubble: nextEnabled});
                      if (nextEnabled && text.trim()) {
                        setText(
                          mergeTextBlocksToSingleLinePerBubble(
                            text,
                            settings.language,
                            settings.prefixNewlinesWithDashColon,
                          ),
                        );
                      }
                    }}
                    title="Gabungkan 1 bubble manga/manhwa menjadi 1 kalimat / 1 kali Enter"
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      settings.singleLinePerBubble
                        ? 'text-indigo-700 dark:text-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    1 Bubble = 1 Line
                  </button>
                  <button
                    type="button"
                    disabled={!text && ocrRegions.length === 0}
                    onClick={() => void handleTypesetImage(text)}
                    title="Hapus teks asli pada gambar mengikuti warna di sekitarnya dan masukkan teks ini ke dalamnya"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-40 whitespace-nowrap ${
                      previewMode === 'typeset'
                        ? 'bg-indigo-700 text-white'
                        : 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                    }`}
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    Typeset Image
                  </button>
                  <button
                    type="button"
                    disabled={!text}
                    onClick={() => setShowTranslate((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-40 whitespace-nowrap ${
                      showTranslate
                        ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Languages className="w-3.5 h-3.5" />
                    Translate
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!text}
                    onClick={() => downloadTxt(text, exportMeta.fileName)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    TXT
                  </button>
                  <button
                    type="button"
                    disabled={!text}
                    onClick={() =>
                      void downloadDocx(text, exportMeta, exportMeta.fileName)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    DOCX
                  </button>
                  <button
                    type="button"
                    disabled={!text}
                    onClick={() =>
                      downloadHtml(text, exportMeta, exportMeta.fileName)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    HTML
                  </button>
                  <button
                    type="button"
                    disabled={!text}
                    onClick={() =>
                      downloadJson(text, exportMeta, exportMeta.fileName)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    <FileJson className="w-3.5 h-3.5" />
                    JSON
                  </button>
                </div>
              </div>

              {showTranslate && text.trim() && (
                <TranslatePanel
                  sourceText={text}
                  ocrLanguage={settings.language}
                  fileName={exportMeta.fileName}
                  settings={settings}
                  onUpdateSettings={onUpdateSettings}
                  onApplyToMainText={(translated) => setText(translated)}
                  onApplyToImage={(translated) => {
                    setText(translated);
                    void handleTypesetImage(translated);
                  }}
                />
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};
