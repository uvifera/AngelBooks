import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addBookReadingTime,
  formatReadingTime,
  getBook,
  getWords,
  registerReading,
  saveQuote,
  saveWord,
  uid,
  updateBookProgress,
} from '../data/db';
import {
  lookupDictionary,
  translateText,
  type DictionaryTranslationGroup,
} from '../services/translation';
import { speak } from '../services/tts';
import type { Book, DictionaryWord, ReaderThemeId, TocEntry } from '../types';
import { normalizeBookContent } from '../utils/bookContent';
import { renderUnderlinedText } from '../utils/underline';
import { extractSentenceAtOffset } from '../utils/sentences';
import {
  findDictionaryWordForForm,
  generateWordForms,
} from '../utils/wordForms';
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
  sentenceLoading?: boolean;
  ipa?: string;
  definition?: string;
  lemma?: string;
  dictionaryTranslations?: DictionaryTranslationGroup[];
  provider?: string;
  error?: string;
  added?: boolean;
}

interface SelectionDraft {
  text: string;
  context: string;
}

/** Long paragraphs/sentences are allowed; the popup scrolls internally. */
const MAX_SELECTION = 1500;
const LONG_PRESS_MS = 480;
const DOUBLE_TAP_MS = 360;
const SELECTION_SETTLE_MS = 380;
const WORDS_PER_PAGE = 300;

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
  const [dictionaryWords, setDictionaryWords] = useState<DictionaryWord[]>([]);
  const [quickTranslation, setQuickTranslation] = useState<{
    word: string;
    translation: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scrollPercent, setScrollPercent] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);

  const { themeId, theme, setThemeId, setFontSize, fontSize } = useTheme();
  const [showAppearance, setShowAppearance] = useState(false);
  const [showToc, setShowToc] = useState(false);
  const [activeTocIndex, setActiveTocIndex] = useState(0);

  const [popupText, setPopupText] = useState<string | null>(null);
  const [popupSentence, setPopupSentence] = useState<string>('');
  const [popupQuoteText, setPopupQuoteText] = useState<string>('');
  const [popupData, setPopupData] = useState<PopupData>({ loading: false });
  const [quoteSaved, setQuoteSaved] = useState(false);
  const [dictionaryDraft, setDictionaryDraft] = useState('');

  const [selectionDraft, setSelectionDraft] = useState<SelectionDraft | null>(null);
  const [selectionQuoteSaved, setSelectionQuoteSaved] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const selectionBarRef = useRef<HTMLDivElement>(null);
  const selectionDraftRef = useRef<SelectionDraft | null>(null);
  const dictionaryWordsRef = useRef<DictionaryWord[]>([]);
  const dictionaryDraftTouchedRef = useRef(false);
  const quickTimerRef = useRef(0);
  const quickSuppressUntilRef = useRef(0);
  const popupRequestRef = useRef(0);
  const popupOpenedAtRef = useRef(0);
  const pointerDownRef = useRef(false);
  const longPressRef = useRef({
    timer: 0,
    startX: 0,
    startY: 0,
    active: false,
  });
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastTapRef = useRef({ time: 0, x: 0, y: 0 });
  const lastClickRef = useRef({ time: 0, x: 0, y: 0 });
  const ignoreDblClickUntilRef = useRef(0);

  const content = useMemo(
    () =>
      book
        ? normalizeBookContent(book)
        : { blocks: [], toc: [], hasHeadings: false },
    [book?.id, book?.blocks, book?.toc]
  );

  const savedWordByForm = useMemo(() => {
    const map = new Map<string, DictionaryWord>();
    for (const entry of dictionaryWords) {
      for (const form of generateWordForms(entry.word)) {
        const key = form.trim().toLowerCase();
        if (key && !map.has(key)) map.set(key, entry);
      }
    }
    return map;
  }, [dictionaryWords]);

  const knownWords = useMemo(() => Array.from(savedWordByForm.keys()), [savedWordByForm]);

  const dictionaryByWord = useMemo(() => {
    const map = new Map<string, DictionaryWord>();
    for (const word of dictionaryWords) {
      map.set(word.word.trim().toLowerCase(), word);
    }
    return map;
  }, [dictionaryWords]);

  const blockStartPages = useMemo(() => {
    const wordCount = (text?: string) =>
      text ? text.split(/\s+/).filter(Boolean).length : 0;
    const totalWords = content.blocks.reduce(
      (total, block) => total + wordCount(block.text),
      0
    );
    const totalPages = Math.max(1, Math.ceil(totalWords / WORDS_PER_PAGE));
    const pages: number[] = [];
    let wordsBefore = 0;
    content.blocks.forEach((block, index) => {
      pages[index] = Math.min(
        totalPages,
        Math.max(1, Math.floor(wordsBefore / WORDS_PER_PAGE) + 1)
      );
      wordsBefore += wordCount(block.text);
    });
    return pages;
  }, [content.blocks]);

  useEffect(() => {
    return () => window.clearTimeout(quickTimerRef.current);
  }, []);

  const activeTocEntry =
    content.toc.length > 0
      ? content.toc[Math.min(activeTocIndex, content.toc.length - 1)]
      : undefined;
  const fallbackChapterNum = Math.max(1, Math.ceil(currentPage / 5));
  const chapterLabel = activeTocEntry?.title ?? `Chapter ${fallbackChapterNum}`;
  const chapterOrdinal =
    content.toc.length > 0
      ? Math.min(activeTocIndex, content.toc.length - 1) + 1
      : fallbackChapterNum;

  const updateSelectionDraft = useCallback((next: SelectionDraft | null) => {
    const previous = selectionDraftRef.current;
    if (
      (previous === null && next === null) ||
      (previous && next && previous.text === next.text && previous.context === next.context)
    ) {
      return;
    }
    selectionDraftRef.current = next;
    setSelectionDraft(next);
    setSelectionQuoteSaved(false);
  }, []);

  const captureSelection = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return null;
    const next = getSelectionInfo(container);
    updateSelectionDraft(next);
    return next;
  }, [updateSelectionDraft]);

  // Load book + known dictionary words.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const [nextBook, words] = await Promise.all([getBook(bookId), getWords()]);
        if (cancelled) return;
        if (!nextBook) {
          setError('This book could not be found.');
          return;
        }
        setBook(nextBook);
        setScrollPercent(nextBook.progressPercentage);
        setCurrentPage(Math.max(1, nextBook.pageIndex || 1));
        setActiveTocIndex(0);
        dictionaryWordsRef.current = words;
        setDictionaryWords(words);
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
    const totalPages = Math.max(1, Math.ceil(wordCount / WORDS_PER_PAGE));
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

  // Track the chapter currently at the top of the viewport for the TOC/status bar.
  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !book || content.toc.length === 0) return;

    let frame = 0;
    const updateActive = () => {
      frame = 0;
      const containerTop = container.getBoundingClientRect().top;
      const atBottom =
        container.scrollTop + container.clientHeight >= container.scrollHeight - 4;
      let next = 0;
      if (atBottom) {
        next = content.toc.length - 1;
      } else {
        for (let i = 0; i < content.toc.length; i += 1) {
          const element = container.querySelector<HTMLElement>(
            `[data-block-index="${content.toc[i].blockIndex}"]`
          );
          if (!element) continue;
          if (element.getBoundingClientRect().top - containerTop <= 96) next = i;
          else break;
        }
      }
      setActiveTocIndex((previous) => (previous === next ? previous : next));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(updateActive);
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    updateActive();
    return () => {
      container.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [book?.id, content.toc, fontSize]);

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

  const openPopup = useCallback(
    async (text: string, contextSentence?: string, quoteText?: string) => {
      const clean = text.trim();
      if (!clean || clean.length > MAX_SELECTION) return;

      const cleanSentence = (contextSentence ?? clean).trim().slice(0, MAX_SELECTION);
      const cleanQuote = (quoteText ?? cleanSentence).trim();
      const isSingleWord = !/\s/.test(clean);
      const needSentence =
        cleanSentence.replace(/\s+/g, ' ').trim().toLowerCase() !==
        clean.replace(/\s+/g, ' ').trim().toLowerCase();
      popupOpenedAtRef.current = Date.now();
      quickSuppressUntilRef.current = Date.now() + 600;
      setQuickTranslation(null);
      const requestId = ++popupRequestRef.current;

      const saved = findDictionaryWordForForm(dictionaryWordsRef.current, clean);
      setDictionaryDraft(saved?.translation ?? '');
      dictionaryDraftTouchedRef.current = Boolean(saved?.translation);

      // Clear any native word selection (iOS may apply its own double-tap
      // selection a moment after the press, which looks like the sheet flickers).
      const clearSelection = () => window.getSelection()?.removeAllRanges();
      clearSelection();
      updateSelectionDraft(null);
      requestAnimationFrame(clearSelection);
      window.setTimeout(clearSelection, 180);

      setPopupText(clean);
      setPopupSentence(cleanSentence);
      setPopupQuoteText(cleanQuote);
      setPopupData({
        loading: true,
        added: false,
        sentenceLoading: needSentence,
      });
      setQuoteSaved(false);

      const settings = loadSettings();
      const translateOpts = {
        deeplKey: settings.deeplKey || undefined,
        yandexKey: settings.yandexKey || undefined,
        yandexFolderId: settings.yandexFolderId || undefined,
        proxyBase: settings.proxyBase || undefined,
      };

      // Extras (IPA/definition, full sentence translation) load independently
      // so the word translation appears as soon as it is ready.
      const dictionaryPromise: Promise<{ ipa?: string; definition?: string }> = isSingleWord
        ? lookupDictionary(clean)
        : Promise.resolve({});
      const sentencePromise = needSentence
        ? translateText(cleanSentence, translateOpts)
        : null;

      const applyDictionaryExtras = () => {
        dictionaryPromise
          .then((dictionary) => {
            if (requestId !== popupRequestRef.current) return;
            if (!dictionary.ipa && !dictionary.definition) return;
            setPopupData((previous) => ({
              ...previous,
              ipa: previous.ipa ?? dictionary.ipa,
              definition: previous.definition ?? dictionary.definition,
            }));
          })
          .catch(() => {});
      };

      const applySentenceTranslation = () => {
        if (!sentencePromise) return;
        sentencePromise
          .then((sentenceRes) => {
            if (requestId !== popupRequestRef.current) return;
            setPopupData((previous) => ({
              ...previous,
              sentenceTranslation: sentenceRes.text,
              sentenceLoading: false,
            }));
          })
          .catch(() => {
            if (requestId !== popupRequestRef.current) return;
            setPopupData((previous) => ({
              ...previous,
              sentenceLoading: false,
            }));
          });
      };

      applyDictionaryExtras();
      applySentenceTranslation();

      try {
        const wordRes = await translateText(clean, translateOpts);
        if (requestId !== popupRequestRef.current) return;

        if (!dictionaryDraftTouchedRef.current && wordRes.text) {
          setDictionaryDraft(wordRes.text);
        }

        setPopupData((previous) => ({
          ...previous,
          loading: false,
          error: undefined,
          translation: wordRes.text,
          ipa: wordRes.ipa ?? previous.ipa,
          definition: wordRes.definition ?? previous.definition,
          lemma: wordRes.lemma,
          dictionaryTranslations: wordRes.dictionaryTranslations,
          provider: wordRes.provider,
          added: false,
        }));
      } catch (caught) {
        // Word not found in the static dictionaries — show that right away.
        if (requestId !== popupRequestRef.current) return;
        setPopupData((previous) => ({
          ...previous,
          loading: false,
          translation: undefined,
          error: (caught as Error).message,
          added: false,
        }));
      }
    },
    [updateSelectionDraft]
  );

  // Double-click / double-tap a word for translation. Long-press selects a
  // passage for a quote (and offers translation) without auto-opening the sheet.
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;

    let selectionTimer = 0;

    const detachPointerListeners = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };

    const clearLongPressTimer = () => {
      if (longPressRef.current.timer) {
        window.clearTimeout(longPressRef.current.timer);
        longPressRef.current.timer = 0;
      }
    };

    const scheduleSelectionCapture = (delay: number) => {
      window.clearTimeout(selectionTimer);
      selectionTimer = window.setTimeout(() => {
        if (pointerDownRef.current || longPressRef.current.active) return;
        captureSelection();
      }, delay);
    };

    const handleSelectionChange = () => {
      const selection = window.getSelection();
      const hasText =
        !!selection &&
        selection.rangeCount > 0 &&
        !selection.isCollapsed &&
        selection.toString().trim().length > 0;

      if (!hasText) {
        window.clearTimeout(selectionTimer);
        updateSelectionDraft(null);
        return;
      }

      if (pointerDownRef.current || longPressRef.current.active) return;
      scheduleSelectionCapture(SELECTION_SETTLE_MS);
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') {
        const start = touchStartRef.current;
        if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) {
          // A drag/scroll — this press must not count as a tap for double-tap detection.
          touchStartRef.current = null;
          lastTapRef.current = { time: 0, x: 0, y: 0 };
          quickSuppressUntilRef.current = Date.now() + 400;
        }
        return;
      }

      if (!pointerDownRef.current) return;
      const longPress = longPressRef.current;

      if (
        Math.hypot(event.clientX - longPress.startX, event.clientY - longPress.startY) > 8
      ) {
        lastClickRef.current = { time: 0, x: 0, y: 0 };
      }

      if (!longPress.active) {
        if (
          longPress.timer &&
          Math.hypot(event.clientX - longPress.startX, event.clientY - longPress.startY) > 8
        ) {
          clearLongPressTimer();
          quickSuppressUntilRef.current = Date.now() + 400;
        }
        return;
      }

      quickSuppressUntilRef.current = Date.now() + 400;
      const caret = caretAtPoint(event.clientX, event.clientY);
      if (caret && container.contains(caret.node)) {
        const selection = window.getSelection();
        if (selection && selection.rangeCount > 0) {
          try {
            selection.extend(caret.node, caret.offset);
          } catch {
            // Ignore ranges that cross non-text nodes.
          }
        }
      }
      event.preventDefault();
    };

    const handlePointerCancel = () => {
      clearLongPressTimer();
      longPressRef.current.active = false;
      pointerDownRef.current = false;
      touchStartRef.current = null;
      detachPointerListeners();

      const selection = window.getSelection();
      if (
        selection &&
        selection.rangeCount > 0 &&
        !selection.isCollapsed &&
        selection.toString().trim().length > 0
      ) {
        scheduleSelectionCapture(260);
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      const now = Date.now();

      if (event.pointerType !== 'mouse') {
        const start = touchStartRef.current;
        touchStartRef.current = null;
        pointerDownRef.current = false;
        detachPointerListeners();

        // Refresh the tap timestamp on release: the double-tap window is then
        // measured from the end of the first tap, exactly like a native double
        // tap. If iOS cancels pointerup, the press timestamp recorded in
        // pointerdown is still used as a fallback.
        if (start) {
          const elapsed = now - start.time;
          const distance = Math.hypot(event.clientX - start.x, event.clientY - start.y);
          if (elapsed < 320 && distance < 12) {
            lastTapRef.current = { time: now, x: event.clientX, y: event.clientY };
          }
        }

        const selection = window.getSelection();
        if (
          selection &&
          selection.rangeCount > 0 &&
          !selection.isCollapsed &&
          selection.toString().trim().length > 0
        ) {
          scheduleSelectionCapture(80);
        }
        return;
      }

      const wasLongPress = longPressRef.current.active;
      const start = longPressRef.current;
      clearLongPressTimer();
      longPressRef.current.active = false;
      pointerDownRef.current = false;
      detachPointerListeners();

      if (wasLongPress) {
        scheduleSelectionCapture(0);
        return;
      }

      if (Math.hypot(event.clientX - start.startX, event.clientY - start.startY) < 8) {
        lastClickRef.current = { time: now, x: event.clientX, y: event.clientY };
      }

      const selection = window.getSelection();
      const hasSelection =
        !!selection &&
        selection.rangeCount > 0 &&
        !selection.isCollapsed &&
        selection.toString().trim().length > 0;

      if (hasSelection) {
        scheduleSelectionCapture(150);
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      const target = event.target as Node | null;
      if (!target || !container.contains(target)) return;

      const now = Date.now();
      const isMouse = event.pointerType === 'mouse';
      const last = isMouse ? lastClickRef.current : lastTapRef.current;
      const maxDistance = isMouse ? 12 : 36;

      // Open the translation sheet on the second press itself, without waiting
      // for the finger/button to be released again.
      if (
        last.time > 0 &&
        now - last.time < DOUBLE_TAP_MS &&
        Math.hypot(event.clientX - last.x, event.clientY - last.y) < maxDistance
      ) {
        const hit = wordRangeAtPoint(event.clientX, event.clientY);
        if (hit && container.contains(hit.range.startContainer)) {
          event.preventDefault();
          window.clearTimeout(selectionTimer);
          if (isMouse) lastClickRef.current = { time: 0, x: 0, y: 0 };
          else lastTapRef.current = { time: 0, x: 0, y: 0 };
          ignoreDblClickUntilRef.current = now + 600;
          openPopup(hit.word, hit.sentence, hit.sentence);
          return;
        }
      }

      // Remember this press right away so the next press can be recognised as a
      // double tap even when the browser cancels pointerup (iOS does this when
      // its own text-selection gesture takes over).
      if (isMouse) {
        lastClickRef.current = { time: now, x: event.clientX, y: event.clientY };
      } else {
        lastTapRef.current = { time: now, x: event.clientX, y: event.clientY };
      }

      window.clearTimeout(selectionTimer);
      pointerDownRef.current = true;
      detachPointerListeners();

      if (!isMouse) {
        touchStartRef.current = { x: event.clientX, y: event.clientY, time: now };
        window.addEventListener('pointermove', handlePointerMove, { passive: true });
        window.addEventListener('pointerup', handlePointerUp);
        window.addEventListener('pointercancel', handlePointerCancel);
        return;
      }

      longPressRef.current = {
        timer: window.setTimeout(() => {
          longPressRef.current.timer = 0;
          if (!pointerDownRef.current) return;
          const hit = wordRangeAtPoint(
            longPressRef.current.startX,
            longPressRef.current.startY
          );
          if (!hit || !container.contains(hit.range.startContainer)) return;
          const selection = window.getSelection();
          if (!selection) return;
          selection.removeAllRanges();
          selection.addRange(hit.range);
          longPressRef.current.active = true;
          ignoreDblClickUntilRef.current = Date.now() + 600;
          quickSuppressUntilRef.current = Date.now() + 600;
          lastClickRef.current = { time: 0, x: 0, y: 0 };
        }, LONG_PRESS_MS),
        startX: event.clientX,
        startY: event.clientY,
        active: false,
      };

      window.addEventListener('pointermove', handlePointerMove, { passive: false });
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointercancel', handlePointerCancel);
    };

    const handleDoubleClick = (event: MouseEvent) => {
      if (Date.now() < ignoreDblClickUntilRef.current) return;
      const hit = wordRangeAtPoint(event.clientX, event.clientY);
      if (!hit || !container.contains(hit.range.startContainer)) return;
      event.preventDefault();
      clearLongPressTimer();
      longPressRef.current.active = false;
      pointerDownRef.current = false;
      detachPointerListeners();
      window.clearTimeout(selectionTimer);
      openPopup(hit.word, hit.sentence, hit.sentence);
    };

    const handleScroll = () => {
      clearLongPressTimer();
      longPressRef.current.active = false;
      pointerDownRef.current = false;
      touchStartRef.current = null;
      detachPointerListeners();
    };

    const handleDocumentPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (container.contains(target)) return;
      if (selectionBarRef.current?.contains(target)) return;
      const selection = window.getSelection();
      if (selection && selection.rangeCount > 0) selection.removeAllRanges();
      updateSelectionDraft(null);
    };

    container.addEventListener('pointerdown', handlePointerDown);
    container.addEventListener('dblclick', handleDoubleClick);
    container.addEventListener('scroll', handleScroll, { passive: true });
    document.addEventListener('pointerdown', handleDocumentPointerDown);
    document.addEventListener('selectionchange', handleSelectionChange);

    return () => {
      window.clearTimeout(selectionTimer);
      clearLongPressTimer();
      detachPointerListeners();
      container.removeEventListener('pointerdown', handlePointerDown);
      container.removeEventListener('dblclick', handleDoubleClick);
      container.removeEventListener('scroll', handleScroll);
      document.removeEventListener('pointerdown', handleDocumentPointerDown);
      document.removeEventListener('selectionchange', handleSelectionChange);
    };
  }, [book?.id, captureSelection, openPopup, updateSelectionDraft]);

  const handleAddWord = async () => {
    if (!popupText) return;

    const existing = findDictionaryWordForForm(await getWords(), popupText);
    const editedTranslation =
      dictionaryDraft.trim() ||
      popupData.translation?.trim() ||
      existing?.translation?.trim() ||
      undefined;

    if (existing) {
      if ((existing.translation ?? '') !== (editedTranslation ?? '')) {
        await saveWord({ ...existing, translation: editedTranslation });
        const words = await getWords();
        dictionaryWordsRef.current = words;
        setDictionaryWords(words);
      }
      setPopupData((previous) => ({ ...previous, added: true }));
      return;
    }

    const entry: DictionaryWord = {
      id: uid(),
      word: popupData.lemma?.trim() || popupText.trim(),
      ipa: popupData.ipa,
      definition: popupData.definition,
      translation: editedTranslation,
      context: popupSentence || popupText,
      status: 'in-progress',
      sourceBookId: book?.id,
      createdAt: Date.now(),
    };

    await saveWord(entry);
    const words = await getWords();
    dictionaryWordsRef.current = words;
    setDictionaryWords(words);
    setPopupData((previous) => ({ ...previous, added: true }));
  };

  const showQuickTranslation = useCallback((word: string, translation: string) => {
    window.clearTimeout(quickTimerRef.current);
    setQuickTranslation({ word, translation });
    quickTimerRef.current = window.setTimeout(() => {
      setQuickTranslation(null);
    }, 2600);
  }, []);

  const handleAddQuote = async () => {
    if (!popupText || !book || quoteSaved) return;
    await saveQuote({
      id: uid(),
      text: (popupQuoteText || popupText).trim(),
      bookTitle: book.title,
      chapter: chapterLabel,
      page: currentPage,
      createdAt: Date.now(),
    });
    setQuoteSaved(true);
  };

  const handleTranslateSelection = () => {
    const draft = selectionDraftRef.current;
    if (!draft || draft.text.length > MAX_SELECTION) return;
    openPopup(draft.text, draft.context, draft.text);
  };

  const handleSaveSelectionQuote = async () => {
    const draft = selectionDraftRef.current;
    if (!draft || !book || selectionQuoteSaved) return;
    await saveQuote({
      id: uid(),
      text: draft.text,
      bookTitle: book.title,
      chapter: chapterLabel,
      page: currentPage,
      createdAt: Date.now(),
    });
    if (selectionDraftRef.current?.text === draft.text) {
      setSelectionQuoteSaved(true);
    }
  };

  const jumpToChapter = (entry: TocEntry, index: number) => {
    setShowToc(false);
    setActiveTocIndex(index);
    window.getSelection()?.removeAllRanges();
    updateSelectionDraft(null);

    const container = scrollRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(
      `[data-block-index="${entry.blockIndex}"]`
    );
    if (!target) return;

    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const top = container.scrollTop + (targetRect.top - containerRect.top) - 12;
    container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  };

  const closePopup = () => {
    popupRequestRef.current += 1;
    setPopupText(null);
    setPopupQuoteText('');
    setQuoteSaved(false);
    setDictionaryDraft('');
    dictionaryDraftTouchedRef.current = false;
    window.getSelection()?.removeAllRanges();
    updateSelectionDraft(null);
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
  const readingTime = formatReadingTime(book.readingSeconds);
  const popupIsSingleWord = popupText ? !/\s/.test(popupText.trim()) : true;
  const savedPopupWord = popupText
    ? dictionaryByWord.get(popupText.trim().toLowerCase()) ??
      savedWordByForm.get(popupText.trim().toLowerCase())
    : undefined;
  const dictionaryDraftChanged = savedPopupWord
    ? dictionaryDraft.trim() !== (savedPopupWord.translation ?? '').trim()
    : false;
  const popupInDictionary = savedPopupWord
    ? !dictionaryDraftChanged
    : Boolean(popupData.added);
  const mainTranslationKey = (popupData.translation ?? '').trim().toLowerCase();
  const dictionaryTranslationGroups = (popupData.dictionaryTranslations ?? [])
    .map((group) => ({
      ...group,
      translations: group.translations.filter(
        (term) => term.trim().toLowerCase() !== mainTranslationKey
      ),
    }))
    .filter((group) => group.translations.length > 0);
  const activePartOfSpeech = (() => {
    const groups = popupData.dictionaryTranslations ?? [];
    const draftKey = dictionaryDraft.trim().toLowerCase();
    const matchesDraft = draftKey
      ? groups.find((group) =>
          group.translations.some((term) => term.trim().toLowerCase() === draftKey)
        )
      : undefined;
    if (matchesDraft?.partOfSpeech) return matchesDraft.partOfSpeech;
    const matchesMain = groups.find((group) =>
      group.translations.some((term) => term.trim().toLowerCase() === mainTranslationKey)
    );
    return (
      matchesMain?.partOfSpeech ??
      groups.find((group) => group.partOfSpeech)?.partOfSpeech
    );
  })();
  const popupHasSentence = (() => {
    const wordKey = (popupText ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    const sentenceKey = popupSentence.replace(/\s+/g, ' ').trim().toLowerCase();
    return Boolean(sentenceKey && sentenceKey !== wordKey);
  })();

  const renderReaderText = (text: string) =>
    renderUnderlinedText(text, knownWords, {
      accent: theme.accent,
      onWordClick: (word, sentence) => {
        if (Date.now() < quickSuppressUntilRef.current) return;
        if (window.getSelection()?.toString().trim()) return;
        const saved = savedWordByForm.get(word.trim().toLowerCase());
        if (saved) {
          const quick =
            saved.translation?.trim() || saved.definition?.trim() || '';
          if (quick) {
            showQuickTranslation(word.trim(), quick);
            return;
          }
        }
        openPopup(word, sentence, sentence);
      },
    });

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-canvas text-ink transition-colors">
      {/* Top bar matching Figma */}
      <header className="z-20 flex shrink-0 flex-col bg-canvas/95 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[440px] items-center justify-between gap-2 px-4 py-[10px]">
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

          <div className="flex shrink-0 items-center gap-[6px]">
            <button
              type="button"
              onClick={() => {
                setShowAppearance(false);
                setShowToc(true);
              }}
              aria-label="Table of contents"
              className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[14px] bg-tinted text-accent transition active:scale-95"
            >
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
              >
                <path d="M8 6h12M8 12h12M8 18h12" />
                <circle cx="4" cy="6" r="1" fill="currentColor" stroke="none" />
                <circle cx="4" cy="12" r="1" fill="currentColor" stroke="none" />
                <circle cx="4" cy="18" r="1" fill="currentColor" stroke="none" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowToc(false);
                setShowAppearance((prev) => !prev);
              }}
              aria-label="Reading appearance settings"
              className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[14px] bg-tinted text-accent transition active:scale-95"
            >
              <span className="font-display text-[17px] text-accent">Aa</span>
            </button>
          </div>
        </div>
        <div className="h-px w-full bg-line" />
      </header>

      {/* Scrollable book text */}
      <div
        ref={scrollRef}
        className="reader-surface no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain pb-8 pt-[12px]"
        style={{
          paddingLeft: 'max(1.25rem, env(safe-area-inset-left))',
          paddingRight: 'max(1.25rem, env(safe-area-inset-right))',
        }}
      >
        {/* Fallback chapter heading for books without structured headings */}
        {!content.hasHeadings && (
          <div className="mb-6 flex flex-col items-start gap-[4px]">
            <span className="text-[11px] font-bold uppercase leading-[16px] tracking-[1.40px] text-accent">
              {book.title.toUpperCase()}&nbsp;&nbsp;/&nbsp;&nbsp;
              {String(chapterOrdinal).padStart(2, '0')}
            </span>
            <h2 className="font-display text-[32px] font-normal leading-[42px] text-ink sm:text-[38px] sm:leading-[50px]">
              {chapterLabel}
            </h2>
          </div>
        )}

        <div className="flex flex-col gap-[22px]">
          {content.blocks.map((block, index) => {
            if (block.type === 'image') {
              return (
                <img
                  key={index}
                  data-block-index={index}
                  src={block.image}
                  alt=""
                  className="my-2 w-full rounded-2xl object-contain"
                  loading="lazy"
                />
              );
            }

            if (block.type === 'heading') {
              const level = Math.min(Math.max(block.level ?? 1, 1), 4);
              const headingText = renderReaderText(block.text ?? '');

              if (level === 1) {
                return (
                  <h2
                    key={index}
                    data-block-index={index}
                    className="mt-2 border-b border-line pb-3 font-display text-[27px] font-semibold leading-[1.25] text-ink sm:text-[31px]"
                  >
                    <span
                      className="mb-2 block h-[3px] w-8 rounded-full bg-accent"
                      aria-hidden="true"
                    />
                    {headingText}
                  </h2>
                );
              }

              if (level === 2) {
                return (
                  <h3
                    key={index}
                    data-block-index={index}
                    className="mt-1 font-display text-[22px] font-semibold leading-[1.3] text-ink"
                  >
                    {headingText}
                  </h3>
                );
              }

              return (
                <h4
                  key={index}
                  data-block-index={index}
                  className="mt-1 font-sans text-[13px] font-bold uppercase leading-[1.4] tracking-[0.10em] text-accent"
                >
                  {headingText}
                </h4>
              );
            }

            return (
              <p
                key={index}
                data-block-index={index}
                className="font-display font-normal leading-[1.6] text-ink"
                style={{ fontSize: `${fontSize}px` }}
              >
                {renderReaderText(block.text ?? '')}
              </p>
            );
          })}
        </div>
      </div>

      {/* Chapter / time / percentage status bar, sitting above the fixed TabBar */}
      <div className="z-20 shrink-0 bg-canvas/95 pb-[calc(72px+env(safe-area-inset-bottom))] pt-2 backdrop-blur-md">
        <div className="mx-auto w-full max-w-[440px] px-5">
          <div className="h-px w-full bg-line" />
          <div className="mt-[7px] flex items-center justify-between gap-2 text-[11px] font-semibold leading-[16px] text-dim">
            <span className="truncate">{chapterLabel}</span>
            <span className="truncate text-accent">{readingTime} read</span>
            <span className="shrink-0">
              {currentPage} · {percentDisplay}%
            </span>
          </div>
        </div>
      </div>

      {/* Selection actions: long-press a passage, then translate or quote it */}
      {selectionDraft && !popupText && !showAppearance && !showToc && (
        <div
          ref={selectionBarRef}
          className="pointer-events-none absolute inset-x-0 z-30 flex justify-center px-4"
          style={{ bottom: 'calc(112px + env(safe-area-inset-bottom))' }}
        >
          <div className="pointer-events-auto flex w-full max-w-[400px] items-center gap-2 rounded-[18px] bg-sheet p-2 shadow-sheet outline outline-1 -outline-offset-1 outline-line-strong">
            <button
              type="button"
              disabled={selectionDraft.text.length > MAX_SELECTION}
              onPointerDown={(event) => {
                if (event.pointerType === 'mouse' && event.button !== 0) return;
                event.preventDefault();
                event.stopPropagation();
                handleTranslateSelection();
              }}
              onClick={(event) => {
                if (event.detail === 0) handleTranslateSelection();
              }}
              className="flex h-[42px] min-w-0 flex-1 items-center justify-center gap-[6px] rounded-[12px] bg-action px-2 text-[13px] font-bold leading-[18px] text-action-ink transition active:scale-[0.99] disabled:opacity-50"
            >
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
                <path d="M4 5h9M8.5 3v2M6 5c.5 4 3 7 6.5 8.5" />
                <path d="M11.5 5c-.8 3.6-3 6.7-6 8.5" />
                <path d="M13 20l3.5-9 3.5 9M14.5 17h4" />
              </svg>
              <span className="truncate">Translate</span>
            </button>
            <button
              type="button"
              disabled={selectionQuoteSaved}
              onPointerDown={(event) => {
                if (event.pointerType === 'mouse' && event.button !== 0) return;
                event.preventDefault();
                event.stopPropagation();
                handleSaveSelectionQuote();
              }}
              onClick={(event) => {
                if (event.detail === 0) handleSaveSelectionQuote();
              }}
              className="flex h-[42px] min-w-0 flex-1 items-center justify-center gap-[6px] rounded-[12px] bg-tinted px-2 text-[13px] font-bold leading-[18px] text-accent outline outline-1 -outline-offset-1 outline-line-strong transition active:scale-[0.99] disabled:cursor-default"
            >
              {selectionQuoteSaved ? (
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
                  <span className="truncate">Saved</span>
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
      )}

      {/* Quick translation when a saved dictionary word is single-tapped in the text */}
      {quickTranslation && !popupText && !showAppearance && !showToc && !selectionDraft && (
        <div
          className="pointer-events-none absolute inset-x-0 z-30 flex justify-center px-4"
          style={{ bottom: 'calc(118px + env(safe-area-inset-bottom))' }}
        >
          <div className="flex max-w-[400px] items-baseline gap-2 rounded-[16px] bg-sheet px-4 py-2.5 shadow-sheet outline outline-1 -outline-offset-1 outline-line-strong">
            <span className="shrink-0 text-[13px] font-semibold leading-[18px] text-dim">
              {quickTranslation.word}
            </span>
            <span className="min-w-0 break-words text-[15px] font-semibold leading-[20px] text-accent">
              {quickTranslation.translation}
            </span>
          </div>
        </div>
      )}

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
          onPointerDown={(event) => {
            if (event.target !== event.currentTarget) return;
            // Ignore the tail of the gesture that opened the sheet.
            if (Date.now() - popupOpenedAtRef.current < 350) return;
            closePopup();
          }}
          onClickCapture={(event) => {
            // The sheet appears under the finger/button that opened it, so the
            // leftover click of that same gesture must not hit its controls.
            if (Date.now() - popupOpenedAtRef.current < 350) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
        >
          <div
            className="mx-auto flex max-h-full w-full max-w-[400px] flex-col overflow-hidden rounded-[23px] bg-sheet shadow-sheet outline outline-1 -outline-offset-1 outline-line-strong"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-3.5">
              <div className="flex w-full items-center justify-between gap-2">
                <span className="truncate text-[11px] font-bold uppercase leading-[16px] tracking-[1.40px] text-accent">
                  {popupIsSingleWord ? 'WORD TRANSLATION' : 'TEXT TRANSLATION'}
                </span>
                <div className="flex shrink-0 items-center gap-[6px]">
                  <button
                    type="button"
                    onClick={() => speak(popupText)}
                    aria-label="Speak word"
                    className="flex h-[34px] w-[34px] items-center justify-center rounded-[10px] bg-tinted text-accent transition active:scale-95"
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
                    className="flex h-[34px] w-[34px] items-center justify-center rounded-[10px] bg-tinted text-accent transition active:scale-95"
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

              <div className="mt-1.5 flex flex-wrap items-baseline gap-x-[10px] gap-y-1">
                <span
                  className={`max-w-full break-words font-display font-normal text-ink ${
                    popupIsSingleWord
                      ? 'text-[23px] leading-[29px]'
                      : 'text-[18px] leading-[24px]'
                  }`}
                >
                  {popupText}
                </span>
                {popupData.ipa && popupIsSingleWord && (
                  <span className="text-[13px] font-normal leading-[19px] text-dim">
                    /{popupData.ipa.replace(/^\/+|\/+$/g, '')}/
                  </span>
                )}
                {popupIsSingleWord && activePartOfSpeech && (
                  <span className="text-[11px] font-semibold uppercase leading-[19px] tracking-[0.8px] text-dim">
                    {activePartOfSpeech}
                  </span>
                )}
              </div>

              {popupData.loading ? (
                <div className="flex items-center gap-2 py-2 text-sm text-dim">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" />
                  <span>Translating…</span>
                </div>
              ) : (
                <>
                  <p className="mt-1.5 max-h-[26dvh] overflow-y-auto break-words text-[17px] font-semibold leading-[23px] text-accent">
                    {popupData.translation ?? popupData.error ?? 'No translation available.'}
                  </p>

                  {popupIsSingleWord && dictionaryTranslationGroups.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-[5px]">
                      {dictionaryTranslationGroups.flatMap((group) =>
                        group.translations.map((term) => {
                          const isSelected =
                            dictionaryDraft.trim().toLowerCase() ===
                            term.trim().toLowerCase();
                          return (
                            <button
                              key={term}
                              type="button"
                              onClick={() => {
                                dictionaryDraftTouchedRef.current = true;
                                setDictionaryDraft(term);
                              }}
                              className={`rounded-full px-2 py-[3px] text-[12px] font-semibold leading-[17px] transition active:scale-95 ${
                                isSelected
                                  ? 'bg-selected text-ink outline outline-1 -outline-offset-1 outline-accent/60'
                                  : 'bg-tinted text-accent'
                              }`}
                            >
                              {term}
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}

                  {popupIsSingleWord && (
                    <input
                      id="dictionary-word-translation"
                      type="text"
                      aria-label="Dictionary translation"
                      value={dictionaryDraft}
                      onChange={(event) => {
                        dictionaryDraftTouchedRef.current = true;
                        setDictionaryDraft(event.target.value);
                      }}
                      placeholder={popupData.translation ?? 'Dictionary translation'}
                      className="mt-2 w-full rounded-[10px] bg-tinted px-2.5 py-1.5 text-[14px] font-semibold leading-[20px] text-ink outline outline-1 -outline-offset-1 outline-line-strong placeholder:text-dim/70 focus:outline-accent"
                    />
                  )}

                  {popupHasSentence && (
                    <>
                      <div className="my-2 h-px w-full bg-line" />

                      <div className="flex w-full flex-col items-start gap-[2px]">
                        <span className="text-[10px] font-bold uppercase leading-[14px] tracking-[1.20px] text-dim">
                          FULL SENTENCE
                        </span>
                        <p className="max-h-[24dvh] w-full overflow-y-auto break-words text-[13px] font-normal leading-[19px] text-ink">
                          {popupData.sentenceTranslation ??
                            (popupData.sentenceLoading
                              ? 'Translating sentence…'
                              : 'Sentence translation unavailable.')}
                        </p>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>

            {/* Actions stay pinned at the bottom of the popup */}
            <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-line bg-sheet/95 p-2.5">
              <button
                type="button"
                onClick={handleAddWord}
                className="flex h-[42px] min-w-0 items-center justify-center gap-[6px] rounded-[12px] bg-action px-2 text-[13px] font-bold leading-[18px] text-action-ink transition active:scale-[0.99]"
              >
                {popupInDictionary ? (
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
                ) : savedPopupWord && dictionaryDraftChanged ? (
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
                      <path d="M4 20h4l10-10-4-4L4 16v4Z" />
                      <path d="m13.5 6.5 4 4" />
                    </svg>
                    <span className="truncate">Update translation</span>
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
                className="flex h-[42px] min-w-0 items-center justify-center gap-[6px] rounded-[12px] bg-tinted px-2 text-[13px] font-bold leading-[18px] text-accent outline outline-1 -outline-offset-1 outline-line-strong transition active:scale-[0.99]"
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

      {/* TABLE OF CONTENTS sheet */}
      {showToc && (
        <div
          className="absolute inset-0 z-50 flex flex-col justify-end bg-black/45 px-3 pt-[calc(env(safe-area-inset-top)+64px)] backdrop-blur-[2px]"
          style={{ paddingBottom: 'calc(70px + env(safe-area-inset-bottom))' }}
          onPointerDown={(event) => {
            if (event.target !== event.currentTarget) return;
            setShowToc(false);
          }}
        >
          <div
            className="mx-auto flex max-h-full w-full max-w-[400px] flex-col overflow-hidden rounded-[23px] bg-sheet shadow-sheet outline outline-1 -outline-offset-1 outline-line-strong"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex w-full shrink-0 items-center justify-between gap-2 p-[18px] pb-3">
              <div className="flex flex-col items-start gap-[2px]">
                <span className="text-[10px] font-bold uppercase leading-[14px] tracking-[1.30px] text-accent">
                  TABLE OF CONTENTS
                </span>
                <h3 className="font-display text-[28px] font-normal leading-[35px] text-ink">
                  Contents
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowToc(false)}
                aria-label="Close table of contents"
                className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-[12px] bg-tinted text-accent transition active:scale-95"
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
            </div>

            <div className="mx-[18px] h-px shrink-0 bg-line" />

            <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-[10px]">
              {content.toc.length === 0 ? (
                <p className="px-2 py-6 text-center text-[13px] text-dim">
                  No chapters found in this book.
                </p>
              ) : (
                <div className="flex flex-col gap-[2px]">
                  {content.toc.map((entry, index) => {
                    const isActive = index === Math.min(activeTocIndex, content.toc.length - 1);
                    return (
                      <button
                        key={`${entry.blockIndex}-${index}`}
                        type="button"
                        onClick={() => jumpToChapter(entry, index)}
                        className={`flex w-full items-start gap-[10px] rounded-[12px] py-[10px] pr-3 text-left transition ${
                          isActive ? 'bg-tinted' : 'hover:bg-tinted/50'
                        }`}
                        style={{
                          paddingLeft: `${12 + Math.max(0, (entry.level ?? 1) - 1) * 14}px`,
                        }}
                      >
                        <span
                          className={`mt-[2px] shrink-0 text-[10px] font-bold leading-[16px] tabular-nums ${
                            isActive ? 'text-accent' : 'text-dim'
                          }`}
                        >
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span
                          className={`min-w-0 flex-1 break-words text-[14px] leading-[20px] ${
                            isActive ? 'font-bold text-accent' : 'font-medium text-ink'
                          }`}
                        >
                          {entry.title}
                        </span>
                        <span
                          className={`mt-[1px] shrink-0 text-[11px] font-semibold leading-[20px] tabular-nums ${
                            isActive ? 'text-accent' : 'text-dim'
                          }`}
                        >
                          p. {blockStartPages[entry.blockIndex] ?? 1}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* READING SETTINGS / Appearance sheet matching Figma */}
      {showAppearance && (
        <div
          className="absolute inset-0 z-50 flex flex-col justify-end bg-black/45 px-3 pt-[calc(env(safe-area-inset-top)+64px)] backdrop-blur-[2px]"
          style={{ paddingBottom: 'calc(70px + env(safe-area-inset-bottom))' }}
          onPointerDown={(event) => {
            if (event.target !== event.currentTarget) return;
            setShowAppearance(false);
          }}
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

function elementForNode(node: Node | null): HTMLElement | null {
  if (!node) return null;
  if (node instanceof HTMLElement) return node;
  return node.parentElement;
}

const TEXT_BLOCK_SELECTOR = 'p, li, blockquote, h1, h2, h3, h4, h5, h6';

function textOffsetInBlock(block: HTMLElement, node: Node, offset: number): number {
  try {
    const preRange = document.createRange();
    preRange.selectNodeContents(block);
    preRange.setEnd(node, offset);
    return preRange.toString().length;
  } catch {
    return 0;
  }
}

function caretAtPoint(x: number, y: number): { node: Node; offset: number } | null {
  const doc = document as Document & {
    caretRangeFromPoint?: (px: number, py: number) => Range | null;
    caretPositionFromPoint?: (px: number, py: number) => { offsetNode: Node; offset: number } | null;
  };

  if (doc.caretRangeFromPoint) {
    const range = doc.caretRangeFromPoint(x, y);
    if (range) return { node: range.startContainer, offset: range.startOffset };
  } else if (doc.caretPositionFromPoint) {
    const position = doc.caretPositionFromPoint(x, y);
    if (position) return { node: position.offsetNode, offset: position.offset };
  }
  return null;
}

function wordRangeAtPoint(
  x: number,
  y: number
): { word: string; sentence: string; range: Range } | null {
  const caret = caretAtPoint(x, y);
  if (!caret || caret.node.nodeType !== Node.TEXT_NODE) return null;

  const node = caret.node as Text;
  const text = node.textContent ?? '';
  if (!text) return null;

  const isWordChar = (character: string) => /[A-Za-z'’-]/.test(character);
  let start = Math.min(caret.offset, text.length);
  let end = Math.min(caret.offset, text.length);

  while (start > 0 && isWordChar(text[start - 1])) start -= 1;
  while (end < text.length && isWordChar(text[end])) end += 1;
  while (start < end && /['’-]/.test(text[start])) start += 1;
  while (end > start && /['’-]/.test(text[end - 1])) end -= 1;

  const word = text.slice(start, end);
  if (word.length < 2) return null;

  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);

  const block = elementForNode(node)?.closest<HTMLElement>(TEXT_BLOCK_SELECTOR) ?? null;
  const blockText = block?.textContent ?? text;
  const wordOffsetInBlock = block ? textOffsetInBlock(block, node, start) : start;

  return {
    word,
    sentence: extractSentenceAtOffset(blockText, wordOffsetInBlock),
    range,
  };
}

function extractSelectionContext(range: Range, selectedText: string): string {
  const startBlock =
    elementForNode(range.startContainer)?.closest<HTMLElement>(TEXT_BLOCK_SELECTOR) ?? null;
  const endBlock =
    elementForNode(range.endContainer)?.closest<HTMLElement>(TEXT_BLOCK_SELECTOR) ?? null;
  const multipleSentences = /[.!?…](?:["'”’)\]]*)\s+\S/.test(selectedText);

  if (startBlock && startBlock === endBlock && !multipleSentences) {
    const blockText = startBlock.textContent ?? '';
    const startOffset = textOffsetInBlock(
      startBlock,
      range.startContainer,
      range.startOffset
    );
    const sentence = extractSentenceAtOffset(blockText, startOffset);
    const normalizedSentence = sentence.replace(/\s+/g, ' ').trim().toLowerCase();
    const normalizedSelected = selectedText.replace(/\s+/g, ' ').trim().toLowerCase();
    if (normalizedSentence.includes(normalizedSelected)) return sentence;
  }

  return selectedText;
}

function getSelectionInfo(container: HTMLElement): SelectionDraft | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;

  const range = selection.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return null;

  const raw = selection.toString().replace(/\s+/g, ' ').trim();
  if (!raw) return null;

  const text = raw.trim();
  return { text, context: extractSelectionContext(range, text) };
}
