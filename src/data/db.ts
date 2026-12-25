import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  ApiLog,
  Book,
  DictionaryWord,
  Flashcard,
  Quote,
  UserProgress,
} from '../types';

export interface AngelBooksDB extends DBSchema {
  books: {
    key: string;
    value: Book;
    indexes: { 'by-created': number };
  };
  words: {
    key: string;
    value: DictionaryWord;
    indexes: { 'by-created': number; 'by-status': string; 'by-word': string };
  };
  flashcards: {
    key: string;
    value: Flashcard;
    indexes: { 'by-created': number };
  };
  quotes: {
    key: string;
    value: Quote;
    indexes: { 'by-created': number };
  };
  progress: {
    key: string;
    value: UserProgress;
  };
  apiLog: {
    key: string;
    value: ApiLog;
  };
}

const DB_NAME = 'angelbooks';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<AngelBooksDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<AngelBooksDB>> {
  if (!dbPromise) {
    dbPromise = openDB<AngelBooksDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const books = db.createObjectStore('books', { keyPath: 'id' });
        books.createIndex('by-created', 'createdAt');

        const words = db.createObjectStore('words', { keyPath: 'id' });
        words.createIndex('by-created', 'createdAt');
        words.createIndex('by-status', 'status');
        words.createIndex('by-word', 'word');

        const flashcards = db.createObjectStore('flashcards', { keyPath: 'id' });
        flashcards.createIndex('by-created', 'createdAt');

        const quotes = db.createObjectStore('quotes', { keyPath: 'id' });
        quotes.createIndex('by-created', 'createdAt');

        db.createObjectStore('progress', { keyPath: 'id' });
        db.createObjectStore('apiLog', { keyPath: 'id' });
      },
    });
  }
  return dbPromise;
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function monthKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Books
// ---------------------------------------------------------------------------

export async function getBooks(): Promise<Book[]> {
  const db = await getDB();
  const books = await db.getAllFromIndex('books', 'by-created');
  return books.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getBook(id: string): Promise<Book | undefined> {
  return (await getDB()).get('books', id);
}

export async function saveBook(book: Book): Promise<void> {
  await (await getDB()).put('books', book);
}

export async function deleteBook(id: string): Promise<void> {
  await (await getDB()).delete('books', id);
}

export async function updateBookProgress(
  id: string,
  pageIndex: number,
  progressPercentage: number
): Promise<void> {
  const db = await getDB();
  const book = await db.get('books', id);
  if (!book) return;
  book.pageIndex = Math.max(0, Math.round(pageIndex));
  book.progressPercentage = Math.min(Math.max(progressPercentage, 0), 1);
  book.lastReadAt = Date.now();
  await db.put('books', book);
}

export async function addBookReadingTime(id: string, seconds: number): Promise<number> {
  if (seconds <= 0) return 0;
  const db = await getDB();
  const book = await db.get('books', id);
  if (!book) return 0;
  book.readingSeconds = (book.readingSeconds ?? 0) + seconds;
  book.lastReadAt = Date.now();
  await db.put('books', book);
  return book.readingSeconds;
}

export function formatReadingTime(seconds = 0): string {
  const totalSeconds = Math.max(0, Math.floor(seconds));
  const totalMinutes = Math.floor(totalSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (totalMinutes > 0) {
    return `${totalMinutes} min`;
  }
  if (totalSeconds > 0) {
    return `${totalSeconds}s`;
  }
  return '0 min';
}

// ---------------------------------------------------------------------------
// Dictionary
// ---------------------------------------------------------------------------

export async function getWords(): Promise<DictionaryWord[]> {
  const db = await getDB();
  const words = await db.getAllFromIndex('words', 'by-word');
  return words.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getKnownWords(): Promise<Set<string>> {
  const words = await getWords();
  return new Set(words.map((word) => word.word.trim().toLowerCase()).filter(Boolean));
}

export async function saveWord(word: DictionaryWord): Promise<void> {
  await (await getDB()).put('words', word);
}

export async function deleteWord(id: string): Promise<void> {
  await (await getDB()).delete('words', id);
}

// ---------------------------------------------------------------------------
// Flashcards
// ---------------------------------------------------------------------------

export async function getFlashcards(): Promise<Flashcard[]> {
  const db = await getDB();
  const cards = await db.getAllFromIndex('flashcards', 'by-created');
  return cards.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveFlashcard(card: Flashcard): Promise<void> {
  await (await getDB()).put('flashcards', card);
}

export async function deleteFlashcard(id: string): Promise<void> {
  await (await getDB()).delete('flashcards', id);
}

// ---------------------------------------------------------------------------
// Quotes
// ---------------------------------------------------------------------------

export async function getQuotes(): Promise<Quote[]> {
  const db = await getDB();
  const quotes = await db.getAllFromIndex('quotes', 'by-created');
  return quotes.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveQuote(quote: Quote): Promise<void> {
  await (await getDB()).put('quotes', quote);
}

export async function deleteQuote(id: string): Promise<void> {
  await (await getDB()).delete('quotes', id);
}

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------

export function defaultProgress(): UserProgress {
  return {
    id: 'singleton',
    streak: 0,
    longestStreak: 0,
    todaySeconds: 0,
    totalSeconds: 0,
    goalMinutes: 20,
  };
}

export async function getProgress(): Promise<UserProgress> {
  const db = await getDB();
  return (await db.get('progress', 'singleton')) ?? defaultProgress();
}

export async function saveProgress(progress: UserProgress): Promise<void> {
  await (await getDB()).put('progress', progress);
}

function startOfDay(date: Date): number {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy.getTime();
}

export async function registerReading(seconds: number): Promise<UserProgress> {
  const progress = await getProgress();
  const now = new Date();
  const todayKey = now.toDateString();

  if (progress.lastTrackedDay === todayKey) {
    progress.todaySeconds += seconds;
  } else {
    progress.todaySeconds = seconds;
  }

  if (progress.lastReadDate) {
    const days = Math.round(
      (startOfDay(now) - startOfDay(new Date(progress.lastReadDate))) / 86_400_000
    );
    if (days === 1) progress.streak += 1;
    else if (days > 1) progress.streak = 1;
  } else {
    progress.streak = 1;
  }

  progress.longestStreak = Math.max(progress.longestStreak, progress.streak);
  progress.lastReadDate = now.getTime();
  progress.lastTrackedDay = todayKey;
  progress.totalSeconds += seconds;

  await saveProgress(progress);
  return progress;
}

export async function resetAllProgress(): Promise<void> {
  await saveProgress(defaultProgress());
  const books = await getBooks();
  for (const book of books) {
    book.pageIndex = 0;
    book.progressPercentage = 0;
    await saveBook(book);
  }
}

// ---------------------------------------------------------------------------
// API log (DeepL / Yandex monthly limits)
// ---------------------------------------------------------------------------

export function defaultApiLog(): ApiLog {
  return {
    id: 'singleton',
    limits: {
      deepl: { limitReached: false },
      yandex: { limitReached: false },
      google: { limitReached: false },
      mymemory: { limitReached: false },
    },
    lastResetMonth: monthKey(),
    totalDeepLChars: 0,
  };
}

export async function getApiLog(): Promise<ApiLog> {
  const db = await getDB();
  const log = await db.get('apiLog', 'singleton');
  if (!log) {
    const fresh = defaultApiLog();
    await db.put('apiLog', fresh);
    return fresh;
  }
  return log;
}

export async function saveApiLog(log: ApiLog): Promise<void> {
  await (await getDB()).put('apiLog', log);
}

// ---------------------------------------------------------------------------
// Export / import
// ---------------------------------------------------------------------------

export interface DatabaseExport {
  app: 'angelbooks';
  version: 1;
  exportedAt: string;
  books: Book[];
  words: DictionaryWord[];
  flashcards: Flashcard[];
  quotes: Quote[];
  progress: UserProgress;
  apiLog: ApiLog;
}

export async function exportDatabase(): Promise<DatabaseExport> {
  const db = await getDB();
  const [books, words, flashcards, quotes, progress, apiLog] = await Promise.all([
    db.getAll('books'),
    db.getAll('words'),
    db.getAll('flashcards'),
    db.getAll('quotes'),
    db.get('progress', 'singleton'),
    db.get('apiLog', 'singleton'),
  ]);

  return {
    app: 'angelbooks',
    version: 1,
    exportedAt: new Date().toISOString(),
    books,
    words,
    flashcards,
    quotes,
    progress: progress ?? defaultProgress(),
    apiLog: apiLog ?? defaultApiLog(),
  };
}

export async function importDatabase(payload: DatabaseExport): Promise<void> {
  if (payload?.app !== 'angelbooks' || payload.version !== 1) {
    throw new Error('This is not a valid AngelBooks backup file.');
  }

  const db = await getDB();
  const stores = ['books', 'words', 'flashcards', 'quotes', 'progress', 'apiLog'] as const;
  const tx = db.transaction(stores, 'readwrite');

  await Promise.all(stores.map((store) => tx.objectStore(store).clear()));

  await Promise.all([
    ...payload.books.map((book) => tx.objectStore('books').put(book)),
    ...payload.words.map((word) => tx.objectStore('words').put(word)),
    ...payload.flashcards.map((card) => tx.objectStore('flashcards').put(card)),
    ...payload.quotes.map((quote) => tx.objectStore('quotes').put(quote)),
    tx.objectStore('progress').put(payload.progress),
    tx.objectStore('apiLog').put(payload.apiLog),
  ]);

  await tx.done;
}

export function downloadJSON(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
