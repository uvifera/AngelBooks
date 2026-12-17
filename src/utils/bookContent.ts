import type { Book, BookBlock, TocEntry } from '../types';

const CHAPTER_NUMBER =
  '(?:\\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|hundred)';

const CHAPTER_MARKER = new RegExp(
  `^(chapter|part|book|section|глава|часть|книга)\\s+${CHAPTER_NUMBER}\\b(.*)$`,
  'i'
);

const SPECIAL_HEADING =
  /^(prologue|epilogue|introduction|preface|foreword|afterword|appendix|contents|table of contents|пролог|эпилог|введение|предисловие|послесловие|приложение|содержание)\b(?:\s*[:.\-–—].*)?$/i;

export interface BookContent {
  blocks: BookBlock[];
  toc: TocEntry[];
  hasHeadings: boolean;
}

export function isLikelyHeading(raw: string): boolean {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text || text.length > 100) return false;

  if (SPECIAL_HEADING.test(text)) return true;

  const marker = CHAPTER_MARKER.exec(text);
  if (marker) {
    const rest = marker[3].trim();
    if (!rest) return true;
    if (/^[:.\-–—]/.test(rest)) return true;
    // Avoid treating a short sentence like "Chapter 1 was boring." as a heading.
    return /^[A-ZА-ЯЁ«"“'0-9]/.test(rest) && !/[.!?]$/.test(rest);
  }

  if (
    text.length <= 60 &&
    text === text.toUpperCase() &&
    /[A-ZА-ЯЁ]{2}/.test(text) &&
    !/[.!?,;:]$/.test(text)
  ) {
    const words = text.split(/\s+/).filter(Boolean);
    return words.length >= 2 || text.length >= 4;
  }

  return false;
}

function cleanToc(entries: TocEntry[], blockCount: number): TocEntry[] {
  const seen = new Set<string>();
  return entries
    .filter(
      (entry) =>
        Boolean(entry.title?.trim()) &&
        Number.isInteger(entry.blockIndex) &&
        entry.blockIndex >= 0 &&
        entry.blockIndex < blockCount
    )
    .filter((entry) => {
      const key = `${entry.blockIndex}|${entry.title.trim().toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((entry) => ({
      title: entry.title.replace(/\s+/g, ' ').trim(),
      blockIndex: entry.blockIndex,
      level: Math.min(Math.max(entry.level ?? 1, 1), 4),
    }))
    .sort((a, b) => a.blockIndex - b.blockIndex);
}

export function deriveTocFromHeadings(blocks: BookBlock[]): TocEntry[] {
  const entries: TocEntry[] = [];
  blocks.forEach((block, index) => {
    if (block.type !== 'heading' || !block.text) return;
    entries.push({
      title: block.text,
      blockIndex: index,
      level: block.level ?? 1,
    });
  });
  return cleanToc(entries, blocks.length);
}

const VIRTUAL_CHAPTER_WORDS = 1500;

export function buildVirtualToc(blocks: BookBlock[]): TocEntry[] {
  if (blocks.length === 0) return [];

  const entries: TocEntry[] = [{ title: 'Chapter 1', blockIndex: 0, level: 1 }];
  let wordsInChapter = 0;
  let chapterStart = 0;
  let chapterNumber = 1;

  blocks.forEach((block, index) => {
    const words = (block.text ?? '').split(/\s+/).filter(Boolean).length;
    if (index > chapterStart && wordsInChapter >= VIRTUAL_CHAPTER_WORDS) {
      chapterNumber += 1;
      entries.push({
        title: `Chapter ${chapterNumber}`,
        blockIndex: index,
        level: 1,
      });
      chapterStart = index;
      wordsInChapter = 0;
    }
    wordsInChapter += words;
  });

  return entries;
}

function upgradeLikelyHeadings(blocks: BookBlock[]): BookBlock[] | null {
  let changed = false;
  const upgraded = blocks.map((block) => {
    if (block.type !== 'text' || !block.text) return block;
    if (!isLikelyHeading(block.text)) return block;
    changed = true;
    return { ...block, type: 'heading' as const, level: 1 };
  });
  return changed ? upgraded : null;
}

/**
 * Returns render-ready blocks plus a table of contents. Older saved books had
 * no heading blocks / TOC, so chapter-like paragraphs are upgraded on the fly
 * and a virtual chapter list is used as a last resort.
 */
export function normalizeBookContent(book: Book): BookContent {
  let blocks = book.blocks;
  let toc = cleanToc(book.toc ?? [], blocks.length);

  if (!blocks.some((block) => block.type === 'heading')) {
    const upgraded = upgradeLikelyHeadings(blocks);
    if (upgraded) blocks = upgraded;
  }

  const hasHeadings = blocks.some((block) => block.type === 'heading');

  if (toc.length === 0) {
    toc = hasHeadings ? deriveTocFromHeadings(blocks) : buildVirtualToc(blocks);
  }

  // TOC entries may target a heading-like paragraph that was not wrapped in an
  // <h1>..<h6> tag in the EPUB source.
  if (toc.length > 0 && !hasHeadings) {
    const starts = new Set(toc.map((entry) => entry.blockIndex));
    let changed = false;
    blocks = blocks.map((block, index) => {
      if (
        starts.has(index) &&
        block.type === 'text' &&
        block.text &&
        isLikelyHeading(block.text)
      ) {
        changed = true;
        return { ...block, type: 'heading' as const, level: 1 };
      }
      return block;
    });
    if (changed) {
      return { blocks, toc, hasHeadings: true };
    }
  }

  return { blocks, toc, hasHeadings };
}
