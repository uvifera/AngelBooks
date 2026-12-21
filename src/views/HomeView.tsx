import { useEffect, useRef, useState, type ChangeEvent, type MouseEvent } from 'react';
import {
  deleteBook,
  formatReadingTime,
  getBooks,
  getProgress,
  saveBook,
  uid,
} from '../data/db';
import { parseBookFile } from '../services/books';
import {
  evaluateAchievements,
  getUnlockedAchievements,
} from '../services/achievements';
import { loadLastOpenedBookId, saveLastOpenedBookId } from '../utils/settings';
import type { Achievement, Book, UserProgress } from '../types';

interface HomeViewProps {
  onOpenBook: (id: string) => void;
  onOpenSettings: () => void;
}

const WEEK_DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

// Samsung Internet / Android file pickers often ignore extension-based accept
// lists (".epub,.txt") and open the media picker (Gallery/Video) instead of the
// file manager. Explicit MIME types work reliably there; desktop and iOS keep
// the extension list as well.
const IS_ANDROID =
  typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
const BOOK_FILE_ACCEPT = IS_ANDROID
  ? 'text/plain,application/epub+zip'
  : '.epub,.txt,text/plain,application/epub+zip';

export function HomeView({ onOpenBook, onOpenSettings }: HomeViewProps) {
  const [books, setBooks] = useState<Book[]>([]);
  const [progress, setProgress] = useState<UserProgress | null>(null);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [pendingDelete, setPendingDelete] = useState<Book | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    const [nextBooks, nextProgress] = await Promise.all([getBooks(), getProgress()]);
    setBooks(nextBooks);
    setProgress(nextProgress);
    await evaluateAchievements().catch(() => {});
    setAchievements(getUnlockedAchievements());
  };

  useEffect(() => {
    load().catch(() => setError('Could not open the local library.'));
  }, []);

  const handleFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    setBusy(true);
    setError(null);

    try {
      for (const file of Array.from(files)) {
        const parsed = await parseBookFile(file);
        const book: Book = {
          id: uid(),
          title: file.name.replace(/\.[^.]+$/, ''),
          format: parsed.format,
          blocks: parsed.blocks,
          toc: parsed.toc,
          cover: parsed.cover,
          pageIndex: 0,
          progressPercentage: 0,
          readingSeconds: 0,
          createdAt: Date.now(),
        };
        await saveBook(book);
      }
      await load();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
      event.target.value = '';
    }
  };

  const requestDelete = (event: MouseEvent, book: Book) => {
    event.stopPropagation();
    event.preventDefault();
    setPendingDelete(book);
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      const id = pendingDelete.id;
      await deleteBook(id);
      if (loadLastOpenedBookId() === id) saveLastOpenedBookId(null);
      setPendingDelete(null);
      await load();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  const streak = progress?.streak ?? 0;
  const todayMinutes = progress ? Math.floor(progress.todaySeconds / 60) : 0;
  const goalMinutes = progress?.goalMinutes ?? 25;
  const goalPercent = Math.min(100, Math.round((todayMinutes / Math.max(goalMinutes, 1)) * 100));

  const todayFormatted = new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  // Monday = 0 .. Sunday = 6
  const todayWeekdayIndex = (new Date().getDay() + 6) % 7;

  // Sort most recently read first so the active book is featured at the top
  const sortedBooks = [...books].sort(
    (a, b) => (b.lastReadAt ?? b.createdAt) - (a.lastReadAt ?? a.createdAt)
  );
  const primaryBook = sortedBooks[0];
  const otherBooks = sortedBooks.slice(1);

  return (
    <div className="flex flex-col pt-[max(0.75rem,env(safe-area-inset-top))]">
      {/* Hero header with Settings in the top-right corner */}
      <header className="relative flex flex-col items-center gap-[3px] px-6 pt-2 text-center">
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open settings"
          className="absolute right-5 top-0 flex h-[42px] w-[42px] items-center justify-center rounded-[14px] bg-tinted text-accent outline outline-1 -outline-offset-1 outline-line transition active:scale-95"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.6V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.6 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
          </svg>
        </button>

        <h1 className="w-full max-w-[330px] font-display text-[38px] font-normal leading-[46px] tracking-tight text-ink">
          NOT Ao3 library
        </h1>
        <p className="text-center text-[13px] font-normal leading-[19px] text-dim">
          давай ебланить
          <br />
          пожалуйста давай ебланить
        </p>
      </header>

      <div className="flex flex-col gap-[17px] px-5 pb-6 pt-[9px]">
        {/* YOUR READING TODAY card */}
        <section className="flex flex-col gap-[11px] rounded-[23px] bg-daily p-4 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase leading-[14px] tracking-[1.15px] text-action">
              YOUR READING TODAY
            </span>
            <span className="text-[12px] font-semibold leading-[16px] text-dim">
              {todayFormatted}
            </span>
          </div>

          <div className="flex items-center gap-[17px]">
            <div className="flex flex-1 items-center gap-[9px]">
              <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[12px] bg-tinted text-action">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 3c2.5 3.5 5 6.5 5 10.5a5 5 0 1 1-10 0c0-2 1-4 2.5-5.5 0 2 1.5 3 2.5 2-.5-2.5-.5-4.5 0-7Z" />
                </svg>
              </div>
              <div className="flex min-w-0 flex-col items-start">
                <span className="font-display text-[21px] leading-[24px] text-ink">
                  {streak} {streak === 1 ? 'day' : 'days'}
                </span>
                <span className="text-[11px] leading-[15px] text-dim">Reading streak</span>
              </div>
            </div>

            <div className="h-[32px] w-px bg-line" />

            <div className="flex flex-1 items-center gap-[9px]">
              <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[12px] bg-tinted text-action">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </svg>
              </div>
              <div className="flex min-w-0 flex-col items-start">
                <span className="font-display text-[21px] leading-[24px] text-ink">
                  {todayMinutes} min
                </span>
                <span className="text-[11px] leading-[15px] text-dim">Time read today</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex h-[6px] flex-1 items-center overflow-hidden rounded-[3px] bg-line">
              <div
                className="h-[6px] rounded-[3px] bg-action transition-all"
                style={{ width: `${Math.max(goalPercent, todayMinutes > 0 ? 8 : 0)}%` }}
              />
            </div>
            <span className="text-[11px] font-semibold leading-[14px] text-dim">
              {goalMinutes} min goal
            </span>
          </div>

          <div className="flex items-start gap-[5px]">
            {WEEK_DAYS.map((dayLabel, idx) => {
              const isToday = idx === todayWeekdayIndex;
              return (
                <div
                  key={idx}
                  className={`flex h-[24px] flex-1 items-center justify-center rounded-[7px] text-[10px] font-semibold leading-[14px] transition-colors ${
                    isToday ? 'bg-action text-action-ink' : 'bg-tinted text-action'
                  }`}
                >
                  {dayLabel}&nbsp;&nbsp;✓
                </div>
              );
            })}
          </div>
        </section>

        {/* Library ("My poops") section */}
        <section className="flex flex-col gap-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-[26px] font-normal leading-[32px] text-ink">
              My poops
            </h2>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={busy}
              className="flex items-center justify-center gap-[6px] rounded-[30px] bg-tinted px-[12px] py-[10px] text-[12px] font-semibold leading-[16px] text-accent transition active:scale-95 disabled:opacity-60"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>{busy ? 'Importing…' : 'Ah almost almost'}</span>
            </button>
            <input
              ref={inputRef}
              type="file"
              accept={BOOK_FILE_ACCEPT}
              multiple
              className="hidden"
              onChange={handleFiles}
            />
          </div>

          <p className="-mt-1 text-[11px] text-dim">
            Supported formats: EPUB, TXT. (MOBI/AZW3 coming soon)
          </p>

          {error && (
            <p className="rounded-2xl bg-red-500/15 px-4 py-3 text-xs text-red-200">{error}</p>
          )}

          {!primaryBook ? (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2 rounded-[17px] bg-card px-6 py-10 text-center outline outline-1 -outline-offset-1 outline-line transition hover:bg-tinted/40"
            >
              <span className="font-display text-xl text-ink">Your library is empty</span>
              <span className="text-xs text-dim">
                Tap “Ah almost almost” to import an EPUB or TXT book.
              </span>
            </button>
          ) : (
            <>
              {/* Featured CURRENTLY READING card */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => onOpenBook(primaryBook.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenBook(primaryBook.id);
                  }
                }}
                className="flex cursor-pointer items-center gap-[13px] rounded-[17px] bg-card p-[12px] outline outline-1 -outline-offset-1 outline-line transition active:scale-[0.99]"
              >
                <div className="relative flex h-[102px] w-[75px] shrink-0 flex-col items-center justify-center overflow-hidden rounded-[5px] bg-study">
                  {primaryBook.cover ? (
                    <img
                      src={primaryBook.cover}
                      alt={primaryBook.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <>
                      <div className="pointer-events-none absolute left-[7px] top-[18px] h-[62px] w-[62px] rounded-full border border-accent/80" />
                      <div className="pointer-events-none absolute left-0 top-0 h-full w-[5px] bg-study" />
                      <span className="z-10 line-clamp-2 px-2 text-center font-display text-[9px] uppercase leading-[12px] text-accent">
                        {primaryBook.title}
                      </span>
                      <span className="absolute bottom-[10px] text-[5px] font-bold uppercase tracking-[0.6px] text-accent">
                        {primaryBook.author ?? 'AngelBooks'}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex min-w-0 flex-1 flex-col items-start gap-[3px]">
                  <span className="text-[10px] font-bold uppercase leading-[14px] tracking-[1.15px] text-accent">
                    CURRENTLY READING
                  </span>
                  <h3 className="w-full truncate font-display text-[20px] font-normal leading-[25px] text-ink">
                    {primaryBook.title}
                  </h3>
                  <p className="w-full truncate text-[12px] leading-[16px] text-dim">
                    {formatReadingTime(primaryBook.readingSeconds)} read
                    &nbsp;·&nbsp;
                    {primaryBook.pageIndex > 0 ? `Page ${primaryBook.pageIndex}` : 'Not started'}
                  </p>
                  <div className="mt-1 flex w-full items-center justify-between gap-2.5">
                    <div className="flex h-[4px] flex-1 items-center overflow-hidden rounded-[2px] bg-tinted">
                      <div
                        className="h-[4px] rounded-[2px] bg-accent-strong transition-all"
                        style={{
                          width: `${Math.max(
                            Math.round(primaryBook.progressPercentage * 100),
                            primaryBook.progressPercentage > 0 ? 6 : 0
                          )}%`,
                        }}
                      />
                    </div>
                    <span className="text-[11px] font-semibold leading-[14px] text-dim">
                      {Math.round(primaryBook.progressPercentage * 100)}%
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-center gap-1.5">
                  <div className="flex h-[40px] w-[40px] items-center justify-center rounded-[20px] bg-tinted text-accent">
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M2 6s2-1 5-1 5 2 5 2 2-2 5-2 5 1 5 1v13s-2-1-5-1-5 2-5 2-2-2-5-2-5 1-5 1V6Z" />
                      <path d="M12 7v13" />
                    </svg>
                  </div>
                  <button
                    type="button"
                    onClick={(event) => requestDelete(event, primaryBook)}
                    aria-label={`Delete ${primaryBook.title}`}
                    className="flex min-h-[44px] min-w-[64px] items-center justify-center rounded-md px-3 text-[12px] text-dim/70 transition hover:text-red-300"
                  >
                    Remove
                  </button>
                </div>
              </div>

              {/* Compact rows for the rest of the library */}
              {otherBooks.map((book) => {
                const percent = Math.round(book.progressPercentage * 100);
                return (
                  <div
                    key={book.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenBook(book.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenBook(book.id);
                      }
                    }}
                    className="flex cursor-pointer items-center gap-[11px] rounded-[15px] bg-card px-[12px] py-[8px] outline outline-1 -outline-offset-1 outline-line transition active:scale-[0.99]"
                  >
                    <div className="relative flex h-[53px] w-[39px] shrink-0 items-center justify-center overflow-hidden rounded-[3px] bg-study">
                      {book.cover ? (
                        <img
                          src={book.cover}
                          alt={book.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <>
                          <div className="pointer-events-none absolute left-[7px] top-[5px] h-[26px] w-[26px] rounded-full border border-accent/70" />
                          <div className="pointer-events-none absolute left-0 top-0 h-full w-[3px] bg-study" />
                          <span className="z-10 line-clamp-1 px-1 text-center font-display text-[7px] uppercase leading-[10px] text-accent">
                            {book.title.slice(0, 6)}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col items-start gap-[2px]">
                      <h4 className="w-full truncate text-[14px] font-semibold leading-[19px] text-ink">
                        {book.title}
                      </h4>
                      <p className="w-full truncate text-[12px] leading-[16px] text-dim">
                        {formatReadingTime(book.readingSeconds)}
                        &nbsp;·&nbsp;
                        {percent > 0 ? `${percent}% read` : 'Not started'}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={(event) => requestDelete(event, book)}
                      aria-label={`Delete ${book.title}`}
                      className="shrink-0 rounded-lg p-1.5 text-dim/70 transition hover:bg-tinted hover:text-red-300"
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      >
                        <path d="M6 6l12 12M18 6 6 18" />
                      </svg>
                    </button>

                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="shrink-0 text-dim"
                    >
                      <path d="m9 6 6 6-6 6" />
                    </svg>
                  </div>
                );
              })}
            </>
          )}
        </section>

        {/* Achievements section — empty until something is actually earned */}
        <section className="flex flex-col gap-[9px]">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[25px] font-normal leading-[32px] text-ink">
              Achievements
            </h2>
            <span className="text-[12px] font-semibold leading-[16px] text-accent">
              {achievements.length} unlocked
            </span>
          </div>

          {achievements.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-[16px] bg-tinted px-5 py-8 text-center">
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-accent/70"
              >
                <path d="M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0V4Z" />
                <path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" />
              </svg>
              <p className="text-[13px] font-bold leading-[19px] text-ink">No achievements yet</p>
              <p className="max-w-[260px] text-[11px] leading-[16px] text-dim">
                Keep reading — badges unlock automatically when you reach a milestone.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-[10px]">
              {achievements.map((achievement) => {
                const isSuccess = achievement.variant === 'success';
                return (
                  <div
                    key={achievement.id}
                    className={`flex flex-col items-start gap-[4px] rounded-[16px] px-[12px] py-[15px] ${
                      isSuccess ? 'bg-success-surface' : 'bg-tinted'
                    }`}
                  >
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className={isSuccess ? 'text-success-text' : 'text-accent'}
                    >
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                    </svg>
                    <span className="text-[13px] font-bold leading-[19px] text-ink">
                      {achievement.title}
                    </span>
                    <span className="text-[11px] leading-[15px] text-dim">
                      {achievement.description}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Delete confirmation dialog */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 px-6 backdrop-blur-sm"
          onClick={() => !deleting && setPendingDelete(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Confirm book deletion"
        >
          <div
            className="flex w-full max-w-[340px] flex-col gap-4 rounded-[23px] bg-sheet p-5 shadow-sheet outline outline-1 -outline-offset-1 outline-line-strong"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex flex-col items-start gap-1">
              <span className="text-[10px] font-bold uppercase leading-[14px] tracking-[1.30px] text-accent">
                REMOVE BOOK
              </span>
              <h3 className="font-display text-[24px] font-normal leading-[30px] text-ink">
                Are you sure?
              </h3>
              <p className="text-[13px] leading-[19px] text-dim">
                “{pendingDelete.title}” will be deleted from your library. Words, quotes and
                flashcards saved from it are kept.
              </p>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                disabled={deleting}
                className="flex h-[44px] flex-1 items-center justify-center rounded-[12px] bg-tinted text-[13px] font-semibold text-accent outline outline-1 -outline-offset-1 outline-line transition active:scale-[0.99] disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleting}
                className="flex h-[44px] flex-1 items-center justify-center rounded-[12px] bg-red-500/20 text-[13px] font-bold text-red-100 outline outline-1 -outline-offset-1 outline-red-400/40 transition active:scale-[0.99] disabled:opacity-60"
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
