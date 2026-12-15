import { useEffect, useState } from 'react';
import { getBook, getBooks } from '../data/db';
import { loadLastOpenedBookId, saveLastOpenedBookId } from '../utils/settings';
import { TabBar, type TabId } from '../components/TabBar';
import { ReaderView } from './ReaderView';

interface TextViewProps {
  onSelectTab: (tab: TabId) => void;
}

/**
 * The "Text" tab resumes the last opened book exactly where the reader left
 * off. It falls back to the most recently read book in the library.
 */
export function TextView({ onSelectTab }: TextViewProps) {
  const [bookId, setBookId] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const storedId = loadLastOpenedBookId();
      if (storedId) {
        const stored = await getBook(storedId);
        if (stored) {
          if (!cancelled) setBookId(stored.id);
          return;
        }
      }

      const books = await getBooks();
      const fallback =
        [...books].sort(
          (a, b) => (b.lastReadAt ?? b.createdAt) - (a.lastReadAt ?? a.createdAt)
        )[0] ?? null;

      if (fallback) saveLastOpenedBookId(fallback.id);
      if (!cancelled) setBookId(fallback?.id ?? null);
    })().catch(() => {
      if (!cancelled) setBookId(null);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  if (bookId === undefined) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" />
      </div>
    );
  }

  if (!bookId) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-canvas">
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-8 pb-[calc(76px+env(safe-area-inset-bottom))] text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-[20px] bg-tinted text-accent">
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5V5.5Z" />
              <path d="M8 7.5h8M8 11h8M8 14.5h5" />
            </svg>
          </div>
          <h2 className="font-display text-2xl text-ink">Nothing to continue yet</h2>
          <p className="max-w-[280px] text-sm leading-relaxed text-dim">
            Import a book on the Home tab, start reading, and it will reopen right here at your
            last position.
          </p>
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            className="mt-1 rounded-full bg-action px-5 py-2.5 text-sm font-bold text-action-ink transition active:scale-95"
          >
            Go to Home
          </button>
        </div>
        <TabBar active="text" onChange={onSelectTab} />
      </div>
    );
  }

  return (
    <ReaderView
      bookId={bookId}
      activeTab="text"
      onSelectTab={onSelectTab}
      onBack={() => onSelectTab('home')}
    />
  );
}
