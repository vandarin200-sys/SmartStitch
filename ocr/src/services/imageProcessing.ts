import type {PreprocessingOptions} from './settings';

export interface ProcessedImageResult {
  canvas: HTMLCanvasElement;
  dataUrl: string;
  width: number;
  height: number;
}

export function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image data.'));
      }
    };
    reader.onerror = () =>
      reject(new Error('Failed to read image file from disk.'));
    reader.readAsDataURL(file);
  });
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (!src) {
      reject(new Error('No image source provided.'));
      return;
    }
    const img = new Image();
    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') {
          await img.decode();
        }
      } catch {
        // Ignore decode rejection if naturalWidth is already valid
      }
      if (img.naturalWidth === 0 || img.naturalHeight === 0) {
        reject(new Error('Image has zero dimensions or is corrupted.'));
        return;
      }
      resolve(img);
    };
    img.onerror = () =>
      reject(
        new Error(
          'Unable to decode image. Please check that the file is a valid JPG, PNG, WEBP, or BMP image.',
        ),
      );
    img.src = src;
  });
}

interface DrawableSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup?: () => void;
}

async function loadDrawableSource(
  sourceUrl: string,
  sourceBlob?: Blob,
): Promise<DrawableSource> {
  if (sourceBlob && typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(sourceBlob);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  try {
    const img = await loadImageElement(sourceUrl);
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
  } catch (imgErr) {
    if (!sourceBlob && sourceUrl && typeof createImageBitmap === 'function') {
      try {
        const res = await fetch(sourceUrl);
        const blob = await res.blob();
        const bitmap = await createImageBitmap(blob);
        if (bitmap.width > 0 && bitmap.height > 0) {
          return {
            source: bitmap,
            width: bitmap.width,
            height: bitmap.height,
            cleanup: () => bitmap.close(),
          };
        }
        bitmap.close();
      } catch {
        // Fall through
      }
    }
    throw imgErr;
  }
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function applyMedianDespeckle(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): void {
  const copy = new Uint8ClampedArray(data);
  const windowR = new Uint8Array(9);
  const windowG = new Uint8Array(9);
  const windowB = new Uint8Array(9);

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let k = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const p = ((y + dy) * width + (x + dx)) * 4;
          windowR[k] = copy[p];
          windowG[k] = copy[p + 1];
          windowB[k] = copy[p + 2];
          k++;
        }
      }
      windowR.sort();
      windowG.sort();
      windowB.sort();
      const idx = (y * width + x) * 4;
      data[idx] = windowR[4];
      data[idx + 1] = windowG[4];
      data[idx + 2] = windowB[4];
    }
  }
}

function applySharpenKernel(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): void {
  const copy = new Uint8ClampedArray(data);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      const top = ((y - 1) * width + x) * 4;
      const bottom = ((y + 1) * width + x) * 4;
      const left = (y * width + (x - 1)) * 4;
      const right = (y * width + (x + 1)) * 4;

      for (let c = 0; c < 3; c++) {
        const val =
          5 * copy[idx + c] -
          copy[top + c] -
          copy[bottom + c] -
          copy[left + c] -
          copy[right + c];
        data[idx + c] = clampByte(val);
      }
    }
  }
}

function applyBradleyAdaptiveThreshold(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  sensitivity: number,
): void {
  const lum = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    lum[p] =
      (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) | 0;
  }

  const integral = new Float64Array(width * height);
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let y = 0; y < height; y++) {
      const idx = y * width + x;
      sum += lum[idx];
      integral[idx] = x === 0 ? sum : integral[idx - 1] + sum;
    }
  }

  const s = Math.max(10, Math.floor(Math.min(width, height) / 14));
  const halfS = Math.floor(s / 2);
  const t = Math.max(1, Math.min(45, sensitivity)) / 100;

  for (let y = 0; y < height; y++) {
    const y1 = Math.max(0, y - halfS);
    const y2 = Math.min(height - 1, y + halfS);
    for (let x = 0; x < width; x++) {
      const x1 = Math.max(0, x - halfS);
      const x2 = Math.min(width - 1, x + halfS);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);

      const a = integral[y2 * width + x2];
      const b = y1 > 0 ? integral[(y1 - 1) * width + x2] : 0;
      const c = x1 > 0 ? integral[y2 * width + (x1 - 1)] : 0;
      const d = x1 > 0 && y1 > 0 ? integral[(y1 - 1) * width + (x1 - 1)] : 0;
      const sum = a - b - c + d;

      const idx = y * width + x;
      const binary = lum[idx] * count <= sum * (1 - t) ? 0 : 255;
      const p = idx * 4;
      data[p] = binary;
      data[p + 1] = binary;
      data[p + 2] = binary;
    }
  }
}

/**
 * Conventional comic/manga binary cleanup:
 * 1. Removes isolated halftone screentone specks (1-2px dots in white space)
 * 2. When isolateBubbles is enabled, suppresses heavy solid dark artwork fills
 *    and long panel border lines using integral ink density & run-length checks.
 */
function applyComicBinaryCleanup(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  despeckle: boolean,
  isolateBubbles: boolean,
): void {
  const total = width * height;
  const bin = new Uint8Array(total);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    bin[p] = data[i] < 128 ? 1 : 0; // 1 = black ink, 0 = white background
  }

  const cleared = new Uint8Array(bin);

  if (despeckle) {
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * width + x;
        if (bin[idx] === 1) {
          let neighbors = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              neighbors += bin[(y + dy) * width + (x + dx)];
            }
          }
          // Isolated halftone dot (0 or 1 black neighbor)
          if (neighbors <= 1) {
            cleared[idx] = 0;
          }
        }
      }
    }
  }

  if (isolateBubbles && width > 40 && height > 40) {
    // Build integral image of black pixels to detect heavy solid dark artwork fills
    const integral = new Uint32Array(total);
    for (let x = 0; x < width; x++) {
      let colSum = 0;
      for (let y = 0; y < height; y++) {
        const idx = y * width + x;
        colSum += cleared[idx];
        integral[idx] = x === 0 ? colSum : integral[idx - 1] + colSum;
      }
    }

    const halfWin = Math.max(8, Math.min(18, Math.floor(Math.min(width, height) / 40)));
    for (let y = 0; y < height; y++) {
      const y1 = Math.max(0, y - halfWin);
      const y2 = Math.min(height - 1, y + halfWin);
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (cleared[idx] === 0) continue;
        const x1 = Math.max(0, x - halfWin);
        const x2 = Math.min(width - 1, x + halfWin);
        const area = (x2 - x1 + 1) * (y2 - y1 + 1);
        const a = integral[y2 * width + x2];
        const b = y1 > 0 ? integral[(y1 - 1) * width + x2] : 0;
        const c = x1 > 0 ? integral[y2 * width + (x1 - 1)] : 0;
        const d = x1 > 0 && y1 > 0 ? integral[(y1 - 1) * width + (x1 - 1)] : 0;
        const blackCount = a - b - c + d;
        // Solid black artwork fill (> 82% black in local box)
        if (blackCount / area > 0.82) {
          cleared[idx] = 0;
        }
      }
    }

    // Remove ultra-long horizontal panel borders (> 45% of width continuously black)
    const maxHorizRun = Math.max(120, Math.floor(width * 0.45));
    for (let y = 0; y < height; y++) {
      let runStart = -1;
      for (let x = 0; x <= width; x++) {
        const isBlack = x < width && cleared[y * width + x] === 1;
        if (isBlack && runStart === -1) {
          runStart = x;
        } else if (!isBlack && runStart !== -1) {
          if (x - runStart >= maxHorizRun) {
            for (let rx = runStart; rx < x; rx++) {
              cleared[y * width + rx] = 0;
            }
          }
          runStart = -1;
        }
      }
    }
  }

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const val = cleared[p] === 1 ? 0 : 255;
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
  }
}

export async function processImageWithCanvas(
  sourceUrl: string,
  options: PreprocessingOptions,
  maxDimension = 2800,
  sourceBlob?: Blob,
  preserveTallStrip = true,
): Promise<ProcessedImageResult> {
  const drawable = await loadDrawableSource(sourceUrl, sourceBlob);

  try {
    const crop = options.crop;
    const sx = crop ? Math.max(0, Math.round(crop.x * drawable.width)) : 0;
    const sy = crop ? Math.max(0, Math.round(crop.y * drawable.height)) : 0;
    const sw = crop
      ? Math.max(8, Math.round(crop.width * drawable.width))
      : drawable.width;
    const sh = crop
      ? Math.max(8, Math.round(crop.height * drawable.height))
      : drawable.height;

    const requestedScale = Math.max(0.25, Math.min(3.0, options.scale || 1));
    let targetW = Math.round(sw * requestedScale);
    let targetH = Math.round(sh * requestedScale);

    const isTallStrip = preserveTallStrip && sh / Math.max(1, sw) > 2.2;
    if (isTallStrip) {
      // For tall manhwa/webtoon strips, keep width crisp instead of crushing the strip by height!
      if (targetW > maxDimension) {
        const downFactor = maxDimension / targetW;
        targetW = Math.max(1, Math.round(targetW * downFactor));
        targetH = Math.max(1, Math.round(targetH * downFactor));
      }
      // Hard browser canvas height safety cap (16384px)
      if (targetH > 16000) {
        const downFactor = 16000 / targetH;
        targetW = Math.max(1, Math.round(targetW * downFactor));
        targetH = 16000;
      }
    } else {
      const longest = Math.max(targetW, targetH);
      if (longest > maxDimension) {
        const downFactor = maxDimension / longest;
        targetW = Math.max(1, Math.round(targetW * downFactor));
        targetH = Math.max(1, Math.round(targetH * downFactor));
      }
    }

    const rad = ((options.rotation || 0) * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const outW = Math.max(1, Math.round(targetW * cos + targetH * sin));
    const outH = Math.max(1, Math.round(targetW * sin + targetH * cos));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;

    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable in this browser.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.save();
    ctx.translate(outW / 2, outH / 2);
    if (rad !== 0) {
      ctx.rotate(rad);
    }
    ctx.drawImage(
      drawable.source,
      sx,
      sy,
      sw,
      sh,
      -targetW / 2,
      -targetH / 2,
      targetW,
      targetH,
    );
    ctx.restore();

    const needsPixelPass =
      options.grayscale ||
      options.blackAndWhite ||
      options.adaptiveThreshold ||
      options.invert ||
      options.contrast !== 0 ||
      options.brightness !== 0 ||
      options.sharpen ||
      options.noiseReduction ||
      options.comicDescreen ||
      options.bubbleIsolation;

    if (needsPixelPass) {
      const imageData = ctx.getImageData(0, 0, outW, outH);
      const data = imageData.data;

      if (options.noiseReduction) {
        applyMedianDespeckle(data, outW, outH);
      }

      const brightnessOffset = (options.brightness / 100) * 128;
      const contrastRaw = (options.contrast / 100) * 255;
      const contrastFactor =
        (259 * (contrastRaw + 255)) / (255 * (259 - contrastRaw));

      for (let i = 0; i < data.length; i += 4) {
        let r = data[i];
        let g = data[i + 1];
        let b = data[i + 2];

        if (options.brightness !== 0) {
          r = clampByte(r + brightnessOffset);
          g = clampByte(g + brightnessOffset);
          b = clampByte(b + brightnessOffset);
        }

        if (options.contrast !== 0) {
          r = clampByte(contrastFactor * (r - 128) + 128);
          g = clampByte(contrastFactor * (g - 128) + 128);
          b = clampByte(contrastFactor * (b - 128) + 128);
        }

        if (options.invert) {
          r = 255 - r;
          g = 255 - g;
          b = 255 - b;
        }

        if (
          options.grayscale ||
          options.blackAndWhite ||
          options.comicDescreen ||
          options.bubbleIsolation
        ) {
          const lum = clampByte(0.2126 * r + 0.7152 * g + 0.0722 * b);
          r = lum;
          g = lum;
          b = lum;
        }

        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
      }

      if (options.sharpen) {
        applySharpenKernel(data, outW, outH);
      }

      if (options.adaptiveThreshold) {
        applyBradleyAdaptiveThreshold(
          data,
          outW,
          outH,
          options.adaptiveSensitivity || 15,
        );
      } else if (
        options.blackAndWhite ||
        options.comicDescreen ||
        options.bubbleIsolation
      ) {
        const thresh = Math.max(0, Math.min(255, options.thresholdValue));
        for (let i = 0; i < data.length; i += 4) {
          const v = data[i] >= thresh ? 255 : 0;
          data[i] = v;
          data[i + 1] = v;
          data[i + 2] = v;
        }
      }

      if (options.comicDescreen || options.bubbleIsolation) {
        applyComicBinaryCleanup(
          data,
          outW,
          outH,
          options.comicDescreen,
          options.bubbleIsolation,
        );
      }

      ctx.putImageData(imageData, 0, 0);
    }

    return {
      canvas,
      dataUrl: canvas.toDataURL('image/png'),
      width: outW,
      height: outH,
    };
  } finally {
    drawable.cleanup?.();
  }
}

export interface CanvasSlice {
  canvas: HTMLCanvasElement;
  offsetY: number;
}

export function sliceTallCanvasWithOffsets(
  canvas: HTMLCanvasElement,
  sliceHeight = 1600,
  overlap = 320,
): CanvasSlice[] {
  if (canvas.height <= sliceHeight + 220) {
    return [{canvas, offsetY: 0}];
  }

  // Sample horizontal row variance to find clean gutters between speech bubbles
  const srcCtx = canvas.getContext('2d', {willReadFrequently: true});
  const findCleanCutRow = (idealEnd: number, minEnd: number, maxEnd: number): number => {
    if (!srcCtx) return idealEnd;
    const clampedMin = Math.max(200, Math.floor(minEnd));
    const clampedMax = Math.min(canvas.height - 1, Math.floor(maxEnd));
    if (clampedMax <= clampedMin) return idealEnd;

    const bandH = clampedMax - clampedMin + 1;
    const imgData = srcCtx.getImageData(0, clampedMin, canvas.width, bandH).data;
    const stepX = Math.max(2, Math.floor(canvas.width / 180));

    let bestY = idealEnd;
    let bestScore = Infinity;

    for (let dy = 0; dy < bandH; dy += 2) {
      const rowOffset = dy * canvas.width * 4;
      let inkCount = 0;
      let transitions = 0;
      let prevLum = -1;

      for (let x = 0; x < canvas.width; x += stepX) {
        const idx = rowOffset + x * 4;
        const lum = 0.2126 * imgData[idx] + 0.7152 * imgData[idx + 1] + 0.0722 * imgData[idx + 2];
        if (lum < 190) inkCount++;
        if (prevLum >= 0 && Math.abs(lum - prevLum) > 28) transitions++;
        prevLum = lum;
      }

      const absY = clampedMin + dy;
      const distPenalty = Math.abs(absY - idealEnd) * 0.015;
      const score = transitions * 2 + inkCount + distPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestY = absY;
      }
    }
    return bestY;
  };

  const slices: CanvasSlice[] = [];
  let y = 0;
  while (y < canvas.height) {
    const remaining = canvas.height - y;
    let h = Math.min(sliceHeight, remaining);
    if (remaining > sliceHeight + 120) {
      const idealEnd = y + sliceHeight;
      const cutEnd = findCleanCutRow(idealEnd, idealEnd - 180, idealEnd + 100);
      h = Math.max(400, Math.min(remaining, cutEnd - y));
    }

    const tile = document.createElement('canvas');
    tile.width = canvas.width;
    tile.height = h;
    const ctx = tile.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, tile.width, tile.height);
      ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, tile.width, h);
    }
    slices.push({canvas: tile, offsetY: y});
    if (y + h >= canvas.height) break;
    y += Math.max(240, h - overlap);
  }
  return slices;
}

export function sliceTallCanvasForOcr(
  canvas: HTMLCanvasElement,
  sliceHeight = 1600,
  overlap = 320,
): HTMLCanvasElement[] {
  return sliceTallCanvasWithOffsets(canvas, sliceHeight, overlap).map(
    (s) => s.canvas,
  );
}

export function createThumbnailDataUrl(
  canvas: HTMLCanvasElement,
  maxWidth = 320,
): string {
  const ratio = Math.min(1, maxWidth / Math.max(1, canvas.width));
  const thumb = document.createElement('canvas');
  thumb.width = Math.max(1, Math.round(canvas.width * ratio));
  thumb.height = Math.max(1, Math.round(canvas.height * ratio));
  const ctx = thumb.getContext('2d');
  if (!ctx) return canvas.toDataURL('image/jpeg', 0.75);
  ctx.drawImage(canvas, 0, 0, thumb.width, thumb.height);
  return thumb.toDataURL('image/jpeg', 0.78);
}

export function computeOtsuThreshold(canvas: HTMLCanvasElement): number {
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return 140;
  const {data} = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const hist = new Uint32Array(256);
  const total = canvas.width * canvas.height;
  for (let i = 0; i < data.length; i += 4) {
    const lum =
      (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) | 0;
    hist[lum]++;
  }
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let maxVar = 0;
  let threshold = 140;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = i;
    }
  }
  return threshold;
}
