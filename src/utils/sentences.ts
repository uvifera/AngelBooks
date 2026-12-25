/**
 * Sentence extraction helpers for the reader.
 *
 * The important part is `extractSentenceAtOffset`: when a word is tapped we
 * know its exact character offset inside the paragraph, so we must translate
 * the sentence around that occurrence — not the first sentence in the block
 * that happens to contain the same word somewhere else.
 */

const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'vs',
  'etc',
  'inc',
  'ltd',
  'co',
  'no',
  'vol',
  'fig',
  'dept',
  'est',
  'approx',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
]);

function isAbbreviationAt(text: string, dotIndex: number): boolean {
  const before = text.slice(Math.max(0, dotIndex - 16), dotIndex);
  const wordMatch = /([A-Za-zА-Яа-яЁё]+)$/.exec(before);
  if (!wordMatch) return false;
  const word = wordMatch[1];
  const lower = word.toLowerCase();

  if (ABBREVIATIONS.has(lower)) return true;

  // Initials / single capital letters: "J. K. Rowling".
  if (word.length === 1 && /[A-ZА-ЯЁ]/.test(word)) return true;

  // Dotted abbreviations like "e.g." / "i.e.".
  const beforeWord = before.slice(0, before.length - word.length);
  if (/[A-Za-zА-Яа-яЁё]\.$/.test(beforeWord)) return true;

  return false;
}

interface SentenceRange {
  start: number;
  end: number;
}

function trimRange(text: string, range: SentenceRange): SentenceRange | null {
  let { start, end } = range;
  while (start < end && /\s/.test(text[start])) start += 1;
  while (end > start && /\s/.test(text[end - 1])) end -= 1;
  return start < end ? { start, end } : null;
}

export function splitSentenceRanges(text: string): SentenceRange[] {
  const ranges: SentenceRange[] = [];
  const len = text.length;
  let segmentStart = 0;
  let index = 0;

  const push = (end: number) => {
    const trimmed = trimRange(text, { start: segmentStart, end });
    if (trimmed) ranges.push(trimmed);
  };

  while (index < len) {
    const char = text[index];
    if (char !== '.' && char !== '!' && char !== '?' && char !== '…') {
      index += 1;
      continue;
    }

    let punctuationEnd = index + 1;
    while (
      punctuationEnd < len &&
      (text[punctuationEnd] === '.' ||
        text[punctuationEnd] === '!' ||
        text[punctuationEnd] === '?' ||
        text[punctuationEnd] === '…')
    ) {
      punctuationEnd += 1;
    }

    let boundary = punctuationEnd;
    while (boundary < len && /["'”’»)\]]/.test(text[boundary])) boundary += 1;

    const followedBySpaceOrEnd = boundary >= len || /\s/.test(text[boundary]);
    if (!followedBySpaceOrEnd || (char === '.' && isAbbreviationAt(text, index))) {
      index = punctuationEnd;
      continue;
    }

    push(boundary);
    segmentStart = boundary;
    index = boundary;
  }

  if (segmentStart < len) push(len);
  return ranges;
}

function balanceWrappingQuotes(sentence: string): string {
  let result = sentence;
  const doubles = (result.match(/"/g) ?? []).length;
  if (doubles % 2 === 1) {
    if (result.startsWith('"') && !result.endsWith('"')) result = `${result}"`;
    else if (result.endsWith('"') && !result.startsWith('"')) result = `"${result}`;
  }

  const openGuillemets = (result.match(/«/g) ?? []).length;
  const closeGuillemets = (result.match(/»/g) ?? []).length;
  if (openGuillemets > closeGuillemets) result = `${result}»`;
  else if (closeGuillemets > openGuillemets) result = `«${result}`;

  return result;
}

export function extractSentenceAtOffset(fullText: string, offset: number): string {
  const text = fullText ?? '';
  if (!text.trim()) return '';

  const ranges = splitSentenceRanges(text);
  if (ranges.length === 0) return text.replace(/\s+/g, ' ').trim();

  const clamped = Math.max(0, Math.min(offset, text.length));
  const containing = ranges.find((range) => clamped >= range.start && clamped <= range.end);
  const before = [...ranges].reverse().find((range) => range.start <= clamped);
  const chosen = containing ?? before ?? ranges[0];

  return balanceWrappingQuotes(
    text.slice(chosen.start, chosen.end).replace(/\s+/g, ' ').trim()
  );
}

export function extractSentenceContaining(fullText: string, matchText: string): string {
  const text = fullText ?? '';
  const needle = matchText.trim().toLowerCase();
  if (!text.trim()) return '';
  const index = needle ? text.toLowerCase().indexOf(needle) : -1;
  if (index >= 0) return extractSentenceAtOffset(text, index);
  return extractSentenceAtOffset(text, 0);
}
