import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { ReaderThemeId } from '../types';
import {
  applyThemeTokens,
  readerThemes,
  type ReaderTheme,
} from '../utils/theme';
import {
  loadFontSize,
  loadReaderTheme,
  loadSettings,
  saveFontSize,
  saveReaderTheme,
  saveSettings,
} from '../utils/settings';

interface ThemeContextValue {
  themeId: ReaderThemeId;
  theme: ReaderTheme;
  setThemeId: (id: ReaderThemeId) => void;
  fontSize: number;
  setFontSize: (size: number) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [themeId, setThemeIdState] = useState<ReaderThemeId>(() => {
    const settings = loadSettings();
    return loadReaderTheme(settings.defaultTheme);
  });

  const [fontSize, setFontSizeState] = useState<number>(() => loadFontSize());

  useEffect(() => {
    applyThemeTokens(themeId);
  }, [themeId]);

  const setThemeId = useCallback((next: ReaderThemeId) => {
    setThemeIdState(next);
    saveReaderTheme(next);
    const currentSettings = loadSettings();
    saveSettings({ ...currentSettings, defaultTheme: next });
    applyThemeTokens(next);
  }, []);

  const setFontSize = useCallback((size: number) => {
    const clamped = Math.min(Math.max(Math.round(size), 14), 34);
    setFontSizeState(clamped);
    saveFontSize(clamped);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeId,
      theme: readerThemes[themeId] ?? readerThemes['dark-blue'],
      setThemeId,
      fontSize,
      setFontSize,
    }),
    [themeId, setThemeId, fontSize, setFontSize]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside a ThemeProvider');
  }
  return ctx;
}
