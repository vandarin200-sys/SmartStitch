import {
  createThumbnailDataUrl,
  processImageWithCanvas,
} from './imageProcessing';
import {addHistoryRecord} from './history';
import {ocrEngine} from './ocrEngine';
import type {OcrSettings} from './settings';

export type BatchItemStatus =
  | 'queued'
  | 'processing'
  | 'done'
  | 'error'
  | 'cancelled';

export interface BatchQueueItem {
  id: string;
  fileName: string;
  fileSize: number;
  previewUrl: string;
  file?: Blob;
  status: BatchItemStatus;
  progress: number;
  statusLabel: string;
  text: string;
  confidence: number;
  durationMs: number;
  charCount: number;
  wordCount: number;
  lineCount: number;
  textAlign?: 'left' | 'center' | 'right';
  error?: string;
}

export interface BatchCallbacks {
  onItemUpdate: (id: string, patch: Partial<BatchQueueItem>) => void;
  onOverallProgress: (percent: number) => void;
  shouldCancel: () => boolean;
}

export async function runBatchQueue(
  items: BatchQueueItem[],
  settings: OcrSettings,
  callbacks: BatchCallbacks,
): Promise<void> {
  const pendingItems = items.filter(
    (item) => item.status === 'queued' || item.status === 'error' || item.status === 'cancelled',
  );
  const total = pendingItems.length;
  if (total === 0) return;

  for (let i = 0; i < total; i++) {
    if (callbacks.shouldCancel()) {
      for (let j = i; j < total; j++) {
        callbacks.onItemUpdate(pendingItems[j].id, {
          status: 'cancelled',
          statusLabel: 'Cancelled',
        });
      }
      break;
    }

    const item = pendingItems[i];
    callbacks.onItemUpdate(item.id, {
      status: 'processing',
      progress: 5,
      statusLabel: 'Preprocessing image',
      error: undefined,
    });

    try {
      const processed = await processImageWithCanvas(
        item.previewUrl,
        {...settings.preprocessing, crop: null},
        settings.maxDimension,
        item.file,
      );

      if (callbacks.shouldCancel()) {
        callbacks.onItemUpdate(item.id, {
          status: 'cancelled',
          statusLabel: 'Cancelled',
        });
        continue;
      }

      const result = await ocrEngine.runOcr(
        processed.canvas,
        settings,
        (prog) => {
          callbacks.onItemUpdate(item.id, {
            progress: prog.progress,
            statusLabel: prog.status,
          });
          const overall = Math.round(
            ((i + prog.progress / 100) / total) * 100,
          );
          callbacks.onOverallProgress(overall);
        },
      );

      callbacks.onItemUpdate(item.id, {
        status: 'done',
        progress: 100,
        statusLabel: 'Completed',
        text: result.text,
        confidence: result.confidence,
        durationMs: result.durationMs,
        charCount: result.charCount,
        wordCount: result.wordCount,
        lineCount: result.lineCount,
        textAlign: result.detectedAlignment,
      });

      if (settings.autoSaveHistory) {
        const thumbUrl = createThumbnailDataUrl(processed.canvas, 280);
        await addHistoryRecord({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          fileName: item.fileName,
          thumbnailDataUrl: thumbUrl,
          imageDataUrl: processed.dataUrl,
          text: result.text,
          confidence: result.confidence,
          durationMs: result.durationMs,
          charCount: result.charCount,
          wordCount: result.wordCount,
          lineCount: result.lineCount,
          language: result.language,
          textAlign: result.detectedAlignment,
          createdAt: Date.now(),
        });
      }

      callbacks.onOverallProgress(Math.round(((i + 1) / total) * 100));
    } catch (err) {
      const isAbort =
        err instanceof DOMException && err.name === 'AbortError';
      callbacks.onItemUpdate(item.id, {
        status: isAbort ? 'cancelled' : 'error',
        statusLabel: isAbort ? 'Cancelled' : 'Failed',
        error: isAbort
          ? 'Processing stopped by user.'
          : err instanceof Error
            ? err.message
            : 'Unexpected OCR error.',
      });
      if (isAbort) {
        for (let j = i + 1; j < total; j++) {
          callbacks.onItemUpdate(pendingItems[j].id, {
            status: 'cancelled',
            statusLabel: 'Cancelled',
          });
        }
        break;
      }
    }
  }
}
