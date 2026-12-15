import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  addBookReadingTime,
  formatReadingTime,
  getBook,
  getKnownWords,
  getWords,
  registerReading,
  saveQuote,
  saveWord,
  uid,
  updateBookProgress,
} from '../data/db';
import { lookupDictionary, translateText } from '../services/translation';
import { speak } from '../services/tts';
import type { Book, DictionaryWord, ReaderThemeId } from '../types';
import { renderUnderlinedText } from '../utils/underline';
import {
  figmaThemeOrder,
  readerThemes,
  sliderForTheme,
  themeForSlider,
} from '../utils/theme';
import { loadSettings } from '../utils/settings';
import { useTheme } from '../context/ThemeContext';
import { TabBar, type TabId } from '../components/TabBar';

interface ReaderViewProps {
  bookId: string;
  onBack: () => void;
  activeTab?: TabId;
  onSelectTab?: (tab: TabId) => void;
}

interface PopupData {
  loading: boolean;
  translation?: string;
  sentenceTranslation?: string;
  ipa?: string;
  definition?: string;
  provider?: string;
  error?: string;
  added?: boolean;
}

/** Long paragraphs/sentences are allowed; the popup scrolls internally. */
const MAX_SELECTION = 1500;

const TEXT_SIZE_PRESETS = [
  { id: 'small', label: 'Small', size: 17, previewSize: 16 },
  { id: 'default', label: 'Default', size: 21, previewSize: 21 },
  { id: 'large', label: 'Large', size: 26, previewSize: 26 },
] as const;

export function ReaderView({
  bookId,
  onBack,
  activeTab = 'home',
  onSelectTab,
}: ReaderViewProps) {
  const [book, setBook] = useState<Book | null>(null);
  const [knownWords, setKnownWords] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [scrollPercent, setScrollPercent] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);

  const { themeId, theme, setThemeId, setFontSize, fontSize } = useTheme();
  const [showAppearance, setShowAppearance] = useState(false);

  const [popupText, setPopupText] = useState<string | null>(null);
  const [popupSentence, setPopupSentence] = useState<string>('');
  const [popupData, setPopupData] = useState<PopupData>({ loading: false });
  const [quoteSaved, setQuoteSaved] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const openedForSelection = useRef('');

  // Load book + known dictionary words.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const [nextBook, words] = await Promise.all([getBook(bookId), getKnownWords()]);
        if (cancelled) return;
        if (!nextBook) {
          setError('This book could not be found.');
          return;
        }
        setBook(nextBook);
        setScrollPercent(nextBook.progressPercentage);
        setCurrentPage(Math.max(1, nextBook.pageIndex || 1));
        setKnownWords(Array.from(words));
      } catch {
        if (!cancelled) setError('Could not load this book.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [bookId]);

  // Restore the previous scroll position once the content is painted.
  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !book) return;

    const frame = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const max = container.scrollHeight - container.clientHeight;
        container.scrollTop = book.progressPercentage * Math.max(max, 0);
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [book?.id]);

  // Persist progress on scroll (debounced) as percentage + virtual page index.
  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !book) return;

    const wordCount = book.blocks.reduce(
      (total, block) => total + (block.text ? block.text.split(/\s+/).length : 0),
      0
    );
    const totalPages = Math.max(1, Math.ceil(wordCount / 300));
    let timer = 0;

    const onScroll = () => {
      const max = container.scrollHeight - container.clientHeight;
      const percentage = max > 0 ? Math.min(Math.max(container.scrollTop / max, 0), 1) : 0;
      const pageIdx = Math.max(1, Math.floor(percentage * totalPages) || 1);
      setScrollPercent(percentage);
      setCurrentPage(pageIdx);

      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        updateBookProgress(book.id, pageIdx, percentage).catch(() => {});
      }, 400);
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      window.clearTimeout(timer);
    };
  }, [book?.id]);

  // Track time spent reading this specific book (live in the header/footer).
  useEffect(() => {
    let last = Date.now();
    let alive = true;

    const flush = (force = false) => {
      const now = Date.now();
      const delta = Math.round((now - last) / 1000);
      last = now;
      if (delta < 1) return;
      // Do not count time while the app is in the background.
      if (document.visibilityState !== 'visible' && !force) return;

      registerReading(delta).catch(() => {});
      addBookReadingTime(bookId, delta)
        .then((total) => {
          if (alive) {
            setBook((previous) =>
              previous ? { ...previous, readingSeconds: total } : previous
            );
          }
        })
        .catch(() => {});
    };

    const interval = window.setInterval(() => flush(), 5_000);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush(true);
      else last = Date.now();
    };

    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      flush(true);
      alive = false;
    };
  }, [bookId]);

  const openPopup = useCallback(async (text: string, contextSentence?: string) => {
    const clean = text.trim();
    if (!clean || clean.length > MAX_SELECTION) return;

    const cleanSentence = (contextSentence ?? clean).trim().slice(0, MAX_SELECTION);
    setPopupText(clean);
    setPopupSentence(cleanSentence);
    setPopupData({ loading: true, added: false });
    setQuoteSaved(false);

    const settings = loadSettings();
    const translateOpts = {
      deeplKey: settings.deeplKey || undefined,
      yandexKey: settings.yandexKey || undefined,
      yandexFolderId: settings.yandexFolderId || undefined,
      proxyBase: settings.proxyBase || undefined,
    };

    try {
      const needSentence = cleanSentence.length > clean.length + 3;

      const [wordRes, sentenceRes] = await Promise.all([
        translateText(clean, translateOpts),
        needSentence
          ? translateText(cleanSentence, translateOpts).catch(() => null)
          : Promise.resolve(null),
      ]);

      setPopupData({
        loading: false,
        translation: wordRes.text,
        sentenceTranslation: sentenceRes?.text,
        ipa: wordRes.ipa,
        definition: wordRes.definition,
        provider: wordRes.provider,
        added: false,
      });
    } catch (caught) {
      // Translation failed entirely — still show IPA/definition if available.
      const dictionary = await lookupDictionary(clean);
      setPopupData({
        loading: false,
        error: (caught as Error).message,
        ipa: dictionary.ipa,
        definition: dictionary.definition,
        added: false,
      });
    }
  }, []);

  // Native text selection (handles multi-word phrases like "set up").
  useEffect(() => {
    let timer = 0;

    const handleSelectionChange = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) return;

        const text = selection.toString().trim();
        const container = scrollRef.current;
        if (!container || !text || text.length > MAX_SELECTION) return;
        if (!selection.anchorNode || !container.contains(selection.anchorNode)) return;
        if (text === openedForSelection.current) return;

        openedForSelection.current = text;
        const blockText = selection.anchorNode.textContent ?? text;
        openPopup(text, extractSentence(blockText, text));
      }, 220);
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
      window.clearTimeout(timer);
    };
  }, [openPopup]);

  const handleSurfaceClick = (event: MouseEvent<HTMLDivElement>) => {
    const selection = window.getSelection();
    if (selection && selection.toString().trim().length > 0) return;

    const hit = wordAtPoint(event.clientX, event.clientY);
    if (hit) openPopup(hit.word, hit.sentence);
  };

  const handleAddWord = async () => {
    if (!popupText) return;

    const normalized = popupText.trim().toLowerCase();
    const existing = (await getWords()).find(
      (word) => word.word.trim().toLowerCase() === normalized
    );
    if (existing) {
      setPopupData((previous) => ({ ...previous, added: true }));
      return;
    }

    const entry: DictionaryWord = {
      id: uid(),
      word: popupText.trim(),
      ipa: popupData.ipa,
      definition: popupData.definition,
      translation: popupData.translation,
      context: popupSentence || popupText,
      status: 'in-progress',
      sourceBookId: book?.id,
      createdAt: Date.now(),
    };

    await saveWord(entry);
    const known = await getKnownWords();
    setKnownWords(Array.from(known));
    setPopupData((previous) => ({ ...previous, added: true }));
  };

  const handleAddQuote = async () => {
    if (!popupText || !book) return;
    const chapterNum = Math.max(1, Math.ceil(currentPage / 5));
    await saveQuote({
      id: uid(),
      text: popupSentence.trim() || popupText.trim(),
      bookTitle: book.title,
      chapter: `Chapter ${chapterNum}`,
      page: currentPage,
      createdAt: Date.now(),
    });
    setQuoteSaved(true);
  };

  const closePopup = () => {
    setPopupText(null);
    setQuoteSaved(false);
    openedForSelection.current = '';
    window.getSelection()?.removeAllRanges();
  };

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-dim">{error}</p>
        <button
          type="button"
          onClick={onBack}
          className="rounded-full bg-action px-5 py-2.5 text-sm font-bold text-action-ink"
        >
          Back to library
        </button>
      </div>
    );
  }

  if (!book) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" />
      </div>
    );
  }

  const percentDisplay = Math.round(scrollPercent * 100);
  const chapterNum = Math.max(1, Math.ceil(currentPage / 5));
  const readingTime = formatReadingTime(book.readingSeconds);

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-canvas text-ink transition-colors">
      {/* Top bar matching Figma */}
      <header className="z-20 flex shrink-0 flex-col bg-canvas/95 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur-md">
        <div className="flex items-center justify-between gap-2 px-4 py-[10px]">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[14px] bg-tinted text-accent transition active:scale-95"
          >
            <svg
              width="21"
              height="21"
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

          <div className="flex min-w-0 flex-1 flex-col items-center gap-[2px] px-2 text-center">
            <h1 className="w-full truncate font-display text-[18px] font-normal leading-[23px] text-ink">
              {book.title}
            </h1>
            <span className="w-full truncate text-[11px] font-semibold leading-[15px] text-dim">
              {book.author ? `${book.author} · ` : ''}
              {readingTime} read
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowAppearance((prev) => !prev)}
            aria-label="Reading appearance settings"
            className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[14px] bg-tinted text-accent transition active:scale-95"
          >
            <span className="font-display text-[17px] text-accent">Aa</span>
          </button>
        </div>
        <div className="h-px w-full bg-line" />
      </header>

      {/* Scrollable book text */}
      <div
        ref={scrollRef}
        onClick={handleSurfaceClick}
        className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-8 pt-[12px]"
      >
        {/* Chapter heading matching Figma */}
        <div className="mb-6 flex flex-col items-start gap-[4px]">
          <span className="text-[11px] font-bold uppercase leading-[16px] tracking-[1.40px] text-accent">
            {book.title.toUpperCase()}&nbsp;&nbsp;/&nbsp;&nbsp;
            {String(chapterNum).padStart(2, '0')}
          </span>
          <h2 className="font-display text-[32px] font-normal leading-[42px] text-ink sm:text-[38px] sm:leading-[50px]">
            Chapter {chapterNum}
          </h2>
        </div>

        <div className="flex flex-col gap-[22px]">
          {book.blocks.map((block, index) =>
            block.type === 'image' ? (
              <img
                key={index}
                src={block.image}
                alt=""
                className="my-2 w-full rounded-2xl object-contain"
                loading="lazy"
              />
            ) : (
              <p
                key={index}
                className="font-display font-normal leading-[1.6] text-ink"
                style={{ fontSize: `${fontSize}px` }}
              >
                {renderUnderlinedText(block.text ?? '', knownWords, {
                  accent: theme.accent,
                  onWordClick: (word, sentence) => {
                    openedForSelection.current = word;
                    openPopup(word, sentence);
                  },
                })}
              </p>
            )
          )}
        </div>
      </div>

      {/* Chapter / time / percentage status bar, sitting above the fixed TabBar */}
      <div className="z-20 shrink-0 bg-canvas/95 px-5 pb-[calc(72px+env(safe-area-inset-bottom))] pt-2 backdrop-blur-md">
        <div className="h-px w-full bg-line" />
        <div className="mt-[7px] flex items-center justify-between gap-2 text-[11px] font-semibold leading-[16px] text-dim">
          <span className="truncate">Chapter {chapterNum}</span>
          <span className="truncate text-accent">{readingTime} read</span>
          <span className="shrink-0">
            {currentPage} · {percentDisplay}%
          </span>
        </div>
      </div>

      {/* Persistent TabBar just like the Figma Reader screen */}
      <TabBar
        active={activeTab}
        onChange={(nextTab) => {
          if (onSelectTab) onSelectTab(nextTab);
          else onBack();
        }}
      />

      {/* WORD TRANSLATION sheet — always inside the viewport */}
      {popupText && (
        <div
          className="absolute inset-0 z-40 flex flex-col justify-end bg-black/45 px-3 pt-[calc(env(safe-area-inset-top)+64px)] backdrop-blur-[2px]"
          style={{ paddingBottom: 'calc(70px + env(safe-area-inset-bottom))' }}
          onClick={closePopup}
        >
          <div
            className="mx-auto flex max-h-full w-full max-w-[400px] flex-col overflow-hidden rounded-[23px] bg-sheet shadow-sheet outline outline-1 -outline-offset-1 outline-line-strong"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-[18px]">
              <div className="flex w-full items-center justify-between gap-2">
                <span className="truncate text-[11px] font-bold uppercase leading-[16px] tracking-[1.40px] text-accent">
                  WORD TRANSLATION
                </span>
                <div className="flex shrink-0 items-center gap-[6px]">
                  <button
                    type="button"
                    onClick={() => speak(popupText)}
                    aria-label="Speak word"
                    className="flex h-[38px] w-[38px] items-center justify-center rounded-[12px] bg-tinted text-accent transition active:scale-95"
                  >
                    <svg
                      width="19"
                      height="19"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={closePopup}
                    aria-label="Close translation sheet"
                    className="flex h-[38px] w-[38px] items-center justify-center rounded-[12px] bg-tinted text-accent transition active:scale-95"
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    >
                      <path d="M6 6l12 12M18 6 6 18" />
                    </svg>
                  </button>
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-baseline gap-x-[12px] gap-y-1">
                <span className="max-w-full break-words font-display text-[27px] font-normal leading-[34px] text-ink">
                  {popupText}
                </span>
                {popupData.ipa && (
                  <span className="text-[14px] font-normal leading-[20px] text-dim">
                    /{popupData.ipa.replace(/^\/+|\/+$/g, '')}/
                  </span>
                )}
              </div>

              {popupData.loading ? (
                <div className="flex items-center gap-2 py-3 text-sm text-dim">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" />
                  <span>Translating…</span>
                </div>
              ) : (
                <>
                  <p className="mt-2 max-h-[28dvh] overflow-y-auto break-words text-[19px] font-semibold leading-[26px] text-accent">
                    {popupData.translation ?? popupData.error ?? 'No translation available.'}
                  </p>

                  <div className="my-3 h-px w-full bg-line" />

                  <div className="flex w-full flex-col items-start gap-[4px]">
                    <span className="text-[11px] font-bold uppercase leading-[16px] tracking-[1.40px] text-dim">
                      FULL SENTENCE
                    </span>
                    <p className="max-h-[30dvh] w-full overflow-y-auto break-words text-[14px] font-normal leading-[21px] text-ink">
                      {popupData.sentenceTranslation ??
                        popupData.definition ??
                        popupData.translation ??
                        popupSentence}
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* Actions stay pinned at the bottom of the popup */}
            <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-line bg-sheet/95 p-3">
              <button
                type="button"
                onClick={handleAddWord}
                className="flex h-[46px] min-w-0 items-center justify-center gap-[6px] rounded-[12px] bg-action px-2 text-[13px] font-bold leading-[18px] text-action-ink transition active:scale-[0.99]"
              >
                {popupData.added ? (
                  <>
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="shrink-0"
                    >
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                    <span className="truncate">In dictionary</span>
                  </>
                ) : (
                  <>
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      className="shrink-0"
                    >
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                    <span className="truncate">Dictionary</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleAddQuote}
                className="flex h-[46px] min-w-0 items-center justify-center gap-[6px] rounded-[12px] bg-tinted px-2 text-[13px] font-bold leading-[18px] text-accent outline outline-1 -outline-offset-1 outline-line-strong transition active:scale-[0.99]"
              >
                {quoteSaved ? (
                  <>
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="shrink-0"
                    >
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                    <span className="truncate">Saved to quotes</span>
                  </>
                ) : (
                  <>
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="shrink-0"
                    >
                      <path d="M9 7H5v6h4v4H5" />
                      <path d="M19 7h-4v6h4v4h-4" />
                    </svg>
                    <span className="truncate">Quotes</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* READING SETTINGS / Appearance sheet matching Figma */}
      {showAppearance && (
        <div
          className="absolute inset-0 z-50 flex flex-col justify-end bg-black/45 px-3 pt-[calc(env(safe-area-inset-top)+64px)] backdrop-blur-[2px]"
          style={{ paddingBottom: 'calc(70px + env(safe-area-inset-bottom))' }}
          onClick={() => setShowAppearance(false)}
        >
          <div
            className="no-scrollbar mx-auto max-h-full w-full max-w-[400px] overflow-y-auto"
            onClick={(event) => event.stopPropagation()}
          >
            <AppearanceSheet
              fontSize={fontSize}
              onFontSizeChange={setFontSize}
              themeId={themeId}
              onThemeChange={setThemeId}
              onClose={() => setShowAppearance(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function AppearanceSheet({
  fontSize,
  onFontSizeChange,
  themeId,
  onThemeChange,
  onClose,
}: {
  fontSize: number;
  onFontSizeChange: (size: number) => void;
  themeId: ReaderThemeId;
  onThemeChange: (id: ReaderThemeId) => void;
  onClose?: () => void;
}) {
  const activePreset =
    TEXT_SIZE_PRESETS.reduce((closest, preset) =>
      Math.abs(preset.size - fontSize) < Math.abs(closest.size - fontSize) ? preset : closest
    ) ?? TEXT_SIZE_PRESETS[1];

  return (
    <div className="flex w-full flex-col items-start gap-[15px] rounded-[23px] bg-sheet p-[18px] shadow-sheet outline outline-1 -outline-offset-1 outline-line-strong">
      <div className="flex w-full items-center justify-between">
        <div className="flex flex-col items-start gap-[2px]">
          <span className="text-[10px] font-bold uppercase leading-[14px] tracking-[1.30px] text-accent">
            READING SETTINGS
          </span>
          <h3 className="font-display text-[28px] font-normal leading-[35px] text-ink">
            Appearance
          </h3>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close appearance settings"
            className="flex h-[40px] w-[40px] items-center justify-center rounded-[12px] bg-tinted text-accent transition active:scale-95"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        )}
      </div>

      {/* Text size */}
      <div className="flex w-full flex-col items-start gap-[8px]">
        <div className="flex w-full items-center justify-between">
          <span className="text-[13px] font-bold leading-[19px] text-ink">Text size</span>
          <span className="text-[12px] font-semibold leading-[18px] text-accent">
            {activePreset.label} ({fontSize}px)
          </span>
        </div>

        <div className="flex w-full items-start gap-[6px]">
          {TEXT_SIZE_PRESETS.map((preset) => {
            const isSelected = activePreset.id === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onFontSizeChange(preset.size)}
                className={`relative flex flex-1 flex-col items-center justify-center gap-[2px] rounded-[11px] px-[3px] py-[7px] transition ${
                  isSelected
                    ? 'bg-selected/70 outline outline-1 -outline-offset-1 outline-accent/60'
                    : 'bg-tinted'
                }`}
              >
                <span
                  className="font-display font-normal leading-[30px] text-ink"
                  style={{ fontSize: `${preset.previewSize}px` }}
                >
                  Aa
                </span>
                <span className="text-[11px] font-semibold leading-[15px] text-dim">
                  {preset.label}
                </span>
                {isSelected && (
                  <span className="absolute right-[7px] top-[6px] h-[5px] w-[5px] rounded-full bg-accent" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex w-full items-center gap-3 pt-1 text-xs">
          <span className="text-dim">A</span>
          <input
            type="range"
            min={14}
            max={34}
            step={1}
            value={fontSize}
            onChange={(event) => onFontSizeChange(Number(event.target.value))}
            className="flex-1"
            aria-label="Fine text size slider"
          />
          <span className="w-8 text-right text-ink">{fontSize}</span>
        </div>
      </div>

      {/* Theme color */}
      <div className="flex w-full flex-col items-start gap-[8px]">
        <div className="flex w-full items-center justify-between">
          <span className="text-[13px] font-bold leading-[19px] text-ink">Theme color</span>
          <span className="text-[12px] font-semibold leading-[18px] text-accent">
            {readerThemes[themeId].figmaLabel}
          </span>
        </div>

        <div className="flex w-full items-start gap-[6px]">
          {figmaThemeOrder.map((id) => {
            const item = readerThemes[id];
            const isSelected = id === themeId;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onThemeChange(id)}
                className={`relative flex flex-1 flex-col items-center justify-center gap-[7px] rounded-[11px] px-[6px] py-[8px] transition ${
                  isSelected
                    ? 'bg-selected/70 outline outline-1 -outline-offset-1 outline-accent/60'
                    : 'bg-tinted'
                }`}
              >
                <div className="flex h-[19px] w-full max-w-[86px] overflow-hidden rounded-[4px]">
                  {item.swatches.map((hex, idx) => (
                    <span key={idx} className="h-full flex-1" style={{ backgroundColor: hex }} />
                  ))}
                </div>
                <span className="text-[10px] font-bold leading-[15px] text-ink">
                  {item.figmaLabel}
                </span>
                {isSelected && (
                  <span className="absolute right-[7px] top-[6px] h-[5px] w-[5px] rounded-full bg-accent" />
                )}
              </button>
            );
          })}
        </div>

        {/* Theme slider (Warm Sunset → Rainbow → Dark Blue) */}
        <div className="flex w-full items-center gap-3 pt-1 text-xs">
          <span className="text-dim">Slider</span>
          <input
            type="range"
            min={0}
            max={2}
            step={1}
            value={sliderForTheme(themeId)}
            onChange={(event) => onThemeChange(themeForSlider(Number(event.target.value)))}
            className="flex-1"
            aria-label="Reader theme slider"
          />
          <span className="text-[11px] text-accent">{readerThemes[themeId].label}</span>
        </div>
      </div>

      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="flex h-[43px] w-full items-center justify-center rounded-[12px] bg-action text-[14px] font-bold leading-[19px] text-action-ink transition active:scale-[0.99]"
        >
          Done
        </button>
      )}
    </div>
  );
}

function extractSentence(fullText: string, word: string): string {
  const sentences = fullText
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const lower = word.toLowerCase();
  return sentences.find((s) => s.toLowerCase().includes(lower)) ?? fullText.slice(0, 400);
}

function wordAtPoint(x: number, y: number): { word: string; sentence: string } | null {
  const doc = document as Document & {
    caretRangeFromPoint?: (px: number, py: number) => Range | null;
    caretPositionFromPoint?: (px: number, py: number) => { offsetNode: Node; offset: number } | null;
  };

  let node: Node | null = null;
  let offset = 0;

  if (doc.caretRangeFromPoint) {
    const range = doc.caretRangeFromPoint(x, y);
    if (range) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  } else if (doc.caretPositionFromPoint) {
    const position = doc.caretPositionFromPoint(x, y);
    if (position) {
      node = position.offsetNode;
      offset = position.offset;
    }
  }

  if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  const text = node.textContent ?? '';
  if (!text) return null;

  const isWordChar = (character: string) => /[A-Za-z'’-]/.test(character);
  let start = Math.min(offset, text.length);
  let end = Math.min(offset, text.length);

  while (start > 0 && isWordChar(text[start - 1])) start -= 1;
  while (end < text.length && isWordChar(text[end])) end += 1;

  const word = text.slice(start, end).replace(/^['’-]+|['’-]+$/g, '');
  if (word.length < 2) return null;

  const parentText = node.parentElement?.textContent ?? text;
  return {
    word,
    sentence: extractSentence(parentText, word),
  };
}
