import {stripLineStartPrefix, type OcrBubbleRegion} from './ocrEngine';

export type TypesetFontStyle = 'comic' | 'sans' | 'serif';

export interface TypesetOptions {
  cleanOnly: boolean;
  fontStyle: TypesetFontStyle;
  fontScale: number; // 0.7 to 1.4
  align: 'left' | 'center' | 'right';
  cleanMode: 'lines' | 'box';
}

export interface TypesetResult {
  canvas: HTMLCanvasElement;
  dataUrl: string;
  appliedCount: number;
}

interface RGB {
  r: number;
  g: number;
  b: number;
  lum: number;
}

function getPixelRgb(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
): RGB {
  const cx = Math.max(0, Math.min(width - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(height - 1, Math.round(y)));
  const idx = (cy * width + cx) * 4;
  const r = data[idx];
  const g = data[idx + 1];
  const b = data[idx + 2];
  return {
    r,
    g,
    b,
    lum: 0.2126 * r + 0.7152 * g + 0.0722 * b,
  };
}

function colorDist(a: RGB, b: RGB): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

function medianRgb(samples: RGB[]): RGB {
  if (samples.length === 0) {
    return {r: 255, g: 255, b: 255, lum: 255};
  }
  const sorted = [...samples].sort((a, b) => a.lum - b.lum);
  // Pick the median of the dominant cluster (avoids black bubble outlines bleeding in)
  const mid = sorted[Math.floor(sorted.length / 2)];
  return mid;
}

function sampleRingAroundBox(
  data: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): {
  overall: RGB;
  top: RGB;
  bottom: RGB;
  left: RGB;
  right: RGB;
  isUniform: boolean;
} {
  const topSamples: RGB[] = [];
  const bottomSamples: RGB[] = [];
  const leftSamples: RGB[] = [];
  const rightSamples: RGB[] = [];

  const stepX = Math.max(1, Math.floor((x1 - x0) / 24));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 14));

  for (let x = x0; x <= x1; x += stepX) {
    for (let d = 2; d <= 6; d += 2) {
      if (y0 - d >= 0) topSamples.push(getPixelRgb(data, imgW, imgH, x, y0 - d));
      if (y1 + d < imgH)
        bottomSamples.push(getPixelRgb(data, imgW, imgH, x, y1 + d));
    }
  }

  for (let y = y0; y <= y1; y += stepY) {
    for (let d = 2; d <= 6; d += 2) {
      if (x0 - d >= 0) leftSamples.push(getPixelRgb(data, imgW, imgH, x0 - d, y));
      if (x1 + d < imgW)
        rightSamples.push(getPixelRgb(data, imgW, imgH, x1 + d, y));
    }
  }

  const all = [
    ...topSamples,
    ...bottomSamples,
    ...leftSamples,
    ...rightSamples,
  ];
  const overall = medianRgb(all);

  const safeSide = (arr: RGB[]): RGB => {
    if (arr.length === 0) return overall;
    const m = medianRgb(arr);
    // Reject side samples if they accidentally hit a black speech bubble outline
    return colorDist(m, overall) > 75 ? overall : m;
  };

  const top = safeSide(topSamples);
  const bottom = safeSide(bottomSamples);
  const left = safeSide(leftSamples);
  const right = safeSide(rightSamples);

  const maxSpread = Math.max(
    colorDist(top, overall),
    colorDist(bottom, overall),
    colorDist(left, overall),
    colorDist(right, overall),
  );

  return {
    overall,
    top,
    bottom,
    left,
    right,
    isUniform: maxSpread < 24,
  };
}

interface FullImageCache {
  data: Uint8ClampedArray | null;
}

function cleanBoxWithSurroundFill(
  ctx: CanvasRenderingContext2D,
  imgW: number,
  imgH: number,
  rawX0: number,
  rawY0: number,
  rawX1: number,
  rawY1: number,
  padX: number,
  padY: number,
  cache?: FullImageCache,
): RGB {
  const x0 = Math.max(0, Math.floor(rawX0 - padX));
  const y0 = Math.max(0, Math.floor(rawY0 - padY));
  const x1 = Math.min(imgW - 1, Math.ceil(rawX1 + padX));
  const y1 = Math.min(imgH - 1, Math.ceil(rawY1 + padY));
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  if (w <= 1 || h <= 1) {
    return {r: 255, g: 255, b: 255, lum: 255};
  }

  // Baca kanvas penuh SEKALI per panggilan typeset (sebelumnya per baris per
  // region — pada strip manhwa raksasa itu membekukan browser). Setiap
  // penulisan di bawah memperbarui cache agar tetap sinkron dengan kanvas.
  let fullData: Uint8ClampedArray;
  if (cache?.data) {
    fullData = cache.data;
  } else {
    fullData = ctx.getImageData(0, 0, imgW, imgH).data;
    if (cache) cache.data = fullData;
  }
  const ring = sampleRingAroundBox(fullData, imgW, imgH, x0, y0, x1, y1);

  if (ring.isUniform) {
    ctx.save();
    ctx.fillStyle = `rgb(${Math.round(ring.overall.r)}, ${Math.round(ring.overall.g)}, ${Math.round(ring.overall.b)})`;
    ctx.fillRect(x0, y0, w, h);
    ctx.restore();
    if (cache?.data) {
      const r = Math.round(ring.overall.r);
      const g = Math.round(ring.overall.g);
      const b = Math.round(ring.overall.b);
      for (let py = y0; py <= y1; py++) {
        let idx = (py * imgW + x0) * 4;
        for (let px = x0; px <= x1; px++) {
          cache.data[idx] = r;
          cache.data[idx + 1] = g;
          cache.data[idx + 2] = b;
          cache.data[idx + 3] = 255;
          idx += 4;
        }
      }
    }
    return ring.overall;
  }

  // Smooth bilinear edge-color interpolation for shaded/gradient panels
  const patch = ctx.getImageData(x0, y0, w, h);
  const out = patch.data;

  for (let py = 0; py < h; py++) {
    const ty = h > 1 ? py / (h - 1) : 0.5;
    const leftPx = getPixelRgb(fullData, imgW, imgH, Math.max(0, x0 - 3), y0 + py);
    const rightPx = getPixelRgb(
      fullData,
      imgW,
      imgH,
      Math.min(imgW - 1, x1 + 3),
      y0 + py,
    );
    const safeL = colorDist(leftPx, ring.overall) > 75 ? ring.left : leftPx;
    const safeR = colorDist(rightPx, ring.overall) > 75 ? ring.right : rightPx;

    for (let px = 0; px < w; px++) {
      const tx = w > 1 ? px / (w - 1) : 0.5;
      const topPx = getPixelRgb(fullData, imgW, imgH, x0 + px, Math.max(0, y0 - 3));
      const botPx = getPixelRgb(
        fullData,
        imgW,
        imgH,
        x0 + px,
        Math.min(imgH - 1, y1 + 3),
      );
      const safeT = colorDist(topPx, ring.overall) > 75 ? ring.top : topPx;
      const safeB = colorDist(botPx, ring.overall) > 75 ? ring.bottom : botPx;

      const hr = safeL.r * (1 - tx) + safeR.r * tx;
      const hg = safeL.g * (1 - tx) + safeR.g * tx;
      const hb = safeL.b * (1 - tx) + safeR.b * tx;

      const vr = safeT.r * (1 - ty) + safeB.r * ty;
      const vg = safeT.g * (1 - ty) + safeB.g * ty;
      const vb = safeT.b * (1 - ty) + safeB.b * ty;

      // Weight closer axis stronger near edges
      const wx = Math.abs(tx - 0.5);
      const wy = Math.abs(ty - 0.5);
      const sumW = wx + wy + 0.001;
      const r = (hr * wx + vr * wy) / sumW;
      const g = (hg * wx + vg * wy) / sumW;
      const b = (hb * wx + vb * wy) / sumW;

      const idx = (py * w + px) * 4;
      out[idx] = Math.round(r);
      out[idx + 1] = Math.round(g);
      out[idx + 2] = Math.round(b);
      out[idx + 3] = 255;
    }
  }
  ctx.putImageData(patch, x0, y0);
  if (cache?.data) {
    for (let py = 0; py < h; py++) {
      let srcIdx = py * w * 4;
      let dstIdx = ((y0 + py) * imgW + x0) * 4;
      for (let px = 0; px < w; px++) {
        cache.data[dstIdx] = out[srcIdx];
        cache.data[dstIdx + 1] = out[srcIdx + 1];
        cache.data[dstIdx + 2] = out[srcIdx + 2];
        cache.data[dstIdx + 3] = out[srcIdx + 3];
        srcIdx += 4;
        dstIdx += 4;
      }
    }
  }
  return ring.overall;
}

function resolveFontFamily(style: TypesetFontStyle): string {
  if (style === 'comic') {
    return '"Comic Sans MS", "Trebuchet MS", "Segoe UI", system-ui, sans-serif';
  }
  if (style === 'serif') {
    return 'Georgia, "Times New Roman", serif';
  }
  return 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif';
}

function wrapTextToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const clean = text.trim();
  if (!clean) return [];

  const paragraphs = clean.split('\n');
  const wrapped: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    // Handle CJK or single ultra-long words cleanly
    const hasSpaces = /\s/.test(para.trim());
    if (!hasSpaces && ctx.measureText(para).width > maxWidth) {
      let current = '';
      for (const ch of para) {
        const next = current + ch;
        if (current && ctx.measureText(next).width > maxWidth) {
          wrapped.push(current);
          current = ch;
        } else {
          current = next;
        }
      }
      if (current) wrapped.push(current);
      continue;
    }

    let currentLine = '';
    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
      } else if (!currentLine) {
        // Word itself is wider than box — break by character
        let chunk = '';
        for (const ch of word) {
          if (chunk && ctx.measureText(chunk + ch).width > maxWidth) {
            wrapped.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        currentLine = chunk;
      } else {
        wrapped.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) wrapped.push(currentLine);
  }
  return wrapped;
}

function drawFittedTextInRegion(
  ctx: CanvasRenderingContext2D,
  region: OcrBubbleRegion,
  text: string,
  bgColor: RGB,
  options: TypesetOptions,
): void {
  const cleanText = text.trim();
  if (!cleanText) return;

  const boxW = Math.max(24, region.x1 - region.x0);
  const boxH = Math.max(20, region.y1 - region.y0);
  const padX = Math.min(10, Math.round(boxW * 0.06));
  const padY = Math.min(8, Math.round(boxH * 0.06));
  const innerW = Math.max(18, boxW - padX * 2);
  const innerH = Math.max(16, boxH - padY * 2);

  const avgOrigLineH =
    region.lineBoxes.length > 0
      ? region.lineBoxes.reduce((acc, b) => acc + (b.y1 - b.y0), 0) /
        region.lineBoxes.length
      : Math.min(28, boxH * 0.45);

  const fontFamily = resolveFontFamily(options.fontStyle);
  const weight = options.fontStyle === 'comic' ? '700' : '600';

  const maxFont = Math.max(
    12,
    Math.min(
      64,
      Math.round(avgOrigLineH * 1.05 * options.fontScale),
    ),
  );
  const minFont = 10;

  let chosenFont = minFont;
  let chosenLines: string[] = [cleanText];

  for (let size = maxFont; size >= minFont; size--) {
    ctx.font = `${weight} ${size}px ${fontFamily}`;
    const lines = wrapTextToWidth(ctx, cleanText, innerW);
    const lineHeight = size * 1.22;
    const totalH = lines.length * lineHeight;
    const widest = Math.max(0, ...lines.map((l) => ctx.measureText(l).width));
    if (totalH <= innerH * 1.06 && widest <= innerW * 1.02) {
      chosenFont = size;
      chosenLines = lines;
      break;
    }
    if (size === minFont) {
      chosenFont = minFont;
      chosenLines = lines;
    }
  }

  ctx.save();
  ctx.font = `${weight} ${chosenFont}px ${fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = options.align;

  const isLightBg = bgColor.lum > 142;
  ctx.fillStyle = isLightBg ? '#0F172A' : '#FFFFFF';
  if (!isLightBg) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 2;
  }

  const lineHeight = chosenFont * 1.22;
  const totalBlockH = chosenLines.length * lineHeight;
  const startY =
    region.y0 + boxH / 2 - totalBlockH / 2 + lineHeight / 2;

  const drawX =
    options.align === 'left'
      ? region.x0 + padX
      : options.align === 'right'
        ? region.x1 - padX
        : region.x0 + boxW / 2;

  for (let i = 0; i < chosenLines.length; i++) {
    ctx.fillText(chosenLines[i], drawX, startY + i * lineHeight, innerW + 6);
  }
  ctx.restore();
}

export function mapTextToRegions(
  text: string,
  regionsCount: number,
  singleLinePerBubble: boolean,
): string[] {
  const clean = stripLineStartPrefix(text).replace(/\r\n/g, '\n').trim();
  if (!clean || regionsCount <= 0) return [];

  const parts = singleLinePerBubble
    ? clean
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
    : clean
        .split(/\n\s*\n+/)
        .map((p) => p.replace(/\n/g, ' ').trim())
        .filter(Boolean);

  // Baris berlebih (mis. hasil terjemahan terpecah) jangan dibuang diam-diam:
  // gabungkan ke region terakhir agar tidak ada teks yang hilang.
  if (parts.length > regionsCount) {
    const merged = parts.slice(0, regionsCount);
    merged[regionsCount - 1] = parts.slice(regionsCount - 1).join(' ');
    return merged;
  }

  return parts;
}

export function typesetRegionsOnCanvas(
  baseCanvas: HTMLCanvasElement,
  regions: OcrBubbleRegion[],
  replacementLines: string[],
  options: TypesetOptions,
): TypesetResult {
  const out = document.createElement('canvas');
  out.width = baseCanvas.width;
  out.height = baseCanvas.height;
  const ctx = out.getContext('2d', {willReadFrequently: true});
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for typesetting.');
  }

  ctx.drawImage(baseCanvas, 0, 0);

  const fullCache: FullImageCache = {data: null};
  const bgColors: RGB[] = [];
  for (let i = 0; i < regions.length; i++) {
    const reg = regions[i];
    let dominantBg: RGB = {r: 255, g: 255, b: 255, lum: 255};

    if (options.cleanMode === 'lines' && reg.lineBoxes.length > 0) {
      for (const lb of reg.lineBoxes) {
        const lh = Math.max(8, lb.y1 - lb.y0);
        const padX = Math.max(3, Math.round(lh * 0.16));
        const padY = Math.max(3, Math.round(lh * 0.14));
        dominantBg = cleanBoxWithSurroundFill(
          ctx,
          out.width,
          out.height,
          lb.x0,
          lb.y0,
          lb.x1,
          lb.y1,
          padX,
          padY,
          fullCache,
        );
      }
    } else {
      dominantBg = cleanBoxWithSurroundFill(
        ctx,
        out.width,
        out.height,
        reg.x0,
        reg.y0,
        reg.x1,
        reg.y1,
        6,
        6,
        fullCache,
      );
    }
    bgColors.push(dominantBg);
  }

  let appliedCount = 0;
  if (!options.cleanOnly) {
    for (let i = 0; i < regions.length; i++) {
      // HANYA teks dari pemetakan pemakai yang digambar. Sebelumnya region
      // tanpa baris pengganti digambar ulang dari teks OCR asli, sehingga
      // baris yang sudah dihapus/dikosongkan pengguna muncul kembali.
      const textForBubble = replacementLines[i] ?? '';
      if (!textForBubble.trim()) continue;
      drawFittedTextInRegion(ctx, regions[i], textForBubble, bgColors[i], options);
      appliedCount++;
    }
  }

  return {
    canvas: out,
    dataUrl: out.toDataURL('image/png'),
    appliedCount,
  };
}
