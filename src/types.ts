export type BookFormat = 'epub' | 'txt';

export interface BookBlock {
  type: 'text' | 'image' | 'heading';
  text?: string;
  /** Heading level (1 = main chapter title) when type === 'heading'. */
  level?: number;
  /** Base64 data URL for images extracted from the EPUB. */
  image?: string;
}

export interface TocEntry {
  title: string;
  /** Zero-based index into Book.blocks where the section starts. */
  blockIndex: number;
  /** Nesting level (1 = top-level chapter). */
  level?: number;
}

export interface Book {
  id: string;
  title: string;
  author?: string;
  format: BookFormat;
  blocks: BookBlock[];
  toc?: TocEntry[];
  cover?: string;
  /** Virtual page index derived from scroll position. */
  pageIndex: number;
  /** 0..1 */
  progressPercentage: number;
  /** Total time spent reading this specific book in seconds. */
  readingSeconds?: number;
  createdAt: number;
  lastReadAt?: number;
}

export type WordStatus = 'in-progress' | 'learned';

export interface DictionaryWord {
  id: string;
  word: string;
  ipa?: string;
  definition?: string;
  context?: string;
  translation?: string;
  status: WordStatus;
  sourceBookId?: string;
  createdAt: number;
}

export interface Flashcard {
  id: string;
  word: string;
  imageBase64?: string;
  example?: string;
  createdAt: number;
}

export interface Quote {
  id: string;
  text: string;
  bookTitle: string;
  chapter?: string;
  page?: number;
  createdAt: number;
}

export interface UserProgress {
  id: 'singleton';
  streak: number;
  longestStreak: number;
  lastReadDate?: number;
  lastTrackedDay?: string;
  todaySeconds: number;
  totalSeconds: number;
  goalMinutes: number;
}

export type TranslationProvider = 'deepl' | 'yandex' | 'google' | 'mymemory';

export interface ProviderLimit {
  limitReached: boolean;
}

export interface ApiLog {
  id: 'singleton';
  limits: Record<TranslationProvider, ProviderLimit>;
  /** `YYYY-MM` of the last monthly reset. */
  lastResetMonth: string;
  lastDeepLUsageDate?: number;
  totalDeepLChars: number;
  lastProvider?: TranslationProvider;
  lastError?: string;
}

export type ReaderThemeId = 'sunset' | 'rainbow' | 'dark-blue';

export interface Achievement {
  id: string;
  title: string;
  description: string;
  variant?: 'accent' | 'success';
  unlockedAt: number;
}
