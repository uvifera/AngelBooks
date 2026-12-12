import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { deleteFlashcard, getFlashcards, saveFlashcard, uid } from '../data/db';
import type { Flashcard } from '../types';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read image.'));
    reader.readAsDataURL(file);
  });
}

export function FlashcardsView() {
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [showComposer, setShowComposer] = useState(false);

  const [word, setWord] = useState('');
  const [example, setExample] = useState('');
  const [image, setImage] = useState<string | undefined>();
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    const next = await getFlashcards();
    setCards(next);
    setIndex((prev) => (next.length === 0 ? 0 : Math.min(prev, next.length - 1)));
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const handleImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImage(await fileToBase64(file));
    event.target.value = '';
  };

  const save = async () => {
    const clean = word.trim();
    if (!clean) return;

    await saveFlashcard({
      id: uid(),
      word: clean,
      imageBase64: image,
      example: example.trim() || undefined,
      createdAt: Date.now(),
    });

    setWord('');
    setExample('');
    setImage(undefined);
    setShowComposer(false);
    setRevealed(false);
    await load();
    setIndex(0);
  };

  const removeCurrent = async (id: string) => {
    await deleteFlashcard(id);
    setRevealed(false);
    await load();
  };

  const currentCard = cards[index];
  const deckCountFormatted = `${String(cards.length).padStart(2, '0')} ${
    cards.length === 1 ? 'CARD IN DECK' : 'CARDS IN DECK'
  }`;

  const goPrev = () => {
    if (cards.length === 0) return;
    setRevealed(false);
    setIndex((prev) => (prev - 1 + cards.length) % cards.length);
  };

  const goNext = () => {
    if (cards.length === 0) return;
    setRevealed(false);
    setIndex((prev) => (prev + 1) % cards.length);
  };

  return (
    <div className="flex flex-col pt-[max(0.75rem,env(safe-area-inset-top))]">
      {/* Header */}
      <header className="flex flex-col items-start gap-[3px] px-5 pb-2 pt-[10px]">
        <h1 className="font-display text-[38px] font-normal leading-[46px] text-ink sm:text-[44px] sm:leading-[52px]">
          I’m lesbian
        </h1>
        <p className="text-[13px] font-normal leading-[19px] text-dim">
          иврцрмиаиолам чо я тут понаписала
        </p>
      </header>

      <div className="flex flex-col gap-[14px] px-5 pb-6 pt-[9px]">
        {/* Deck count + Add word button */}
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold uppercase leading-[14px] tracking-[1.15px] text-accent">
            {deckCountFormatted}
          </span>
          <button
            type="button"
            onClick={() => setShowComposer((prev) => !prev)}
            className="flex items-center justify-center gap-[6px] rounded-[30px] bg-tinted px-[14px] py-[12px] text-[13px] font-semibold leading-[16px] text-accent transition active:scale-95"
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
            <span>{showComposer ? 'Close' : 'Add word'}</span>
          </button>
        </div>

        {/* Add flashcard sheet */}
        {showComposer && (
          <section className="flex flex-col gap-3 rounded-[23px] bg-sheet p-[18px] shadow-sheet outline outline-1 -outline-offset-1 outline-line-strong">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-[1.3px] text-accent">
                NEW FLASHCARD
              </span>
            </div>
            <input
              value={word}
              onChange={(event) => setWord(event.target.value)}
              placeholder="English word (e.g. lantern)"
              className="w-full rounded-[12px] bg-tinted px-4 py-3 text-[16px] text-ink outline-none placeholder:text-dim/60 focus:ring-1 focus:ring-accent"
            />
            <input
              value={example}
              onChange={(event) => setExample(event.target.value)}
              placeholder="Example sentence (optional)"
              className="w-full rounded-[12px] bg-tinted px-4 py-3 text-[16px] text-ink outline-none placeholder:text-dim/60 focus:ring-1 focus:ring-accent"
            />

            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImage}
            />

            {image ? (
              <div className="relative overflow-hidden rounded-[14px] bg-card">
                <img src={image} alt="Preview" className="max-h-48 w-full object-contain" />
                <button
                  type="button"
                  onClick={() => setImage(undefined)}
                  className="absolute right-2 top-2 rounded-full bg-black/70 px-2.5 py-1 text-xs text-white"
                >
                  Remove
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex items-center justify-center gap-2 rounded-[12px] border border-dashed border-line-strong bg-tinted/60 py-3.5 text-xs font-semibold text-accent transition hover:bg-tinted"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="3" y="5" width="18" height="14" rx="3" />
                  <path d="m8 15 3-3 2 2 3-4 2 5" />
                  <circle cx="8.5" cy="9" r="1.2" />
                </svg>
                <span>Choose photo from gallery</span>
              </button>
            )}

            <button
              type="button"
              onClick={save}
              disabled={!word.trim()}
              className="flex h-[44px] w-full items-center justify-center rounded-[12px] bg-action text-[14px] font-bold text-action-ink transition active:scale-[0.99] disabled:opacity-50"
            >
              Save flashcard
            </button>
          </section>
        )}

        {/* Stacked study deck */}
        {!currentCard ? (
          <div className="flex flex-col gap-[8px]">
            <div className="relative h-[405px] w-full">
              <div className="absolute inset-x-[14px] top-[32px] h-[371px] rounded-[24px] bg-study/55" />
              <div className="absolute inset-x-[7px] top-[16px] h-[377px] rounded-[24px] bg-study/80" />
              <button
                type="button"
                onClick={() => setShowComposer(true)}
                className="relative flex h-[384px] w-full flex-col items-center justify-center gap-3 rounded-[24px] bg-study px-6 text-center outline outline-1 -outline-offset-1 outline-line-strong"
              >
                <span className="font-display text-[36px] leading-[44px] text-ink">
                  No cards yet
                </span>
                <span className="text-xs text-dim">
                  Tap “Add word” above to pair an English word with a photo from your library.
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-[8px]">
            <div className="relative h-[405px] w-full">
              <div className="absolute inset-x-[14px] top-[32px] h-[371px] rounded-[24px] bg-study/55" />
              <div className="absolute inset-x-[7px] top-[16px] h-[377px] rounded-[24px] bg-study/80" />

              <div
                role="button"
                tabIndex={0}
                onClick={() => setRevealed((prev) => !prev)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setRevealed((prev) => !prev);
                  }
                }}
                className="relative flex h-[384px] w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[24px] bg-study px-6 text-center outline outline-1 -outline-offset-1 outline-line-strong transition"
              >
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    removeCurrent(currentCard.id);
                  }}
                  aria-label="Delete flashcard"
                  className="absolute right-3.5 top-3.5 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-black/35 text-dim transition hover:bg-black/60 hover:text-red-300"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>

                {revealed ? (
                  currentCard.imageBase64 ? (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-3 py-4">
                      <img
                        src={currentCard.imageBase64}
                        alt={currentCard.word}
                        className="max-h-[270px] w-full rounded-[16px] object-contain"
                      />
                      <span className="font-display text-[26px] leading-[32px] text-ink">
                        {currentCard.word}
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2">
                      <span className="font-display text-[34px] text-ink">{currentCard.word}</span>
                      {currentCard.example ? (
                        <p className="max-w-xs text-sm italic text-dim">“{currentCard.example}”</p>
                      ) : (
                        <p className="text-xs text-dim">No photo attached to this card.</p>
                      )}
                    </div>
                  )
                ) : (
                  <div className="flex flex-col items-center gap-3">
                    <span className="break-words font-display text-[52px] font-normal leading-[64px] text-ink sm:text-[58px] sm:leading-[70px]">
                      {currentCard.word}
                    </span>
                    {currentCard.example && (
                      <p className="line-clamp-2 max-w-xs text-xs text-dim">
                        {currentCard.example}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Tap to reveal photo button */}
            <button
              type="button"
              onClick={() => setRevealed((prev) => !prev)}
              className="flex min-h-[44px] items-center justify-center gap-[8px] text-[13px] font-semibold leading-[19px] text-accent"
            >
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
                <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
              <span>{revealed ? 'Tap to show word' : 'Tap to reveal photo'}</span>
            </button>

            {/* Prev / counter / Next */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={goPrev}
                aria-label="Previous card"
                className="flex h-[45px] w-[45px] items-center justify-center rounded-[15px] bg-card text-accent outline outline-1 -outline-offset-1 outline-line transition active:scale-95"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>

              <span className="text-[13px] font-bold leading-[19px] tracking-[1.10px] text-accent">
                {String(index + 1).padStart(2, '0')} / {String(cards.length).padStart(2, '0')}
              </span>

              <button
                type="button"
                onClick={goNext}
                aria-label="Next card"
                className="flex h-[45px] w-[45px] items-center justify-center rounded-[15px] bg-card text-accent outline outline-1 -outline-offset-1 outline-line transition active:scale-95"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m9 6 6 6-6 6" />
                </svg>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
