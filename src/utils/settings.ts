import type { ReaderThemeId } from '../types';

export interface AppSettings {
  defaultTheme: ReaderThemeId;
  formatReminders: boolean;
  deeplKey: string;
  yandexKey: string;
  yandexFolderId: string;
  /** Optional CORS proxy base URL (needed for DeepL/Yandex in the browser). */
  proxyBase: string;
}

const STORAGE_KEY = 'angelbooks-settings';

export const defaultSettings: AppSettings = {
  defaultTheme: 'dark-blue',
  formatReminders: true,
  deeplKey: '',
  yandexKey: '',
  yandexFolderId: '',
  proxyBase: '',
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...defaultSettings };
    return { ...defaultSettings, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return { ...defaultSettings };
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

/** Reader-only display preferences (kept out of the exported database). */
const FONT_KEY = 'angelbooks-font-size';
const THEME_KEY = 'angelbooks-reader-theme';
const LAST_BOOK_KEY = 'angelbooks-last-book-id';

export function loadFontSize(): number {
  const value = Number(localStorage.getItem(FONT_KEY));
  return Number.isFinite(value) && value > 0 ? value : 21;
}

export function saveFontSize(size: number): void {
  localStorage.setItem(FONT_KEY, String(size));
}

export function loadReaderTheme(fallback: ReaderThemeId): ReaderThemeId {
  const value = localStorage.getItem(THEME_KEY);
  if (value === 'sunset' || value === 'rainbow' || value === 'dark-blue') return value;
  return fallback;
}

export function saveReaderTheme(theme: ReaderThemeId): void {
  localStorage.setItem(THEME_KEY, theme);
}

export function loadLastOpenedBookId(): string | null {
  return localStorage.getItem(LAST_BOOK_KEY);
}

export function saveLastOpenedBookId(bookId: string | null): void {
  if (!bookId) {
    localStorage.removeItem(LAST_BOOK_KEY);
  } else {
    localStorage.setItem(LAST_BOOK_KEY, bookId);
  }
}
