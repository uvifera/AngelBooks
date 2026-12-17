import { useEffect, useState } from 'react';
import { deleteQuote, getQuotes } from '../data/db';
import type { Quote } from '../types';

const CARD_VARIANTS = [
  {
    surface: 'bg-tinted',
    bar: 'bg-accent',
    accentText: 'text-accent',
  },
  {
    surface: 'bg-success-surface',
    bar: 'bg-success-text',
    accentText: 'text-success-text',
  },
  {
    surface: 'bg-warm-surface',
    bar: 'bg-warm',
    accentText: 'text-warm',
  },
];

export function QuotesView() {
  const [quotes, setQuotes] = useState<Quote[]>([]);

  const load = async () => setQuotes(await getQuotes());

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const remove = async (id: string) => {
    await deleteQuote(id);
    await load();
  };

  const countLabel = `${String(quotes.length).padStart(2, '0')} ${
    quotes.length === 1 ? 'SAVED HIGHLIGHT' : 'SAVED HIGHLIGHTS'
  }`;

  return (
    <div className="flex flex-col pt-[max(0.75rem,env(safe-area-inset-top))]">
      {/* Header */}
      <header className="flex flex-col items-start gap-[3px] px-5 pb-2 pt-[10px]">
        <h1 className="w-full font-display text-[38px] font-normal leading-[46px] text-ink sm:text-[44px] sm:leading-[52px]">
          Smut collection
        </h1>
        <p className="max-w-[280px] text-[13px] font-normal leading-[19px] text-dim">
          yippie! yahoo! whoopee!! woo! yay!
        </p>
      </header>

      <div className="flex flex-col gap-[14px] px-5 pb-6 pt-[9px]">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold uppercase leading-[14px] tracking-[1.15px] text-accent">
            {countLabel}
          </span>
          <span className="text-[11px] font-medium leading-[16px] text-dim">
            Select text in the reader
          </span>
        </div>

        {/* Saved highlight cards */}
        {quotes.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-[19px] bg-tinted px-6 py-12 text-center">
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-accent/80"
            >
              <path d="M9 7H5v6h4v4H5" />
              <path d="M19 7h-4v6h4v4h-4" />
            </svg>
            <p className="font-display text-xl text-ink">No saved highlights yet</p>
            <p className="max-w-[260px] text-xs leading-[18px] text-dim">
              Long-press a passage while reading, then tap “Quotes” to save it. Double-tap a word for its translation.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-[14px]">
            {quotes.map((quote, idx) => {
              const variant = CARD_VARIANTS[idx % CARD_VARIANTS.length];
              const metaParts = [
                quote.chapter,
                quote.page !== undefined ? `p. ${quote.page}` : undefined,
              ].filter(Boolean);

              return (
                <article
                  key={quote.id}
                  className={`flex flex-col gap-[12px] rounded-[19px] px-[18px] py-[19px] ${variant.surface}`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-[6px]">
                      <div className={`h-[3px] w-[15px] rounded-[2px] ${variant.bar}`} />
                      <span
                        className={`text-[10px] font-bold uppercase leading-[14px] tracking-[1.15px] ${variant.accentText}`}
                      >
                        {String(idx + 1).padStart(2, '0')}&nbsp;&nbsp;/&nbsp;&nbsp;HIGHLIGHT
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => remove(quote.id)}
                      aria-label="Delete quote"
                      className="rounded-full p-1 text-dim/70 transition hover:bg-black/20 hover:text-red-300"
                    >
                      <svg
                        width="15"
                        height="15"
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

                  <div className="flex items-start gap-[7px]">
                    <span
                      className={`font-display text-[35px] font-normal leading-[34px] ${variant.accentText}`}
                    >
                      “
                    </span>
                    <p className="min-w-0 flex-1 break-words font-display text-[21px] italic font-normal leading-[28px] text-ink">
                      {quote.text}
                    </p>
                  </div>

                  <div className={`h-px w-full opacity-20 ${variant.bar}`} />

                  <div className="flex flex-col items-start gap-[2px]">
                    <span className="text-[13px] font-semibold leading-[18px] text-ink">
                      {quote.bookTitle}
                    </span>
                    {metaParts.length > 0 && (
                      <span className="text-[12px] font-normal leading-[16px] text-dim">
                        {metaParts.join('  ·  ')}
                      </span>
                    )}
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
