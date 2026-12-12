import type {TranslationMode} from './settings';

export interface LibreTranslateLanguage {
  code: string;
  name: string;
  targets?: string[];
}

export interface LibreTranslateResponse {
  translatedText: string;
  providerUsed: 'libretranslate' | 'mymemory';
  detectedLanguage?: {
    language: string;
    confidence: number;
  };
  notice?: string;
}

export const LIBRETRANSLATE_FALLBACK_LANGUAGES: LibreTranslateLanguage[] = [
  {code: 'en', name: 'English'},
  {code: 'id', name: 'Indonesian'},
  {code: 'ja', name: 'Japanese'},
  {code: 'ko', name: 'Korean'},
  {code: 'zh', name: 'Chinese'},
  {code: 'zt', name: 'Chinese (Traditional)'},
  {code: 'ar', name: 'Arabic'},
  {code: 'fr', name: 'French'},
  {code: 'de', name: 'German'},
  {code: 'es', name: 'Spanish'},
  {code: 'ru', name: 'Russian'},
  {code: 'pt', name: 'Portuguese'},
  {code: 'it', name: 'Italian'},
  {code: 'nl', name: 'Dutch'},
  {code: 'vi', name: 'Vietnamese'},
  {code: 'th', name: 'Thai'},
];

const OCR_TO_LT_MAP: Record<string, string> = {
  eng: 'en',
  ind: 'id',
  jpn: 'ja',
  jpn_vert: 'ja',
  kor: 'ko',
  chi_sim: 'zh',
  chi_tra: 'zt',
  ara: 'ar',
  fra: 'fr',
  deu: 'de',
  spa: 'es',
  rus: 'ru',
};

export function mapOcrLangToLibreTranslate(ocrLang: string): string {
  const parts = ocrLang.split('+').filter(Boolean);
  if (parts.length !== 1) return 'auto';
  return OCR_TO_LT_MAP[parts[0]] || 'auto';
}

export function normalizeEndpointUrl(url: string): string {
  const trimmed = (url || '').trim().replace(/\/+$/, '');
  return trimmed || 'http://localhost:5000';
}

function detectScriptOrLanguage(text: string, fallbackTarget: string): string {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  if (/[\uac00-\ud7af]/.test(text)) return 'ko';
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
  if (/[\u0600-\u06ff]/.test(text)) return 'ar';
  if (/[\u0400-\u04ff]/.test(text)) return 'ru';

  const lower = text.toLowerCase();
  const idWords = ['yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'dengan', 'tidak', 'ini', 'itu', 'pada', 'atau', 'adalah'];
  const enWords = ['the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'have', 'not', 'you'];
  const tokens = lower.split(/[^a-z]+/).filter(Boolean);
  let idScore = 0;
  let enScore = 0;
  for (const tok of tokens) {
    if (idWords.includes(tok)) idScore++;
    if (enWords.includes(tok)) enScore++;
  }
  if (idScore > enScore && idScore > 0) return 'id';
  if (enScore > 0) return 'en';
  return fallbackTarget === 'en' ? 'id' : 'en';
}

function toMyMemoryCode(code: string): string {
  if (code === 'zh') return 'zh-CN';
  if (code === 'zt') return 'zh-TW';
  return code;
}

function splitIntoChunks(text: string, maxLen = 400): string[] {
  const lines = text.split('\n');
  const chunks: string[] = [];
  let current = '';

  const flush = () => {
    if (current) {
      chunks.push(current);
      current = '';
    }
  };

  for (const line of lines) {
    if (line.length > maxLen) {
      flush();
      const words = line.split(/(\s+)/);
      let piece = '';
      for (const w of words) {
        if ((piece + w).length > maxLen && piece) {
          chunks.push(piece);
          piece = w;
        } else {
          piece += w;
        }
      }
      if (piece) chunks.push(piece);
      continue;
    }

    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > maxLen) {
      flush();
      current = line;
    } else {
      current = candidate;
    }
  }
  flush();
  return chunks;
}

async function translateViaMyMemory(params: {
  text: string;
  source: string;
  target: string;
}): Promise<string> {
  const resolvedSource =
    params.source === 'auto'
      ? detectScriptOrLanguage(params.text, params.target)
      : params.source;

  const src = toMyMemoryCode(resolvedSource);
  const tgt = toMyMemoryCode(params.target);
  if (src === tgt) {
    return params.text;
  }

  const chunks = splitIntoChunks(params.text, 400);
  const translatedChunks: string[] = [];

  for (const chunk of chunks) {
    if (!chunk.trim()) {
      translatedChunks.push(chunk);
      continue;
    }
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
      chunk,
    )}&langpair=${encodeURIComponent(`${src}|${tgt}`)}`;

    const res = await fetch(url, {method: 'GET'});
    if (!res.ok) {
      throw new Error(`Open fallback translation error (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as {
      responseStatus?: number;
      responseDetails?: string;
      responseData?: {translatedText?: string};
    };

    if (
      data.responseStatus !== 200 ||
      typeof data.responseData?.translatedText !== 'string'
    ) {
      throw new Error(
        data.responseDetails || 'Open fallback translation failed.',
      );
    }
    translatedChunks.push(data.responseData.translatedText);
  }

  return translatedChunks.join('\n');
}

export async function fetchLibreTranslateLanguages(
  baseUrl: string,
): Promise<LibreTranslateLanguage[]> {
  const endpoint = normalizeEndpointUrl(baseUrl);
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(`${endpoint}/languages`, {
      method: 'GET',
      headers: {Accept: 'application/json'},
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Server returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as LibreTranslateLanguage[];
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Invalid language list returned by LibreTranslate server.');
    }
    return data;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`Connection to ${endpoint} timed out.`);
    }
    if (err instanceof TypeError) {
      throw new Error(
        `Unable to reach LibreTranslate at ${endpoint}. Make sure the server is running and CORS is enabled.`,
      );
    }
    throw err;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function callLibreTranslateApi(params: {
  text: string;
  source: string;
  target: string;
  baseUrl: string;
  apiKey?: string;
  timeoutMs?: number;
}): Promise<LibreTranslateResponse> {
  const endpoint = normalizeEndpointUrl(params.baseUrl);
  const controller = new AbortController();
  const timeout = window.setTimeout(
    () => controller.abort(),
    params.timeoutMs ?? 15000,
  );

  const payload: Record<string, string> = {
    q: params.text,
    source: params.source || 'auto',
    target: params.target,
    format: 'text',
  };
  if (params.apiKey && params.apiKey.trim()) {
    payload.api_key = params.apiKey.trim();
  }

  try {
    const res = await fetch(`${endpoint}/translate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => ({}))) as {
      translatedText?: string;
      detectedLanguage?: {language: string; confidence: number};
      error?: string;
    };

    if (!res.ok) {
      throw new Error(
        data.error || `LibreTranslate error (HTTP ${res.status})`,
      );
    }

    if (typeof data.translatedText !== 'string') {
      throw new Error('Unexpected response format from LibreTranslate server.');
    }

    return {
      translatedText: data.translatedText,
      providerUsed: 'libretranslate',
      detectedLanguage: data.detectedLanguage,
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function translateWithLibreTranslate(params: {
  text: string;
  source: string;
  target: string;
  baseUrl: string;
  apiKey?: string;
  mode?: TranslationMode;
}): Promise<LibreTranslateResponse> {
  const {text, source, target, baseUrl, apiKey, mode = 'auto'} = params;
  if (!text.trim()) {
    throw new Error('No OCR text available to translate.');
  }

  const endpoint = normalizeEndpointUrl(baseUrl);

  if (mode === 'mymemory') {
    const translatedText = await translateViaMyMemory({text, source, target});
    return {
      translatedText,
      providerUsed: 'mymemory',
      notice: 'Translated via MyMemory Open Translation API.',
    };
  }

  try {
    return await callLibreTranslateApi({
      text,
      source,
      target,
      baseUrl: endpoint,
      apiKey,
      timeoutMs: mode === 'auto' ? 3500 : 20000,
    });
  } catch (err) {
    const isNetworkUnreachable =
      err instanceof TypeError ||
      (err instanceof DOMException && err.name === 'AbortError') ||
      (err instanceof Error && /fetch|network|refused|abort|load failed/i.test(err.message));

    if (mode === 'auto' && isNetworkUnreachable) {
      const translatedText = await translateViaMyMemory({text, source, target});
      return {
        translatedText,
        providerUsed: 'mymemory',
        notice: `LibreTranslate (${endpoint}) offline — translated via MyMemory fallback.`,
      };
    }

    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`Translation request to ${endpoint} timed out.`);
    }
    if (err instanceof TypeError) {
      throw new Error(
        `Cannot connect to LibreTranslate at ${endpoint}. Start a local server (docker run -p 5000:5000 libretranslate/libretranslate) or switch Translation Mode to Auto / MyMemory in Settings.`,
      );
    }
    throw err;
  }
}
