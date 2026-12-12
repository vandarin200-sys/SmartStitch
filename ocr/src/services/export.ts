import JSZip from 'jszip';

export interface ExportMetadata {
  fileName: string;
  language: string;
  confidence: number;
  durationMs: number;
  charCount: number;
  wordCount: number;
  lineCount: number;
  textAlign?: 'left' | 'center' | 'right';
  exportedAt?: string;
}

export interface BatchExportItem {
  fileName: string;
  text: string;
  confidence: number;
  durationMs: number;
  language: string;
  charCount: number;
  wordCount: number;
  lineCount: number;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeBaseName(name: string): string {
  const clean = name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9._-]+/g, '_');
  return clean || 'van-ocr-result';
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function downloadTxt(text: string, baseName = 'ocr-output'): void {
  const blob = new Blob([text], {type: 'text/plain;charset=utf-8'});
  triggerDownload(blob, `${sanitizeBaseName(baseName)}.txt`);
}

export function downloadJson(
  text: string,
  meta: ExportMetadata,
  baseName = 'ocr-output',
): void {
  const payload = {
    source: meta.fileName,
    engine: 'VAN OCR (Local Tesseract.js)',
    language: meta.language,
    confidence: meta.confidence,
    processingTimeMs: meta.durationMs,
    metrics: {
      characters: meta.charCount,
      words: meta.wordCount,
      lines: meta.lineCount,
    },
    exportedAt: meta.exportedAt || new Date().toISOString(),
    text,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  triggerDownload(blob, `${sanitizeBaseName(baseName)}.json`);
}

export function downloadHtml(
  text: string,
  meta: ExportMetadata,
  baseName = 'ocr-output',
): void {
  const textAlign = meta.textAlign || 'left';
  const paragraphs = text
    .split('\n')
    .map((line) => `<p>${line.trim() ? escapeHtml(line) : '&nbsp;'}</p>`)
    .join('\n      ');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(meta.fileName)} — VAN OCR Export</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 780px; margin: 40px auto; padding: 0 24px; color: #0f172a; line-height: 1.65; }
    header { border-bottom: 1px solid #e2e8f0; padding-bottom: 16px; margin-bottom: 24px; }
    h1 { font-size: 20px; margin: 0 0 8px 0; }
    .meta { font-size: 13px; color: #475569; }
    article { text-align: ${textAlign}; }
    article p { margin: 0 0 8px 0; }
    footer { margin-top: 40px; padding-top: 16px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b; }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(meta.fileName)}</h1>
    <div class="meta">
      Language: ${escapeHtml(meta.language)} · Confidence: ${meta.confidence}% · Words: ${meta.wordCount} · Characters: ${meta.charCount}
    </div>
  </header>
  <article>
      ${paragraphs}
  </article>
  <footer>Exported locally by VAN OCR – Offline Image to Text Extractor</footer>
</body>
</html>`;

  const blob = new Blob([html], {type: 'text/html;charset=utf-8'});
  triggerDownload(blob, `${sanitizeBaseName(baseName)}.html`);
}

export async function downloadDocx(
  text: string,
  meta: ExportMetadata,
  baseName = 'ocr-output',
): Promise<void> {
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );

  zip.folder('_rels')?.file(
    '.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );

  const jcVal =
    meta.textAlign === 'center'
      ? 'center'
      : meta.textAlign === 'right'
        ? 'right'
        : 'left';
  const pPrXml =
    jcVal !== 'left' ? `<w:pPr><w:jc w:val="${jcVal}"/></w:pPr>` : '';

  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const bodyParagraphs = lines
    .map(
      (line) =>
        `<w:p>${pPrXml}<w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`,
    )
    .join('');

  const headerPara = `<w:p><w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t>${escapeXml(
    meta.fileName,
  )}</w:t></w:r></w:p><w:p><w:r><w:rPr><w:color w:val="64748B"/><w:sz w:val="18"/></w:rPr><w:t>${escapeXml(
    `VAN OCR · Language: ${meta.language} · Confidence: ${meta.confidence}% · Words: ${meta.wordCount}`,
  )}</w:t></w:r></w:p><w:p/>`;

  zip.folder('word')?.file(
    'document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${headerPara}
    ${bodyParagraphs}
    <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>`,
  );

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  triggerDownload(blob, `${sanitizeBaseName(baseName)}.docx`);
}

export async function downloadBatchZip(items: BatchExportItem[]): Promise<void> {
  const zip = new JSZip();
  const textFolder = zip.folder('extracted-text');

  const usedNames = new Map<string, number>();
  const combinedParts: string[] = [];

  for (const item of items) {
    let base = sanitizeBaseName(item.fileName);
    const seen = usedNames.get(base) ?? 0;
    usedNames.set(base, seen + 1);
    if (seen > 0) {
      base = `${base}_${seen + 1}`;
    }

    textFolder?.file(`${base}.txt`, item.text);
    combinedParts.push(
      `=== ${item.fileName} (${item.language} | ${item.confidence}% confidence | ${item.wordCount} words) ===\n${item.text}\n`,
    );
  }

  zip.file('combined-results.txt', combinedParts.join('\n'));
  zip.file(
    'batch-summary.json',
    JSON.stringify(
      {
        engine: 'VAN OCR (Local Tesseract.js)',
        exportedAt: new Date().toISOString(),
        totalFiles: items.length,
        results: items,
      },
      null,
      2,
    ),
  );

  const blob = await zip.generateAsync({type: 'blob'});
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, `van-ocr-batch-${stamp}.zip`);
}
