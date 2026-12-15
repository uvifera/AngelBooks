import {
  getBooks,
  getFlashcards,
  getProgress,
  getQuotes,
  getWords,
  uid,
} from '../data/db';
import type {
  Achievement,
  Book,
  DictionaryWord,
  Flashcard,
  Quote,
  UserProgress,
} from '../types';

/** Context passed to every achievement rule so it can inspect the library. */
export interface AchievementContext {
  progress: UserProgress;
  books: Book[];
  words: DictionaryWord[];
  flashcards: Flashcard[];
  quotes: Quote[];
}

/**
 * A developer-facing achievement rule.
 *
 * Add new achievements by appending to `BUILT_IN_ACHIEVEMENTS` in this file, or
 * at runtime from the browser console:
 *
 * ```js
 * window.AngelBooksAchievements.unlock('my-id', {
 *   title: 'Night owl',
 *   description: 'Read after midnight',
 * });
 * ```
 */
export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  variant?: 'accent' | 'success';
  /** Rules are evaluated automatically whenever the library changes. */
  condition?: (ctx: AchievementContext) => boolean;
}

const UNLOCKED_KEY = 'angelbooks-achievements';
const CUSTOM_DEFS_KEY = 'angelbooks-achievement-defs';

/** Rules that ship with the app. Nothing is displayed until one is earned. */
const BUILT_IN_ACHIEVEMENTS: AchievementDefinition[] = [
  {
    id: 'first-book',
    title: 'First chapter',
    description: 'Imported your first book',
    variant: 'success',
    condition: (ctx) => ctx.books.length >= 1,
  },
  {
    id: 'week-on-a-roll',
    title: 'Week on a roll',
    description: 'Read 7 days in a row',
    variant: 'accent',
    condition: (ctx) => ctx.progress.longestStreak >= 7,
  },
  {
    id: 'fifty-words',
    title: 'Word collector',
    description: 'Saved 50 words to the dictionary',
    variant: 'accent',
    condition: (ctx) => ctx.words.length >= 50,
  },
  {
    id: 'first-flashcard',
    title: 'Memory lane',
    description: 'Created your first flashcard',
    variant: 'success',
    condition: (ctx) => ctx.flashcards.length >= 1,
  },
  {
    id: 'first-quote',
    title: 'Quote hunter',
    description: 'Saved a highlight from a book',
    variant: 'accent',
    condition: (ctx) => ctx.quotes.length >= 1,
  },
  {
    id: 'ten-hours',
    title: 'Deep reader',
    description: 'Read for 10 total hours',
    variant: 'success',
    condition: (ctx) => ctx.progress.totalSeconds >= 10 * 60 * 60,
  },
];

let customDefinitions: AchievementDefinition[] = loadCustomDefinitions();

function loadCustomDefinitions(): AchievementDefinition[] {
  try {
    const raw = localStorage.getItem(CUSTOM_DEFS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AchievementDefinition[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCustomDefinitions(): void {
  try {
    localStorage.setItem(
      CUSTOM_DEFS_KEY,
      JSON.stringify(
        customDefinitions.map(({ id, title, description, variant }) => ({
          id,
          title,
          description,
          variant,
        }))
      )
    );
  } catch {
    /* Storage may be unavailable in private mode — rules still work in memory. */
  }
}

export function getAchievementDefinitions(): AchievementDefinition[] {
  return [...BUILT_IN_ACHIEVEMENTS, ...customDefinitions];
}

/** Register (or replace) an achievement rule. Custom rules persist across reloads. */
export function registerAchievementDefinition(definition: AchievementDefinition): void {
  const clean: AchievementDefinition = {
    ...definition,
    id: definition.id?.trim() || uid(),
  };
  customDefinitions = [...customDefinitions.filter((item) => item.id !== clean.id), clean];
  saveCustomDefinitions();
}

/** Remove a custom rule (built-in rules can only be hidden by keeping their state locked). */
export function unregisterAchievementDefinition(id: string): void {
  customDefinitions = customDefinitions.filter((item) => item.id !== id);
  saveCustomDefinitions();
}

export function getUnlockedAchievements(): Achievement[] {
  try {
    const raw = localStorage.getItem(UNLOCKED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Achievement[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveUnlocked(achievements: Achievement[]): void {
  try {
    localStorage.setItem(UNLOCKED_KEY, JSON.stringify(achievements));
  } catch {
    /* ignore */
  }
}

/**
 * Unlock an achievement. Accepts either a known definition id, or an id plus
 * inline metadata (handy from the console / a dev manager).
 */
export function unlockAchievement(
  id: string,
  meta?: Pick<Achievement, 'title' | 'description' | 'variant'>
): Achievement | null {
  const unlocked = getUnlockedAchievements();
  const existing = unlocked.find((item) => item.id === id);
  if (existing) return existing;

  const definition = getAchievementDefinitions().find((item) => item.id === id);
  const title = meta?.title ?? definition?.title;
  const description = meta?.description ?? definition?.description;
  if (!title) return null;

  const achievement: Achievement = {
    id,
    title,
    description: description ?? '',
    variant: meta?.variant ?? definition?.variant ?? 'accent',
    unlockedAt: Date.now(),
  };

  saveUnlocked([achievement, ...unlocked]);
  return achievement;
}

export function removeAchievement(id: string): void {
  saveUnlocked(getUnlockedAchievements().filter((item) => item.id !== id));
}

export function clearAllAchievements(): void {
  saveUnlocked([]);
}

export async function loadAchievementContext(): Promise<AchievementContext> {
  const [progress, books, words, flashcards, quotes] = await Promise.all([
    getProgress(),
    getBooks(),
    getWords(),
    getFlashcards(),
    getQuotes(),
  ]);
  return { progress, books, words, flashcards, quotes };
}

/**
 * Evaluate every rule against the current library and unlock anything newly
 * earned. Returns the achievements unlocked during this pass.
 */
export async function evaluateAchievements(): Promise<Achievement[]> {
  const context = await loadAchievementContext();
  const unlocked = getUnlockedAchievements();
  const already = new Set(unlocked.map((item) => item.id));
  const newlyUnlocked: Achievement[] = [];

  for (const definition of getAchievementDefinitions()) {
    if (!definition.condition || already.has(definition.id)) continue;
    let earned = false;
    try {
      earned = definition.condition(context);
    } catch {
      earned = false;
    }
    if (earned) {
      const achievement = unlockAchievement(definition.id);
      if (achievement) newlyUnlocked.push(achievement);
    }
  }

  return newlyUnlocked;
}

declare global {
  interface Window {
    AngelBooksAchievements?: {
      definitions: () => AchievementDefinition[];
      list: () => Achievement[];
      unlock: typeof unlockAchievement;
      remove: typeof removeAchievement;
      register: typeof registerAchievementDefinition;
      unregister: typeof unregisterAchievementDefinition;
      evaluate: typeof evaluateAchievements;
      clear: typeof clearAllAchievements;
    };
  }
}

if (typeof window !== 'undefined') {
  window.AngelBooksAchievements = {
    definitions: getAchievementDefinitions,
    list: getUnlockedAchievements,
    unlock: unlockAchievement,
    remove: removeAchievement,
    register: registerAchievementDefinition,
    unregister: unregisterAchievementDefinition,
    evaluate: evaluateAchievements,
    clear: clearAllAchievements,
  };
}
