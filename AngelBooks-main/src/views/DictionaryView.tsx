import { useEffect, useState, type ReactNode } from 'react';
import { deleteWord, getBooks, getWords, saveWord } from '../data/db';
import type { DictionaryWord, WordStatus } from '../types';

type Filter = 'all' | WordStatus;

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'learned', label: 'Learned' },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightWordInContext(context: string, targetWord: string): ReactNode {
  const cleanWord = targetWord.trim();
  if (!cleanWord) return context;
  const stem = cleanWord.length > 4 ? cleanWord.slice(0, -1) : cleanWord;
  const pattern = new RegExp(`(${escapeRegExp(stem)}[A-Za-z]*)`, 'gi');
  const parts = context.split(pattern);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <span key={idx} className="font-bold text-accent">
        {part}
      </span>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

export function DictionaryView() {
  const [words, setWords] = useState<DictionaryWord[]>([]);
  const [bookTitles, setBookTitles] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<Filter>('all');

  const load = async () => {
    const [nextWords, books] = await Promise.all([getWords(), getBooks()]);
    setWords(nextWords);
    const map: Record<string, string> = {};
    for (const book of books) {
      map[book.id] = book.title;
    }
    setBookTitles(map);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const filtered = filter === 'all' ? words : words.filter((word) => word.status === filter);

  const toggleStatus = async (word: DictionaryWord) => {
    const next: DictionaryWord = {
      ...word,
      status: word.status === 'learned' ? 'in-progress' : 'learned',
    };
    await saveWord(next);
    await load();
  };

  const remove = async (id: string) => {
    await deleteWord(id);
    await load();
  };

  const countFormatted = `${String(filtered.length).padStart(2, '0')} ${
    filtered.length === 1 ? 'CARD' : 'CARDS'
  }`;

  return (
    <div className="flex flex-col pt-[max(0.75rem,env(safe-area-inset-top))]">
      {/* Header */}
      <header className="flex flex-col items-start gap-[3px] px-5 pb-2 pt-[10px]">
        <h1 className="font-display text-[38px] font-normal leading-[46px] text-ink sm:text-[44px] sm:leading-[52px]">
          Thimkning :3
        </h1>
        <p className="text-[13px] font-normal leading-[19px] text-dim">
          Во всяком слуяае это лучше тик тока
        </p>
      </header>

      <div className="flex flex-col gap-[14px] px-5 pb-6 pt-[9px]">
        {/* Segmented filter */}
        <div className="flex items-center gap-[4px] rounded-[15px] bg-tinted p-[4px]">
          {FILTERS.map((item) => {
            const active = item.id === filter;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`flex h-[38px] flex-1 items-center justify-center rounded-[12px] text-[13px] font-semibold leading-[18px] transition ${
                  active ? 'bg-selected text-ink' : 'bg-tinted text-accent'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Count row */}
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold uppercase leading-[14px] tracking-[1.15px] text-accent">
            {countFormatted}
          </span>
        </div>

        {/* Cards list */}
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-[17px] bg-card px-6 py-12 text-center outline outline-1 -outline-offset-1 outline-line">
            <p className="font-display text-xl text-ink">No words here yet</p>
            <p className="text-xs text-dim">
              Tap or highlight any word in the reader and choose “Add to dictionary”.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-[12px]">
            {filtered.map((word) => {
              const isLearned = word.status === 'learned';
              const sourceTitle =
                (word.sourceBookId && bookTitles[word.sourceBookId]) || 'Saved from Reader';
              const dateLabel = new Date(word.createdAt).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              });

              return (
                <article
                  key={word.id}
                  className="flex flex-col gap-[7px] rounded-[17px] bg-card px-[13px] py-[15px] outline outline-1 -outline-offset-1 outline-line"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-baseline gap-[8px]">
                      <h2 className="font-display text-[22px] font-normal leading-[28px] text-ink">
                        {word.word}
                      </h2>
                      {word.ipa && (
                        <span className="text-[12px] font-normal leading-[17px] text-dim">
                          /{word.ipa.replace(/^\/+|\/+$/g, '')}/
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleStatus(word)}
                        className={`flex items-center justify-center gap-[6px] rounded-[30px] px-[10px] py-[4px] text-[11px] font-semibold leading-[16px] transition active:scale-95 ${
                          isLearned
                            ? 'bg-success-surface text-success-text'
                            : 'bg-tinted text-accent'
                        }`}
                      >
                        {isLearned && (
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M20 6 9 17l-5-5" />
                          </svg>
                        )}
                        <span>{isLearned ? 'Learned' : 'In progress'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => remove(word.id)}
                        aria-label={`Delete ${word.word}`}
                        className="rounded-full p-1.5 text-dim/70 transition hover:bg-tinted hover:text-red-300"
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
                    </div>
                  </div>

                  {word.translation && (
                    <p className="text-[15px] font-semibold leading-[20px] text-ink">
                      {word.translation}
                    </p>
                  )}

                  {word.definition && !word.context && (
                    <p className="text-[12px] leading-[17px] text-dim">{word.definition}</p>
                  )}

                  {word.context && (
                    <div className="flex flex-col rounded-[9px] bg-sheet px-[9px] py-[8px]">
                      <p className="text-[13px] font-normal leading-[18px] text-ink">
                        “{highlightWordInContext(word.context, word.word)}”
                      </p>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-0.5">
                    <span className="truncate text-[11px] font-semibold leading-[15px] text-dim">
                      {sourceTitle}
                    </span>
                    <span className="shrink-0 text-[11px] font-normal leading-[15px] text-dim">
                      {dateLabel}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
