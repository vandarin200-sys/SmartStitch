import {createWorker, OEM, PSM, type Block, type Worker} from 'tesseract.js';
import {sliceTallCanvasWithOffsets} from './imageProcessing';
import type {OcrSettings} from './settings';
import {SUPPORTED_LANGUAGES} from './settings';

export type DetectedTextAlignment = 'left' | 'center' | 'right';

export interface OcrBubbleLineBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrBubbleRegion {
  id: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  lineBoxes: OcrBubbleLineBox[];
  text: string;
}

export interface OcrProgressUpdate {
  status: string;
  progress: number; // 0 to 100
}

export interface OcrResult {
  text: string;
  confidence: number;
  durationMs: number;
  charCount: number;
  wordCount: number;
  lineCount: number;
  language: string;
  detectedAlignment: DetectedTextAlignment;
  regions: OcrBubbleRegion[];
}

const BUNDLED_LANGS = new Set(
  SUPPORTED_LANGUAGES.filter((l) => l.bundled).map((l) => l.code),
);

/**
 * URL absolut untuk aset bawaan VAN-OCR (worker, core WASM, data bahasa).
 * Aplikasi ini berjalan di bawah base '/ocr/' sebagai tab OCR SmartStitch,
 * jadi path tidak boleh lagi mengasumsikan root '/' server.
 */
function appUrl(path: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  const clean = path.replace(/^\/+/, '');
  if (typeof window !== 'undefined' && window.location.origin) {
    return `${window.location.origin}${base}${clean}`;
  }
  return `${base}${clean}`;
}

function getLangPath(languageSpec: string): string {
  const parts = languageSpec
    .split('+')
    .map((s) => s.trim())
    .filter(Boolean);
  const allBundled =
    parts.length > 0 && parts.every((code) => BUNDLED_LANGS.has(code));
  if (allBundled && typeof window !== 'undefined') {
    return appUrl('vendor/tesseract/lang-data');
  }
  return 'https://cdn.jsdelivr.net/npm/@tesseract.js-data';
}

function resolveLangBaseUrl(languageSpec: string): string | undefined {
  const parts = languageSpec
    .split('+')
    .map((s) => s.trim())
    .filter(Boolean);
  const allBundled =
    parts.length > 0 && parts.every((code) => BUNDLED_LANGS.has(code));
  if (allBundled && typeof window !== 'undefined') {
    return appUrl('vendor/tesseract/lang-data');
  }
  return undefined;
}

function formatStatusLabel(rawStatus: string): string {
  const map: Record<string, string> = {
    'loading tesseract core': 'Loading OCR core engine',
    'initializing tesseract': 'Initializing OCR engine',
    'initialized tesseract': 'Engine initialized',
    'loading language traineddata': 'Loading language data',
    'loaded language traineddata': 'Language data ready',
    'initializing api': 'Configuring recognition parameters',
    'initialized api': 'Starting recognition',
    'recognizing text': 'Recognizing text',
  };
  return map[rawStatus.toLowerCase()] || rawStatus;
}

export function cleanComicOcrText(
  rawText: string,
  language: string,
  enableCleanup: boolean,
): string {
  let text = rawText.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  if (!enableCleanup) return text;

  const isCjk = /(jpn|chi_sim|chi_tra)/i.test(language);

  const lines = text.split('\n').map((line) => {
    let cleaned = line.trim();
    if (isCjk) {
      // Remove Tesseract's spurious spaces between Japanese/Chinese characters
      cleaned = cleaned.replace(
        /([\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff\uff00-\uffef])\s+(?=[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff\uff00-\uffef])/g,
        '$1',
      );
    }
    // Drop pure panel-border / halftone symbol noise lines (1-3 stray marks)
    if (/^[|¦_~`^\\/\-–—.=+*•·]{1,3}$/.test(cleaned)) {
      return '';
    }
    return cleaned;
  });

  text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return text;
}

export function formatLineStartPrefix(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n');
  if (!normalized.trim()) return '';
  return normalized
    .split('\n')
    .map((line) => {
      const trimmedLeft = line.trimStart();
      if (!trimmedLeft) return '';
      if (/^-:\s*/.test(trimmedLeft)) {
        return trimmedLeft.replace(/^-:\s*/, '-: ');
      }
      return `-: ${trimmedLeft}`;
    })
    .join('\n');
}

export function stripLineStartPrefix(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/^\s*-:\s?/, ''))
    .join('\n');
}

export function joinLinesAsSentence(lines: string[], language: string): string {
  const isCjk = /(jpn|chi_sim|chi_tra)/i.test(language);
  let out = '';
  for (const rawPart of lines) {
    const part = rawPart.trim();
    if (!part) continue;
    if (!out) {
      out = part;
      continue;
    }
    if (isCjk) {
      const prevLast = out[out.length - 1];
      const nextFirst = part[0];
      const bothAsciiWord =
        /[A-Za-z0-9]/.test(prevLast) && /[A-Za-z0-9]/.test(nextFirst);
      out += bothAsciiWord ? ` ${part}` : part;
    } else if (/[A-Za-z]-$/.test(out) && /^[a-z]/.test(part)) {
      out = out.slice(0, -1) + part;
    } else {
      out += ` ${part}`;
    }
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

function hasTerminalSentenceStop(text: string): boolean {
  return /[.!?。！？]["'”’)\]]*$/.test(text.trim());
}

function startsLikeContinuation(text: string): boolean {
  const t = text.trim();
  return /^[a-z,;:.!?…)\]"'”’—\-]/.test(t);
}

export function mergeTextBlocksToSingleLinePerBubble(
  text: string,
  language: string,
  hasDashPrefix = false,
): string {
  const raw = stripLineStartPrefix(text).trim();
  if (!raw) return '';
  // Pisahkan blok pada baris kosong, lalu — penting — pisahkan lagi di dalam
  // blok berdasarkan akhir kalimat. Teks mentah Tesseract antar-gelembung
  // biasanya hanya dipisahkan satu '\n' (bukan baris kosong), jadi tanpa
  // langkah ini seluruh halaman menyatu menjadi SATU baris dan prefix "-:"
  // hanya muncul sekali di awal. Dengan pemecahan per kalimat terminal,
  // setiap bubble/kalimat mendapat barisnya sendiri (satu Enter).
  const blocks = raw
    .split(/\n\s*\n+/)
    .flatMap((block) => {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      const segments: string[] = [];
      let current: string[] = [];
      for (const line of lines) {
        current.push(line);
        const joined = joinLinesAsSentence(current, language);
        if (hasTerminalSentenceStop(joined)) {
          segments.push(joined);
          current = [];
        }
      }
      if (current.length) {
        segments.push(joinLinesAsSentence(current, language));
      }
      return segments;
    })
    .filter(Boolean);

  const mergedBlocks: string[] = [];
  for (const blk of blocks) {
    const lastIdx = mergedBlocks.length - 1;
    if (
      lastIdx >= 0 &&
      !hasTerminalSentenceStop(mergedBlocks[lastIdx]) &&
      startsLikeContinuation(blk)
    ) {
      mergedBlocks[lastIdx] = joinLinesAsSentence(
        [mergedBlocks[lastIdx], blk],
        language,
      );
    } else {
      mergedBlocks.push(blk);
    }
  }

  const merged = mergedBlocks.join('\n');
  return hasDashPrefix ? formatLineStartPrefix(merged) : merged;
}

async function toSafeRecognitionInput(
  source: HTMLCanvasElement | string | Blob,
): Promise<string | Blob> {
  if (typeof source === 'string' || source instanceof Blob) {
    return source;
  }
  if (source.width <= 0 || source.height <= 0) {
    throw new Error('Image dimensions are invalid (0px) after preprocessing.');
  }
  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      source.toBlob((b) => resolve(b), 'image/png');
    } catch {
      resolve(null);
    }
  });
  if (blob && blob.size > 0) {
    return blob;
  }
  return source.toDataURL('image/png');
}

function normalizeOcrError(err: unknown, languageSpec: string): Error {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : 'OCR engine encountered an error.';

  if (
    /Network error while fetching|Failed to fetch|NetworkError/i.test(raw)
  ) {
    return new Error(
      `Gagal mengunduh paket bahasa (${languageSpec}). Periksa koneksi internet atau cache bahasa di Settings terlebih dahulu.`,
    );
  }
  if (/initialization failed|Aborted|RuntimeError|Out of memory/i.test(raw)) {
    return new Error(
      `Mesin OCR gagal memproses gambar (${raw}). Coba kurangi skala/dimensi atau ubah mode bahasa.`,
    );
  }
  return new Error(raw);
}

interface ExtractedLineBox {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  midX: number;
  width: number;
  height: number;
  // Index paragraf asal dari Tesseract (batasan gelembung/blok yang nyata).
  paraId?: number;
}

function sortBubbleGroupsInReadingOrder(
  groups: ExtractedLineBox[][],
  rightToLeftSameRow: boolean,
): ExtractedLineBox[][] {
  if (groups.length <= 1) return groups;

  const boxes = groups.map((grp) => {
    const x0 = Math.min(...grp.map((l) => l.x0));
    const y0 = Math.min(...grp.map((l) => l.y0));
    const x1 = Math.max(...grp.map((l) => l.x1));
    const y1 = Math.max(...grp.map((l) => l.y1));
    return {
      grp,
      x0,
      y0,
      x1,
      y1,
      height: Math.max(1, y1 - y0),
    };
  });

  boxes.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

  // Partition into visual row bands so sorting stays strictly transitive
  const bands: {minY: number; maxY: number; items: typeof boxes}[] = [];
  for (const item of boxes) {
    const lastBand = bands[bands.length - 1];
    if (lastBand) {
      const overlap =
        Math.min(lastBand.maxY, item.y1) - Math.max(lastBand.minY, item.y0);
      const minH = Math.min(
        Math.max(1, lastBand.maxY - lastBand.minY),
        item.height,
      );
      if (overlap >= minH * 0.32) {
        lastBand.items.push(item);
        lastBand.minY = Math.min(lastBand.minY, item.y0);
        lastBand.maxY = Math.max(lastBand.maxY, item.y1);
        continue;
      }
    }
    bands.push({minY: item.y0, maxY: item.y1, items: [item]});
  }

  const ordered: ExtractedLineBox[][] = [];
  for (const band of bands) {
    band.items.sort((a, b) =>
      rightToLeftSameRow ? b.x1 - a.x1 || a.y0 - b.y0 : a.x0 - b.x0 || a.y0 - b.y0,
    );
    for (const item of band.items) {
      ordered.push(item.grp);
    }
  }
  return ordered;
}

function getGroupBounds(grp: ExtractedLineBox[]): {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  midX: number;
  width: number;
  height: number;
  medianLineH: number;
} {
  const x0 = Math.min(...grp.map((l) => l.x0));
  const y0 = Math.min(...grp.map((l) => l.y0));
  const x1 = Math.max(...grp.map((l) => l.x1));
  const y1 = Math.max(...grp.map((l) => l.y1));
  const hs = [...grp].map((l) => l.height).sort((a, b) => a - b);
  return {
    x0,
    y0,
    x1,
    y1,
    midX: (x0 + x1) / 2,
    width: Math.max(1, x1 - x0),
    height: Math.max(1, y1 - y0),
    medianLineH: hs[Math.floor(hs.length / 2)] || 18,
  };
}

function mergeContinuationBubbleGroups(
  groups: ExtractedLineBox[][],
  language: string,
  globalMedianH: number,
  isVertical: boolean,
): ExtractedLineBox[][] {
  if (groups.length <= 1) return groups;

  const result: ExtractedLineBox[][] = [];
  for (const grp of groups) {
    if (result.length === 0) {
      result.push([...grp]);
      continue;
    }

    const currBox = getGroupBounds(grp);
    const currText = joinLinesAsSentence(
      grp.map((l) => l.text),
      language,
    );
    const currCont = startsLikeContinuation(currText);

    // Check up to 2 most recent groups in case an unrelated side bubble sat in the same row band
    let targetIdx = -1;
    for (let k = result.length - 1; k >= Math.max(0, result.length - 2); k--) {
      const prev = result[k];
      const prevBox = getGroupBounds(prev);
      const prevText = joinLinesAsSentence(
        prev.map((l) => l.text),
        language,
      );
      const prevIncomplete = !hasTerminalSentenceStop(prevText);
      const prevEndsEllipsis = /(\.\.\.|…)$/.test(prevText.trim());

      if (isVertical) {
        const hGap = prevBox.x0 - currBox.x1;
        const vOverlap =
          Math.min(currBox.y1, prevBox.y1) - Math.max(currBox.y0, prevBox.y0);
        const refW = Math.max(20, prevBox.width / Math.max(1, prev.length));
        if (
          prevIncomplete &&
          hGap >= -refW * 0.6 &&
          hGap <= refW * 2.5 &&
          vOverlap >= -Math.min(currBox.height, prevBox.height) * 0.35
        ) {
          targetIdx = k;
          break;
        }
        continue;
      }

      const localH = Math.max(
        globalMedianH,
        prevBox.medianLineH,
        currBox.medianLineH,
      );
      const vGap = currBox.y0 - prevBox.y1;
      const horizOverlapPx =
        Math.min(currBox.x1, prevBox.x1) - Math.max(currBox.x0, prevBox.x0);
      const maxW = Math.max(currBox.width, prevBox.width);
      const midDiff = Math.abs(currBox.midX - prevBox.midX);

      const sameColumn =
        horizOverlapPx > -localH * 0.8 &&
        (midDiff <= maxW * 0.78 ||
          Math.abs(currBox.x0 - prevBox.x0) <= localH * 2.5);

      if (!sameColumn || vGap < -localH * 0.6) continue;

      const tightContinuation =
        (vGap <= localH * 2.1 ||
          (vGap <= localH * 2.35 && midDiff <= maxW * 0.48)) &&
        (prevIncomplete || currCont);
      const strongTextContinuation =
        vGap <= localH * 3.1 &&
        (currCont || (prevEndsEllipsis && /^[a-z]/.test(currText.trim())));
      const tinyOrphanTail =
        grp.length === 1 &&
        currText.length <= 6 &&
        vGap <= localH * 2.4 &&
        prevIncomplete;

      if (tightContinuation || strongTextContinuation || tinyOrphanTail) {
        targetIdx = k;
        break;
      }
    }

    if (targetIdx >= 0) {
      result[targetIdx].push(...grp);
    } else {
      result.push([...grp]);
    }
  }
  return result;
}

function buildRegionsFromGroups(
  groups: ExtractedLineBox[][],
  texts: string[],
  offsetY = 0,
): OcrBubbleRegion[] {
  const regions: OcrBubbleRegion[] = [];
  for (let i = 0; i < groups.length; i++) {
    const grp = groups[i];
    const txt = (texts[i] || '').trim();
    if (!grp.length || !txt) continue;
    const x0 = Math.min(...grp.map((l) => l.x0));
    const y0 = Math.min(...grp.map((l) => l.y0)) + offsetY;
    const x1 = Math.max(...grp.map((l) => l.x1));
    const y1 = Math.max(...grp.map((l) => l.y1)) + offsetY;
    regions.push({
      id: `reg_${offsetY}_${i}_${Math.round(x0)}_${Math.round(y0)}`,
      x0,
      y0,
      x1,
      y1,
      lineBoxes: grp.map((l) => ({
        x0: l.x0,
        y0: l.y0 + offsetY,
        x1: l.x1,
        y1: l.y1 + offsetY,
      })),
      text: txt,
    });
  }
  return regions;
}

function mergeSliceRegions(allRegions: OcrBubbleRegion[]): OcrBubbleRegion[] {
  const deduped: OcrBubbleRegion[] = [];
  for (const reg of allRegions) {
    const regArea = Math.max(1, (reg.x1 - reg.x0) * (reg.y1 - reg.y0));
    const dupIdx = deduped.findIndex((existing) => {
      const ix = Math.max(0, Math.min(existing.x1, reg.x1) - Math.max(existing.x0, reg.x0));
      const iy = Math.max(0, Math.min(existing.y1, reg.y1) - Math.max(existing.y0, reg.y0));
      const inter = ix * iy;
      const exArea = Math.max(1, (existing.x1 - existing.x0) * (existing.y1 - existing.y0));
      return inter / Math.min(regArea, exArea) > 0.45;
    });
    if (dupIdx >= 0) {
      if (reg.text.length > deduped[dupIdx].text.length) {
        deduped[dupIdx] = reg;
      }
    } else {
      deduped.push(reg);
    }
  }
  return deduped;
}

export function analyzeCenteredLayoutAndFormat(
  blocks: Block[] | null | undefined,
  fallbackText: string,
  imageWidth: number,
  language: string,
  settings: OcrSettings,
  forceSingleBubble = false,
  offsetY = 0,
): {text: string; alignment: DetectedTextAlignment; regions: OcrBubbleRegion[]} {
  const isVertical = language.includes('jpn_vert') || settings.psm === '5';
  const singleLinePerBubble = settings.singleLinePerBubble;
  const isJapanese = /(jpn)/i.test(language);

  const extractBoxes = (): ExtractedLineBox[] => {
    const collected: ExtractedLineBox[] = [];
    let paraCounter = 0;
    for (const block of blocks || []) {
      for (const para of block.paragraphs || []) {
        const paraId = paraCounter++;
        for (const line of para.lines || []) {
          const raw = (line.text || '').replace(/\r?\n/g, ' ').trim();
          if (!raw || !line.bbox) continue;
          const {x0, y0, x1, y1} = line.bbox;
          if (
            !Number.isFinite(x0) ||
            !Number.isFinite(y0) ||
            !Number.isFinite(x1) ||
            !Number.isFinite(y1)
          ) {
            continue;
          }
          const width = Math.max(1, x1 - x0);
          const height = Math.max(1, y1 - y0);
          collected.push({
            text:
              settings.centeredTextOptimization || singleLinePerBubble
                ? raw.replace(/^\s+|\s+$/g, '')
                : raw,
            x0,
            y0,
            x1,
            y1,
            midX: (x0 + x1) / 2,
            width,
            height,
            paraId,
          });
        }
      }
    }
    return collected;
  };

  if (isVertical) {
    if (singleLinePerBubble) {
      if (blocks && blocks.length > 0) {
        const colBoxes = extractBoxes();
        if (colBoxes.length > 0) {
          if (forceSingleBubble) {
            const orderedCols = [...colBoxes].sort((a, b) => b.x1 - a.x1);
            const joined = cleanComicOcrText(
              joinLinesAsSentence(
                orderedCols.map((c) => c.text),
                language,
              ),
              language,
              settings.comicCleanup,
            );
            return {
              text: joined,
              alignment: 'center',
              regions: buildRegionsFromGroups([orderedCols], [joined], offsetY),
            };
          }

          const sortedWidths = [...colBoxes]
            .map((c) => c.width)
            .sort((a, b) => a - b);
          const medianW =
            sortedWidths[Math.floor(sortedWidths.length / 2)] || 20;

          // Group vertical columns inside the same bubble (right-to-left & vertically overlapping)
          const sortedCols = [...colBoxes].sort(
            (a, b) => b.x1 - a.x1 || a.y0 - b.y0,
          );
          const vertGroups: ExtractedLineBox[][] = [];

          for (const col of sortedCols) {
            let placed = false;
            for (let i = vertGroups.length - 1; i >= 0; i--) {
              const grp = vertGroups[i];
              const last = grp[grp.length - 1];
              const hGap = last.x0 - col.x1;
              const vOverlap =
                Math.min(col.y1, last.y1) - Math.max(col.y0, last.y0);
              const minColH = Math.min(col.height, last.height);
              if (
                hGap <= medianW * 1.95 &&
                hGap >= -medianW * 0.65 &&
                vOverlap >= -minColH * 0.3
              ) {
                grp.push(col);
                placed = true;
                break;
              }
            }
            if (!placed) {
              vertGroups.push([col]);
            }
          }

          const orderedGroups = mergeContinuationBubbleGroups(
            sortBubbleGroupsInReadingOrder(vertGroups, true),
            language,
            medianW,
            true,
          );
          const groupTexts = orderedGroups.map((grp) => {
            const rtlCols = [...grp].sort((a, b) => b.x1 - a.x1);
            return cleanComicOcrText(
              joinLinesAsSentence(
                rtlCols.map((c) => c.text),
                language,
              ),
              language,
              settings.comicCleanup,
            );
          });
          const formatted = groupTexts.filter(Boolean).join('\n');

          return {
            text: cleanComicOcrText(formatted, language, settings.comicCleanup),
            alignment: 'left',
            regions: buildRegionsFromGroups(orderedGroups, groupTexts, offsetY),
          };
        }
      }

      const cleanedFallback = cleanComicOcrText(
        fallbackText,
        language,
        settings.comicCleanup,
      );
      return {
        text: forceSingleBubble
          ? joinLinesAsSentence(
              cleanedFallback.split('\n').filter(Boolean),
              language,
            )
          : mergeTextBlocksToSingleLinePerBubble(cleanedFallback, language),
        alignment: 'left',
        regions: [],
      };
    }

    return {
      text: cleanComicOcrText(fallbackText, language, settings.comicCleanup),
      alignment: 'left',
      regions: [],
    };
  }

  if (!blocks || blocks.length === 0) {
    const cleanedFallback = cleanComicOcrText(
      fallbackText,
      language,
      settings.comicCleanup,
    );
    if (singleLinePerBubble) {
      return {
        text: forceSingleBubble
          ? joinLinesAsSentence(
              cleanedFallback.split('\n').filter(Boolean),
              language,
            )
          : mergeTextBlocksToSingleLinePerBubble(cleanedFallback, language),
        alignment: 'left',
        regions: [],
      };
    }
    return {
      text: cleanedFallback,
      alignment: 'left',
      regions: [],
    };
  }

  const allLines = extractBoxes();

  if (allLines.length === 0) {
    const cleanedFallback = cleanComicOcrText(
      fallbackText,
      language,
      settings.comicCleanup,
    );
    return {
      text: singleLinePerBubble
        ? forceSingleBubble
          ? joinLinesAsSentence(
              cleanedFallback.split('\n').filter(Boolean),
              language,
            )
          : mergeTextBlocksToSingleLinePerBubble(cleanedFallback, language)
        : cleanedFallback,
      alignment: 'left',
      regions: [],
    };
  }

  // Median line height helps detect paragraph gaps vs wrapped lines inside a speech bubble
  const sortedHeights = [...allLines]
    .map((l) => l.height)
    .sort((a, b) => a - b);
  const medianH = sortedHeights[Math.floor(sortedHeights.length / 2)] || 18;

  // Group vertically contiguous lines that belong to the same speech bubble or text block
  const sortedByY = [...allLines].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

  if (forceSingleBubble && singleLinePerBubble) {
    const singleSentence = cleanComicOcrText(
      joinLinesAsSentence(
        sortedByY.map((l) => l.text),
        language,
      ),
      language,
      settings.comicCleanup,
    );
    return {
      text: singleSentence,
      alignment: 'center',
      regions: buildRegionsFromGroups([sortedByY], [singleSentence], offsetY),
    };
  }

  const groups: ExtractedLineBox[][] = [];

  for (const line of sortedByY) {
    let placed = false;
    for (let i = groups.length - 1; i >= 0; i--) {
      const grp = groups[i];
      const last = grp[grp.length - 1];
      // Batas paragraf Tesseract adalah batas gelembung yang nyata: jangan
      // gabungkan baris dari paragraf berbeda ke satu kelompok, walau jarak
      // vertikalnya kecil. Tanpa ini dua gelembung berdekatan menyatu
      // menjadi satu baris panjang (prefix "-:" hanya muncul sekali).
      if (
        line.paraId != null &&
        last.paraId != null &&
        line.paraId !== last.paraId
      ) {
        continue;
      }
      const grpBox = getGroupBounds(grp);
      const localH = Math.max(medianH, line.height, last.height);
      const vGap = line.y0 - last.y1;
      const centerYDist =
        (line.y0 + line.y1) / 2 - (last.y0 + last.y1) / 2;
      const maxVerticalGap = singleLinePerBubble ? localH * 1.65 : localH * 1.9;
      const verticalClose =
        vGap >= -localH * 0.65 &&
        (vGap <= maxVerticalGap ||
          (singleLinePerBubble && centerYDist <= localH * 2.25));

      const midDiff = Math.abs(line.midX - grpBox.midX);
      const horizOverlapPx =
        Math.min(line.x1, grpBox.x1) - Math.max(line.x0, grpBox.x0);
      const horizOverlap = singleLinePerBubble
        ? horizOverlapPx > -localH * 0.55
        : horizOverlapPx > -localH * 1.5;
      const alignedHorizontally = singleLinePerBubble
        ? horizOverlap &&
          (midDiff <= Math.max(line.width, grpBox.width) * 0.72 ||
            Math.abs(line.x0 - grpBox.x0) <= localH * 2.2 ||
            Math.abs(line.x1 - grpBox.x1) <= localH * 2.2)
        : horizOverlap || midDiff <= Math.max(line.width, grpBox.width) * 0.6;

      if (verticalClose && alignedHorizontally) {
        grp.push(line);
        placed = true;
        break;
      }
    }
    if (!placed) {
      groups.push([line]);
    }
  }

  const orderedGroups = singleLinePerBubble
    ? mergeContinuationBubbleGroups(
        sortBubbleGroupsInReadingOrder(groups, isJapanese),
        language,
        medianH,
        false,
      )
    : groups;

  // Measure geometric alignment across groups
  let centerVotes = 0;
  let rightVotes = 0;
  let leftVotes = 0;

  for (const grp of orderedGroups) {
    if (grp.length >= 2) {
      const x0s = grp.map((l) => l.x0);
      const x1s = grp.map((l) => l.x1);
      const mids = grp.map((l) => l.midX);
      const widths = grp.map((l) => l.width);

      const leftSpread = Math.max(...x0s) - Math.min(...x0s);
      const rightSpread = Math.max(...x1s) - Math.min(...x1s);
      const midSpread = Math.max(...mids) - Math.min(...mids);
      const widthSpread = Math.max(...widths) - Math.min(...widths);

      if (widthSpread > medianH * 0.8) {
        if (
          midSpread <= Math.max(12, Math.min(leftSpread, rightSpread) * 0.68)
        ) {
          centerVotes += grp.length;
        } else if (rightSpread <= Math.max(12, leftSpread * 0.55)) {
          rightVotes += grp.length;
        } else {
          leftVotes += grp.length;
        }
      }
    }
  }

  // Also check page-wide centering if individual single-line blocks are stacked near page center
  if (centerVotes === 0 && imageWidth > 0 && allLines.length >= 2) {
    const pageMid = imageWidth / 2;
    const centeredOnPage = allLines.filter(
      (l) =>
        Math.abs(l.midX - pageMid) <= imageWidth * 0.1 &&
        l.x0 >= imageWidth * 0.08 &&
        imageWidth - l.x1 >= imageWidth * 0.08,
    );
    if (centeredOnPage.length >= Math.ceil(allLines.length * 0.6)) {
      centerVotes += centeredOnPage.length;
    }
  }

  const detectedAlignment: DetectedTextAlignment =
    centerVotes > leftVotes && centerVotes >= rightVotes
      ? 'center'
      : rightVotes > leftVotes && rightVotes > centerVotes
        ? 'right'
        : 'left';

  if (singleLinePerBubble) {
    const groupTexts = orderedGroups.map((grp) =>
      cleanComicOcrText(
        joinLinesAsSentence(
          grp.map((l) => l.text),
          language,
        ),
        language,
        settings.comicCleanup,
      ),
    );
    const formatted = groupTexts.filter(Boolean).join('\n');
    return {
      text: cleanComicOcrText(formatted, language, settings.comicCleanup),
      alignment: detectedAlignment,
      regions: buildRegionsFromGroups(orderedGroups, groupTexts, offsetY),
    };
  }

  // If centered optimization is active (or centered detected), rebuild text from cleanly sorted groups
  // so Tesseract does not split centered lines out of order or inject leading ragged spaces.
  if (settings.centeredTextOptimization || detectedAlignment === 'center') {
    const groupTexts = orderedGroups.map((grp) =>
      cleanComicOcrText(
        grp.map((l) => l.text).join('\n'),
        language,
        settings.comicCleanup,
      ),
    );
    const formatted = groupTexts.filter(Boolean).join('\n\n');
    return {
      text: cleanComicOcrText(formatted, language, settings.comicCleanup),
      alignment: detectedAlignment,
      regions: buildRegionsFromGroups(orderedGroups, groupTexts, offsetY),
    };
  }

  const fallbackGroupTexts = orderedGroups.map((grp) =>
    cleanComicOcrText(
      grp.map((l) => l.text).join('\n'),
      language,
      settings.comicCleanup,
    ),
  );
  return {
    text: cleanComicOcrText(fallbackText, language, settings.comicCleanup),
    alignment: detectedAlignment,
    regions: buildRegionsFromGroups(orderedGroups, fallbackGroupTexts, offsetY),
  };
}

function findSuffixPrefixOverlap(a: string, b: string): number {
  const maxLen = Math.min(a.length, b.length);
  for (let len = maxLen; len >= 6; len--) {
    const suffix = a.slice(a.length - len);
    if (b.startsWith(suffix)) {
      return len;
    }
  }
  return 0;
}

function mergeSliceTexts(
  sliceTexts: string[],
  language: string,
  singleLinePerBubble: boolean,
): string {
  if (sliceTexts.length === 0) return '';
  if (sliceTexts.length === 1) return sliceTexts[0];

  const mergedLines: string[] = [];
  for (let sIdx = 0; sIdx < sliceTexts.length; sIdx++) {
    const part = sliceTexts[sIdx];
    const lines = part
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    for (let lIdx = 0; lIdx < lines.length; lIdx++) {
      const line = lines[lIdx];
      // Deduplicate boundary overlap or partial seam fragments from adjacent webtoon slices
      const recent = mergedLines.slice(-4);
      if (
        recent.some(
          (r) => r === line || (r.length > line.length + 3 && r.includes(line)),
        )
      ) {
        continue;
      }

      const lastIdx = mergedLines.length - 1;
      if (lastIdx >= 0) {
        const last = mergedLines[lastIdx];
        if (line.length > last.length + 3 && line.includes(last)) {
          mergedLines[lastIdx] = line;
          continue;
        }
        // Check suffix-prefix overlap across slice boundary (bubble straddling seam)
        if (lIdx === 0) {
          const overlapLen = findSuffixPrefixOverlap(last, line);
          if (overlapLen >= 6) {
            mergedLines[lastIdx] = `${last}${line.slice(overlapLen)}`.trim();
            continue;
          }
          // If the very first line of the next slice clearly continues an unfinished sentence
          if (
            singleLinePerBubble &&
            !hasTerminalSentenceStop(last) &&
            startsLikeContinuation(line)
          ) {
            mergedLines[lastIdx] = joinLinesAsSentence([last, line], language);
            continue;
          }
        }
      }
      mergedLines.push(line);
    }
  }
  return mergedLines.join('\n');
}

export function computeTextMetrics(text: string): {
  charCount: number;
  wordCount: number;
  lineCount: number;
} {
  const normalized = text.replace(/\r\n/g, '\n');
  const charCount = normalized.length;
  const trimmed = normalized.trim();
  const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
  const lineCount = trimmed ? normalized.split('\n').length : 0;
  return {charCount, wordCount, lineCount};
}

/* ------------------------------------------------------------------ */
/* Mesin OCR serverless (SmartStitch): presign R2 → /api/ocr-process,  */
/* dengan fallback multipart langsung. Kegagalan "tidak terjangkau"   */
/* ditandai ServerUnreachableError agar pemanggil bisa jatuh ke lokal */
/* ------------------------------------------------------------------ */

class ServerUnreachableError extends Error {
  fallbackToLocal = true;
  constructor(message: string) {
    super(message);
    this.name = 'ServerUnreachableError';
  }
}

interface ServerOcrLine {
  text: string;
  confidence: number;
  bbox: OcrBubbleLineBox;
}

interface ServerOcrResultItem {
  name?: string;
  status?: string;
  error?: string;
  text?: string;
  confidence?: number;
  durationMs?: number;
  charCount?: number;
  wordCount?: number;
  lineCount?: number;
  language?: string;
  width?: number;
  height?: number;
  lines?: ServerOcrLine[];
  blocks?: Block[];
}

interface ServerOcrResponse {
  language?: string;
  results?: ServerOcrResultItem[];
}

function serverApiUrl(pathname: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}${pathname}`;
}

async function fetchServerJson(url: string, init?: RequestInit): Promise<ServerOcrResponse & Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new ServerUnreachableError('Server OCR tidak terjangkau.');
  }
  const text = await res.text();
  let data: Record<string, unknown> | null = null;
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message = typeof data?.error === 'string' ? data.error : `Permintaan OCR gagal (${res.status}).`;
    if (res.status === 404 || res.status === 503) {
      throw new ServerUnreachableError(message);
    }
    throw new Error(message);
  }
  return (data || {}) as ServerOcrResponse & Record<string, unknown>;
}

async function imageSourceToBlob(
  source: HTMLCanvasElement | string | Blob,
): Promise<{blob: Blob; name: string}> {
  if (source instanceof Blob) {
    return {blob: source, name: (source as File).name || 'image.png'};
  }
  if (source instanceof HTMLCanvasElement) {
    const blob = await new Promise<Blob | null>((resolve) => {
      source.toBlob(resolve, 'image/png');
    });
    if (!blob) throw new Error('Gagal menyiapkan gambar untuk server OCR.');
    return {blob, name: 'image.png'};
  }
  const res = await fetch(source);
  const blob = await res.blob();
  return {blob, name: 'image.png'};
}

function mapServerOcrResult(
  data: ServerOcrResponse,
  settings: OcrSettings,
  startTime: number,
  forceSingleBubble = false,
  offsetY = 0,
): OcrResult {
  const item = Array.isArray(data?.results) ? data.results[0] : undefined;
  if (!item) {
    throw new ServerUnreachableError('Respons server OCR kosong.');
  }
  if (item.status === 'error' || item.error) {
    throw new Error(item.error || 'Server OCR gagal memproses gambar.');
  }

  const language = item.language || data.language || settings.language;
  const confidence = Math.round(Number(item.confidence) || 0);
  const durationMs = Math.round(Number(item.durationMs) || performance.now() - startTime);

  // Jalur utama manga/manhwa: pakai ulang analisis layout lokal yang sama
  // seperti mesin browser — pengelompokan gelembung, urutan baca (termasuk
  // kolom vertikal/kanan-ke-kiri Jepang), perataan, dan format per-bubble.
  // Sebelumnya jalur serverless hanya menggabung baris polos sehingga hasil
  // komik menjadi kacau (urutan loncat, bubble terpisah-pisah).
  if (Array.isArray(item.blocks) && item.blocks.length > 0) {
    const analyzed = analyzeCenteredLayoutAndFormat(
      item.blocks,
      item.text || '',
      item.width || 0,
      language,
      settings,
      forceSingleBubble,
      offsetY,
    );
    if (analyzed.text || analyzed.regions.length > 0) {
      const finalText = settings.prefixNewlinesWithDashColon
        ? formatLineStartPrefix(analyzed.text)
        : analyzed.text;
      return {
        text: finalText,
        confidence,
        durationMs,
        ...computeTextMetrics(finalText),
        language,
        detectedAlignment: analyzed.alignment,
        regions: analyzed.regions,
      };
    }
  }
  const lines = Array.isArray(item.lines) ? item.lines : [];
  const rawText = lines.length
    ? lines.map((line) => line.text).join('\n')
    : item.text || '';
  const cleanedText = cleanComicOcrText(rawText, language, settings.comicCleanup);
  const text = settings.prefixNewlinesWithDashColon
    ? formatLineStartPrefix(cleanedText)
    : cleanedText;

  const regions: OcrBubbleRegion[] = lines.map((line, index) => ({
    id: `server-line-${index}`,
    x0: line.bbox.x0,
    y0: line.bbox.y0 + offsetY,
    x1: line.bbox.x1,
    y1: line.bbox.y1 + offsetY,
    lineBoxes: [{...line.bbox, y0: line.bbox.y0 + offsetY, y1: line.bbox.y1 + offsetY}],
    text: cleanComicOcrText(line.text, language, settings.comicCleanup),
  }));

  let detectedAlignment: DetectedTextAlignment = 'left';
  const imageWidth = item.width || 0;
  if (imageWidth > 0 && lines.length >= 2) {
    const centered = lines.filter((line) => {
      const midX = (line.bbox.x0 + line.bbox.x1) / 2;
      return (
        Math.abs(midX - imageWidth / 2) <= imageWidth * 0.1 &&
        line.bbox.x0 >= imageWidth * 0.08 &&
        imageWidth - line.bbox.x1 >= imageWidth * 0.08
      );
    });
    if (centered.length >= Math.ceil(lines.length * 0.6)) {
      detectedAlignment = 'center';
    }
  }

  const trimmed = text.trim();
  return {
    text,
    confidence: Math.round(Number(item.confidence) || 0),
    durationMs: Math.round(Number(item.durationMs) || performance.now() - startTime),
    charCount: typeof item.charCount === 'number' ? item.charCount : text.length,
    wordCount: typeof item.wordCount === 'number' ? item.wordCount : (trimmed ? trimmed.split(/\s+/).length : 0),
    lineCount: typeof item.lineCount === 'number' ? item.lineCount : (trimmed ? text.split('\n').length : 0),
    language,
    detectedAlignment,
    regions,
  };
}

async function runServerOcrMain(
  imageSource: HTMLCanvasElement | string | Blob,
  settings: OcrSettings,
  onProgress: ((update: OcrProgressUpdate) => void) | undefined,
  signal: AbortSignal,
  options?: {forceSingleBubble?: boolean; offsetY?: number},
): Promise<OcrResult> {
  const startTime = performance.now();
  const {blob, name} = await imageSourceToBlob(imageSource);
  const payloadSettings = {
    language: settings.language,
    psm: settings.psm,
    accuracy: settings.accuracy,
    whitelist: settings.whitelist,
    blacklist: settings.blacklist,
    autoTileTallStrips: settings.autoTileTallStrips,
    // Sama persis dengan yang dibaca runOcrLocal untuk preserve_interword_spaces.
    preserveInterwordSpaces: settings.preserveInterwordSpaces,
    centeredTextOptimization: settings.centeredTextOptimization,
    textAlignment: settings.textAlignment,
  };

  let jobId: string | null = null;
  try {
    // Jalur utama: presign R2 persis SmartStitch (upload langsung browser→R2).
    let presignData: Record<string, unknown> | null = null;
    try {
      onProgress?.({status: 'Meminta izin unggah ke server OCR…', progress: 8});
      presignData = await fetchServerJson(serverApiUrl('/api/ocr-presign'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({files: [{name, size: blob.size, relativePath: name}]}),
        signal,
      });
    } catch (err) {
      if (err instanceof ServerUnreachableError) {
        presignData = null; // lanjut ke multipart langsung di bawah
      } else {
        throw err;
      }
    }

    if (presignData) {
      const uploads = Array.isArray(presignData.uploads) ? presignData.uploads : [];
      const upload = uploads[0] as {url?: string; method?: string; key?: string; name?: string; relativePath?: string; size?: number} | undefined;
      if (typeof presignData.jobId !== 'string' || !upload?.url || !upload?.key) {
        throw new ServerUnreachableError('Respons presign OCR tidak valid.');
      }
      jobId = presignData.jobId;

      onProgress?.({status: 'Mengunggah gambar ke penyimpanan serverless…', progress: 22});
      let putRes: Response;
      try {
        putRes = await fetch(upload.url, {method: upload.method || 'PUT', body: blob, signal});
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        throw new ServerUnreachableError('Unggah gambar OCR gagal.');
      }
      if (!putRes.ok) {
        throw new ServerUnreachableError(`Unggah gambar OCR gagal (${putRes.status}).`);
      }

      onProgress?.({status: 'Server OCR memproses gambar…', progress: 45});
      const data = await fetchServerJson(serverApiUrl('/api/ocr-process'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          jobId,
          inputs: [{key: upload.key, name: upload.name || name, relativePath: upload.relativePath || name, size: upload.size ?? blob.size}],
          settings: payloadSettings,
        }),
        signal,
      });
      onProgress?.({status: 'Menerima hasil OCR…', progress: 90});
      return mapServerOcrResult(data as ServerOcrResponse, settings, startTime, options?.forceSingleBubble, options?.offsetY);
    }

    // Fallback jalur langsung: multipart ke /api/ocr-process (tanpa R2).
    onProgress?.({status: 'Mengirim gambar ke server OCR…', progress: 20});
    const form = new FormData();
    form.append('files', blob, name);
    form.append('language', payloadSettings.language);
    form.append('psm', payloadSettings.psm);
    form.append('accuracy', payloadSettings.accuracy);
    form.append('whitelist', payloadSettings.whitelist);
    form.append('blacklist', payloadSettings.blacklist);
    form.append('autoTileTallStrips', String(payloadSettings.autoTileTallStrips));
    form.append('preserveInterwordSpaces', String(payloadSettings.preserveInterwordSpaces));
    form.append('centeredTextOptimization', String(payloadSettings.centeredTextOptimization));
    form.append('textAlignment', payloadSettings.textAlignment);
    const data = await fetchServerJson(serverApiUrl('/api/ocr-process'), {
      method: 'POST',
      body: form,
      signal,
    });
    onProgress?.({status: 'Menerima hasil OCR…', progress: 90});
    return mapServerOcrResult(data as ServerOcrResponse, settings, startTime, options?.forceSingleBubble, options?.offsetY);
  } finally {
    if (jobId) {
      // Server sudah membersihkan sesi R2-nya; panggilan ini pembersih cadangan.
      void fetch(serverApiUrl('/api/upload-cleanup'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({jobId}),
      }).catch(() => {});
    }
  }
}

class LocalOcrEngine {
  private activeWorker: Worker | null = null;
  private isCancelled = false;
  private serverAbortController: AbortController | null = null;

  async runOcr(
    imageSource: HTMLCanvasElement | string | Blob,
    settings: OcrSettings,
    onProgress?: (update: OcrProgressUpdate) => void,
    options?: {forceSingleBubble?: boolean},
  ): Promise<OcrResult> {
    this.isCancelled = false;

    if (settings.engine === 'server' && typeof window !== 'undefined') {
      const controller = new AbortController();
      this.serverAbortController = controller;
      try {
        onProgress?.({status: 'Memakai server OCR (serverless)…', progress: 5});

        // Strip manhwa/webtoon tinggi: potong di klien pada gutter (sama seperti
        // mesin lokal) lalu OCR per tile di server — gambar raksasa tidak pernah
        // dikirim utuh ke server, dan hasil tile digabung di sini.
        const isTallStripCanvas =
          imageSource instanceof HTMLCanvasElement &&
          settings.autoTileTallStrips &&
          imageSource.height > 2200 &&
          imageSource.height / Math.max(1, imageSource.width) > 2.2;

        let result: OcrResult;
        if (isTallStripCanvas) {
          const slices = sliceTallCanvasWithOffsets(imageSource, 1600, 320);
          if (slices.length > 1) {
            const startTime = performance.now();
            const sliceTexts: string[] = [];
            const collectedRegions: OcrBubbleRegion[] = [];
            let confidenceSum = 0;
            let confidenceCount = 0;
            const alignmentCounts: Record<DetectedTextAlignment, number> = {
              left: 0,
              center: 0,
              right: 0,
            };

            for (let i = 0; i < slices.length; i++) {
              if (this.isCancelled) {
                throw new DOMException('OCR processing cancelled by user.', 'AbortError');
              }
              const tileResult = await runServerOcrMain(
                slices[i].canvas,
                settings,
                (prog) => {
                  onProgress?.({
                    status: prog.status,
                    progress: Math.round(((i + prog.progress / 100) / slices.length) * 100),
                  });
                },
                controller.signal,
                {forceSingleBubble: options?.forceSingleBubble, offsetY: slices[i].offsetY},
              );
              if (tileResult.text) {
                sliceTexts.push(tileResult.text);
                collectedRegions.push(...tileResult.regions);
                confidenceSum += tileResult.confidence || 0;
                confidenceCount++;
                alignmentCounts[tileResult.detectedAlignment]++;
              }
            }

            if (this.isCancelled) {
              throw new DOMException('OCR processing cancelled by user.', 'AbortError');
            }

            const combinedRaw = mergeSliceTexts(
              sliceTexts,
              settings.language,
              settings.singleLinePerBubble,
            );
            const cleanText = cleanComicOcrText(
              combinedRaw,
              settings.language,
              settings.comicCleanup,
            );
            const finalText = settings.prefixNewlinesWithDashColon
              ? formatLineStartPrefix(cleanText)
              : cleanText;
            const detectedAlignment: DetectedTextAlignment =
              alignmentCounts.center > 0 && alignmentCounts.center >= alignmentCounts.left
                ? 'center'
                : alignmentCounts.right > alignmentCounts.left
                  ? 'right'
                  : 'left';

            result = {
              text: finalText,
              confidence: confidenceCount > 0 ? Math.round(confidenceSum / confidenceCount) : 0,
              durationMs: Math.round(performance.now() - startTime),
              ...computeTextMetrics(finalText),
              language: settings.language,
              detectedAlignment,
              regions: mergeSliceRegions(collectedRegions),
            };
          } else {
            result = await runServerOcrMain(imageSource, settings, onProgress, controller.signal, {
              forceSingleBubble: options?.forceSingleBubble,
            });
          }
        } else {
          result = await runServerOcrMain(imageSource, settings, onProgress, controller.signal, {
            forceSingleBubble: options?.forceSingleBubble,
          });
        }

        if (this.isCancelled) {
          throw new DOMException('OCR processing cancelled by user.', 'AbortError');
        }
        return result;
      } catch (err) {
        if (this.isCancelled || (err as Error)?.name === 'AbortError') {
          throw new DOMException('OCR processing cancelled by user.', 'AbortError');
        }
        if (err instanceof ServerUnreachableError) {
          onProgress?.({status: 'Server OCR tidak terjangkau, memakai mesin lokal…', progress: 5});
          // Jatuh ke mesin lokal di bawah.
        } else {
          throw err instanceof Error ? err : new Error(String(err));
        }
      } finally {
        if (this.serverAbortController === controller) {
          this.serverAbortController = null;
        }
      }
    }

    return this.runOcrLocal(imageSource, settings, onProgress, options);
  }

  private async runOcrLocal(
    imageSource: HTMLCanvasElement | string | Blob,
    settings: OcrSettings,
    onProgress?: (update: OcrProgressUpdate) => void,
    options?: {forceSingleBubble?: boolean},
  ): Promise<OcrResult> {
    this.isCancelled = false;
    const startTime = performance.now();

    const langBaseUrl = resolveLangBaseUrl(settings.language);

    const imageWidth =
      imageSource instanceof HTMLCanvasElement ? imageSource.width : 0;

    const isTallStrip =
      imageSource instanceof HTMLCanvasElement &&
      settings.autoTileTallStrips &&
      imageSource.height > 2200 &&
      imageSource.height / Math.max(1, imageSource.width) > 2.2;

    const slices: Array<{canvas: HTMLCanvasElement | string | Blob; offsetY: number}> =
      isTallStrip
        ? sliceTallCanvasWithOffsets(imageSource, 1600, 320)
        : [{canvas: imageSource, offsetY: 0}];

    let activeSliceIndex = 0;

    const createSafeWorker = async (
      cacheMethod: 'write' | 'none',
    ): Promise<Worker> => {
      let rejectInit: ((reason?: unknown) => void) | null = null;
      const initErrorPromise = new Promise<never>((_, reject) => {
        rejectInit = reject;
      });

      const workerPromise = createWorker(settings.language, OEM.LSTM_ONLY, {
        workerPath: appUrl('vendor/tesseract/worker.min.js'),
        corePath: appUrl('vendor/tesseract'),
        ...(langBaseUrl ? {langPath: langBaseUrl} : {}),
        workerBlobURL: false,
        gzip: true,
        cacheMethod,
        errorHandler: (err) => {
          rejectInit?.(normalizeOcrError(err, settings.language));
        },
        logger: (msg) => {
          if (this.isCancelled) return;
          const sliceRaw = Math.max(0, Math.min(1, msg.progress || 0));
          const pct =
            slices.length > 1 && msg.status === 'recognizing text'
              ? Math.round(
                  ((activeSliceIndex + sliceRaw) / slices.length) * 100,
                )
              : Math.round(sliceRaw * 100);
          const label =
            slices.length > 1 && msg.status === 'recognizing text'
              ? `Scanning strip section ${activeSliceIndex + 1} of ${slices.length}`
              : formatStatusLabel(msg.status || 'Processing');
          onProgress?.({
            status: label,
            progress: Math.max(0, Math.min(100, pct)),
          });
        },
      });

      try {
        return await Promise.race([workerPromise, initErrorPromise]);
      } catch (err) {
        workerPromise.then((w) => this.safeTerminate(w)).catch(() => {});
        throw err;
      }
    };

    let worker: Worker;
    try {
      worker = await createSafeWorker('write');
    } catch (firstErr) {
      if (this.isCancelled) {
        throw new DOMException('OCR processing cancelled by user.', 'AbortError');
      }
      // Retry once without IndexedDB cache write in case browser storage/cache blocked init
      try {
        worker = await createSafeWorker('none');
      } catch {
        throw normalizeOcrError(firstErr, settings.language);
      }
    }

    this.activeWorker = worker;

    if (this.isCancelled) {
      await this.safeTerminate(worker);
      throw new DOMException('OCR processing cancelled by user.', 'AbortError');
    }

    try {
      const dpi =
        settings.accuracy === 'high'
          ? '300'
          : settings.accuracy === 'balanced'
            ? '220'
            : '150';

      const keepSpaces =
        settings.centeredTextOptimization || settings.textAlignment === 'center'
          ? '0'
          : settings.preserveInterwordSpaces
            ? '1'
            : '0';

      const validPsm = /^(?:[1-9]|1[0-3])$/.test(settings.psm)
        ? settings.psm
        : '3';

      await worker.setParameters({
        tessedit_pageseg_mode: validPsm as PSM,
        tessedit_char_whitelist: settings.whitelist || '',
        tessedit_char_blacklist: settings.blacklist || '',
        preserve_interword_spaces: keepSpaces,
        user_defined_dpi: dpi,
      });

      const sliceTexts: string[] = [];
      const collectedRegions: OcrBubbleRegion[] = [];
      let confidenceSum = 0;
      let confidenceCount = 0;
      const alignmentCounts: Record<DetectedTextAlignment, number> = {
        left: 0,
        center: 0,
        right: 0,
      };

      for (let i = 0; i < slices.length; i++) {
        activeSliceIndex = i;
        if (this.isCancelled) {
          throw new DOMException(
            'OCR processing cancelled by user.',
            'AbortError',
          );
        }

        const sliceInput = await toSafeRecognitionInput(slices[i].canvas);

        let result;
        try {
          result = await worker.recognize(
            sliceInput,
            {},
            {text: true, blocks: true},
          );
        } catch (blocksErr) {
          if (this.isCancelled) {
            throw blocksErr;
          }
          // Fallback: Tesseract.js GetJSONText() can throw SyntaxError on certain scripts/symbols
          result = await worker.recognize(
            sliceInput,
            {},
            {text: true, blocks: false},
          );
        }

        const analyzed = analyzeCenteredLayoutAndFormat(
          result.data.blocks,
          result.data.text || '',
          imageWidth,
          settings.language,
          settings,
          Boolean(options?.forceSingleBubble),
          slices[i].offsetY,
        );

        if (analyzed.text) {
          sliceTexts.push(analyzed.text);
          if (analyzed.regions.length > 0) {
            collectedRegions.push(...analyzed.regions);
          }
          confidenceSum += result.data.confidence || 0;
          confidenceCount++;
          alignmentCounts[analyzed.alignment]++;
        }
      }

      if (this.isCancelled) {
        throw new DOMException('OCR processing cancelled by user.', 'AbortError');
      }

      const combinedRaw = mergeSliceTexts(
        sliceTexts,
        settings.language,
        settings.singleLinePerBubble,
      );
      const cleanText = cleanComicOcrText(
        combinedRaw,
        settings.language,
        settings.comicCleanup,
      );
      const finalText = settings.prefixNewlinesWithDashColon
        ? formatLineStartPrefix(cleanText)
        : cleanText;
      const durationMs = Math.round(performance.now() - startTime);
      const metrics = computeTextMetrics(finalText);
      const avgConfidence =
        confidenceCount > 0 ? Math.round(confidenceSum / confidenceCount) : 0;

      const detectedAlignment: DetectedTextAlignment =
        alignmentCounts.center > 0 &&
        alignmentCounts.center >= alignmentCounts.left
          ? 'center'
          : alignmentCounts.right > alignmentCounts.left
            ? 'right'
            : 'left';

      onProgress?.({status: 'Completed', progress: 100});

      return {
        text: finalText,
        confidence: avgConfidence,
        durationMs,
        ...metrics,
        language: settings.language,
        detectedAlignment,
        regions: mergeSliceRegions(collectedRegions),
      };
    } finally {
      await this.safeTerminate(worker);
      if (this.activeWorker === worker) {
        this.activeWorker = null;
      }
    }
  }

  async cancel(): Promise<void> {
    this.isCancelled = true;
    if (this.serverAbortController) {
      try {
        this.serverAbortController.abort();
      } catch {
        // Abaikan kegagalan abort
      }
      this.serverAbortController = null;
    }
    if (this.activeWorker) {
      const workerToStop = this.activeWorker;
      this.activeWorker = null;
      await this.safeTerminate(workerToStop);
    }
  }

  private async safeTerminate(worker: Worker): Promise<void> {
    try {
      await worker.terminate();
    } catch {
      // Worker may already be terminated
    }
  }
}

export const ocrEngine = new LocalOcrEngine();

export async function prefetchLanguagePack(langCode: string): Promise<void> {
  if (BUNDLED_LANGS.has(langCode)) {
    const res = await fetch(appUrl(`vendor/tesseract/lang-data/${langCode}.traineddata.gz`));
    if (!res.ok) throw new Error(`Failed to verify local language pack: ${langCode}`);
    return;
  }
  const url = `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${langCode}/4.0.0_best_int/${langCode}.traineddata.gz`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Could not download language pack (${langCode}). Check internet connection.`);
  }
  const buffer = await res.arrayBuffer();
  if ('caches' in window) {
    const cache = await caches.open('van-ocr-lang-cache');
    await cache.put(
      url,
      new Response(buffer, {
        status: 200,
        headers: {'Content-Type': 'application/gzip'},
      }),
    );
  }
}

export async function getCachedLanguageCodes(): Promise<Set<string>> {
  const cached = new Set<string>(BUNDLED_LANGS);
  if (typeof window === 'undefined' || !('caches' in window)) {
    return cached;
  }
  try {
    const cache = await caches.open('van-ocr-lang-cache');
    const keys = await cache.keys();
    for (const req of keys) {
      const match = req.url.match(/\/([a-z_]+)\.traineddata\.gz/i);
      if (match && match[1]) {
        cached.add(match[1]);
      }
    }
  } catch {
    // Ignore cache inspection error
  }
  return cached;
}

export async function removeCachedLanguagePack(langCode: string): Promise<void> {
  if (BUNDLED_LANGS.has(langCode) || !('caches' in window)) return;
  const cache = await caches.open('van-ocr-lang-cache');
  const url = `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${langCode}/4.0.0_best_int/${langCode}.traineddata.gz`;
  await cache.delete(url);
}

export {getLangPath};
