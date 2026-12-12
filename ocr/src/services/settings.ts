export type ThemeMode = 'light' | 'dark';

export type OcrAccuracy = 'fast' | 'balanced' | 'high';

export type TextAlignment = 'auto' | 'left' | 'center' | 'right';

export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
  bundled: boolean;
  approxSizeMB: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  {code: 'eng', name: 'English', nativeName: 'English', bundled: true, approxSizeMB: '2.9 MB'},
  {code: 'ind', name: 'Indonesian', nativeName: 'Bahasa Indonesia', bundled: true, approxSizeMB: '1.2 MB'},
  {code: 'jpn', name: 'Japanese', nativeName: '日本語', bundled: false, approxSizeMB: '2.4 MB'},
  {code: 'jpn_vert', name: 'Japanese (Vertical Manga)', nativeName: '日本語・縦書き', bundled: false, approxSizeMB: '2.5 MB'},
  {code: 'kor', name: 'Korean', nativeName: '한국어', bundled: false, approxSizeMB: '1.6 MB'},
  {code: 'chi_sim', name: 'Chinese Simplified', nativeName: '简体中文', bundled: false, approxSizeMB: '2.4 MB'},
  {code: 'chi_tra', name: 'Chinese Traditional', nativeName: '繁體中文', bundled: false, approxSizeMB: '2.3 MB'},
  {code: 'ara', name: 'Arabic', nativeName: 'العربية', bundled: false, approxSizeMB: '1.4 MB'},
  {code: 'fra', name: 'French', nativeName: 'Français', bundled: false, approxSizeMB: '1.1 MB'},
  {code: 'deu', name: 'German', nativeName: 'Deutsch', bundled: false, approxSizeMB: '1.4 MB'},
  {code: 'spa', name: 'Spanish', nativeName: 'Español', bundled: false, approxSizeMB: '1.5 MB'},
  {code: 'rus', name: 'Russian', nativeName: 'Русский', bundled: false, approxSizeMB: '2.1 MB'},
];

export interface PsmOption {
  value: string;
  label: string;
  description: string;
}

export const PSM_OPTIONS: PsmOption[] = [
  {value: '3', label: 'Auto (Default)', description: 'Fully automatic page segmentation without OSD. Best for regular documents; for manga/manhwa pages prefer Sparse Text or Vertical Block below.'},
  {value: '1', label: 'Auto with OSD', description: 'Automatic page segmentation with orientation & script detection'},
  {value: '4', label: 'Single Column', description: 'Assume a single column of text of variable sizes'},
  {value: '6', label: 'Single Block', description: 'Assume a single uniform block of text'},
  {value: '7', label: 'Single Line', description: 'Treat the image as a single text line'},
  {value: '8', label: 'Single Word', description: 'Treat the image as a single word'},
  {value: '11', label: 'Sparse Text', description: 'Find as much text as possible in no particular order — recommended for manga/manhwa speech bubbles scattered across the page'},
  {value: '12', label: 'Sparse Text + OSD', description: 'Sparse text with orientation and script detection'},
  {value: '13', label: 'Raw Line', description: 'Treat image as a single text line, bypassing hacks'},
  {value: '5', label: 'Vertical Block', description: 'Assume a single uniform block of vertically aligned text — for vertical Japanese manga (pair with Japanese Vertical language)'},
];

export interface PreprocessingOptions {
  grayscale: boolean;
  blackAndWhite: boolean;
  adaptiveThreshold: boolean;
  thresholdValue: number;
  adaptiveSensitivity: number;
  invert: boolean;
  contrast: number; // -100 to 100
  brightness: number; // -100 to 100
  sharpen: boolean;
  noiseReduction: boolean;
  comicDescreen: boolean;
  bubbleIsolation: boolean;
  rotation: number; // -180 to 180
  scale: number; // 0.5 to 3.0
  crop: {
    x: number; // 0..1 normalized
    y: number;
    width: number;
    height: number;
  } | null;
}

export type TranslationMode = 'auto' | 'libretranslate' | 'mymemory';

/**
 * Mesin OCR yang dipakai:
 * - 'server': serverless SmartStitch (/api/ocr-presign → R2 → /api/ocr-process),
 *   dengan fallback otomatis ke mesin lokal bila server tidak terjangkau.
 * - 'local': Tesseract.js 100% di browser (offline), seperti VAN-OCR asli.
 */
export type OcrEngineMode = 'server' | 'local';

export interface LibreTranslateSettings {
  mode: TranslationMode;
  url: string;
  apiKey: string;
  defaultTargetLang: string;
}

export interface OcrSettings {
  theme: ThemeMode;
  engine: OcrEngineMode;
  language: string; // e.g. 'eng' or 'eng+ind'
  accuracy: OcrAccuracy;
  psm: string;
  whitelist: string;
  blacklist: string;
  preserveInterwordSpaces: boolean;
  autoSaveHistory: boolean;
  comicCleanup: boolean;
  autoTileTallStrips: boolean;
  centeredTextOptimization: boolean;
  textAlignment: TextAlignment;
  prefixNewlinesWithDashColon: boolean;
  singleLinePerBubble: boolean;
  maxDimension: number;
  preprocessing: PreprocessingOptions;
  libreTranslate: LibreTranslateSettings;
}

export const DEFAULT_PREPROCESSING: PreprocessingOptions = {
  grayscale: false,
  blackAndWhite: false,
  adaptiveThreshold: false,
  thresholdValue: 140,
  adaptiveSensitivity: 15,
  invert: false,
  contrast: 0,
  brightness: 0,
  sharpen: false,
  noiseReduction: false,
  comicDescreen: false,
  bubbleIsolation: false,
  rotation: 0,
  scale: 1,
  crop: null,
};

export const DEFAULT_LIBRETRANSLATE: LibreTranslateSettings = {
  mode: 'auto',
  url: 'http://localhost:5000',
  apiKey: '',
  defaultTargetLang: 'id',
};

export const DEFAULT_SETTINGS: OcrSettings = {
  theme: 'light',
  engine: 'server',
  language: 'eng',
  accuracy: 'balanced',
  psm: '3',
  whitelist: '',
  blacklist: '',
  preserveInterwordSpaces: true,
  autoSaveHistory: true,
  comicCleanup: true,
  autoTileTallStrips: true,
  centeredTextOptimization: true,
  textAlignment: 'auto',
  prefixNewlinesWithDashColon: true,
  singleLinePerBubble: true,
  maxDimension: 2800,
  preprocessing: {...DEFAULT_PREPROCESSING},
  libreTranslate: {...DEFAULT_LIBRETRANSLATE},
};

const STORAGE_KEY = 'van_ocr_settings_v1';

export function loadSettings(): OcrSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-color-scheme: dark)').matches;
      return {...DEFAULT_SETTINGS, theme: prefersDark ? 'dark' : 'light'};
    }
    const parsed = JSON.parse(raw) as Partial<OcrSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      engine: parsed.engine === 'local' ? 'local' : 'server',
      preprocessing: {
        ...DEFAULT_PREPROCESSING,
        ...(parsed.preprocessing ?? {}),
      },
      libreTranslate: {
        ...DEFAULT_LIBRETRANSLATE,
        ...(parsed.libreTranslate ?? {}),
      },
    };
  } catch {
    return {...DEFAULT_SETTINGS};
  }
}

export function saveSettings(settings: OcrSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function applyTheme(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}
