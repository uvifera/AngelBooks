import { getApiLog, monthKey, saveApiLog } from '../data/db';
import type { ApiLog, TranslationProvider } from '../types';

export interface DictionaryTranslationGroup {
  partOfSpeech?: string;
  translations: string[];
}

export interface TranslationResult {
  text: string;
  provider: TranslationProvider | 'wiktionary';
  ipa?: string;
  definition?: string;
  /** Base form (lemma) when the looked-up word was an inflected form. */
  lemma?: string;
  /** Additional Russian translations grouped by part of speech. */
  dictionaryTranslations?: DictionaryTranslationGroup[];
}

export interface TranslationOptions {
  deeplKey?: string;
  yandexKey?: string;
  yandexFolderId?: string;
  /**
   * Optional base URL of a CORS proxy that forwards the same paths, e.g.
   * `https://my-proxy.workers.dev`. When empty, requests go straight to the
   * provider (Google/MyMemory allow it; DeepL/Yandex usually need a proxy).
   */
  proxyBase?: string;
}

type FailureKind = 'quota' | 'http' | 'network' | 'malformed';

class ProviderError extends Error {
  constructor(public kind: FailureKind, message?: string) {
    super(message ?? kind);
    this.name = 'ProviderError';
  }
}

const TARGET = 'ru';
const SOURCE = 'en';
const CYRILLIC_RE = /[А-Яа-яЁё]/;

/** Never let a stalled request leave the pop-up spinning forever. */
async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 8_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Monthly limit reset
// ---------------------------------------------------------------------------

function defaultLimits(): ApiLog['limits'] {
  return {
    deepl: { limitReached: false },
    yandex: { limitReached: false },
    google: { limitReached: false },
    mymemory: { limitReached: false },
  };
}

/**
 * DeepL and Yandex quotas reset monthly. Whenever the stored `YYYY-MM` differs
 * from the current month every `limitReached` flag is cleared so the first
 * request of a new month automatically retries the configured providers.
 */
export async function refreshMonthlyLimits(): Promise<ApiLog> {
  const log = await getApiLog();
  const current = monthKey();

  if (log.lastResetMonth !== current) {
    log.limits = defaultLimits();
    log.lastResetMonth = current;
    log.lastError = undefined;
    await saveApiLog(log);
    return log;
  }

  const existing = (log.limits ?? {}) as Partial<ApiLog['limits']>;
  if (!existing.deepl || !existing.yandex || !existing.google || !existing.mymemory) {
    log.limits = { ...defaultLimits(), ...existing };
    await saveApiLog(log);
  }

  return log;
}

// ---------------------------------------------------------------------------
// Dictionary (IPA + definition) — independent of translation
// ---------------------------------------------------------------------------

export async function lookupDictionary(
  text: string
): Promise<{ ipa?: string; definition?: string }> {
  const word = text.trim().split(/\s+/)[0];
  if (!word) return {};

  try {
    const response = await fetchWithTimeout(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
      {},
      4_000
    );
    if (!response.ok) return {};

    const data = (await response.json()) as Array<{
      phonetic?: string;
      phonetics?: Array<{ text?: string }>;
      meanings?: Array<{ definitions?: Array<{ definition?: string }> }>;
    }>;

    const entry = Array.isArray(data) ? data[0] : undefined;
    if (!entry) return {};

    const ipa =
      entry.phonetic || entry.phonetics?.find((item) => item.text)?.text || undefined;
    const definition = entry.meanings?.[0]?.definitions?.[0]?.definition;

    return { ipa, definition };
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// Static dictionaries (English Wiktionary + Russian Wiktionary)
//
// Word translations NEVER go through machine translation. Both dictionaries
// are queried in parallel and their Russian translations are merged, grouped
// by part of speech. Machine translators are only used for sentences/passages.
// ---------------------------------------------------------------------------

const EN_WIKTIONARY_API = 'https://en.wiktionary.org/w/api.php';
const RU_WIKTIONARY_API = 'https://ru.wiktionary.org/w/api.php';

const POS_HEADINGS = new Set([
  'noun',
  'verb',
  'adjective',
  'adverb',
  'pronoun',
  'preposition',
  'conjunction',
  'interjection',
  'determiner',
  'numeral',
  'particle',
  'proper noun',
  'phrase',
  'proverb',
  'abbreviation',
  'symbol',
  'prefix',
  'suffix',
  'circumfix',
  'infix',
  'article',
  'auxiliary verb',
  'modal verb',
  'contraction',
  'postposition',
  'root',
]);

const RU_PARTS_OF_SPEECH: Array<[string, string]> = [
  ['модальный глагол', 'modal verb'],
  ['деепричастие', 'adverb'],
  ['существительное', 'noun'],
  ['прилагательное', 'adjective'],
  ['местоимение', 'pronoun'],
  ['числительное', 'numeral'],
  ['междометие', 'interjection'],
  ['фразеологизм', 'phrase'],
  ['причастие', 'participle'],
  ['предлог', 'preposition'],
  ['частица', 'particle'],
  ['пословица', 'proverb'],
  ['поговорка', 'proverb'],
  ['наречие', 'adverb'],
  ['глагол', 'verb'],
  ['союз', 'conjunction'],
];

const RU_TEMPLATE_POS: Record<string, string> = {
  сущ: 'noun',
  гл: 'verb',
  глаг: 'verb',
  прил: 'adjective',
  нар: 'adverb',
  мест: 'pronoun',
  числ: 'numeral',
  предл: 'preposition',
  союз: 'conjunction',
  част: 'particle',
  межд: 'interjection',
  фраз: 'phrase',
};

interface WiktionaryParsed {
  groups: DictionaryTranslationGroup[];
  mainTranslation?: string;
  ipa?: string;
  hasTranslationSubpage: boolean;
  lemma?: string;
}

interface WiktionaryEntry {
  translations: DictionaryTranslationGroup[];
  mainTranslation?: string;
  ipa?: string;
  lemma?: string;
}

/** Normalizes a word/phrase for dictionary lookup (trim quotes/punctuation). */
function normalizeDictionaryQuery(text: string): string {
  return text
    .trim()
    .replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '')
    .replace(/^['’-]+|['’-]+$/g, '')
    .replace(/[’]/g, "'")
    .replace(/\s+/g, ' ');
}

function isDictionaryLookupCandidate(text: string): boolean {
  const normalized = normalizeDictionaryQuery(text);
  if (!normalized || normalized.length > 60) return false;
  if (!/^[A-Za-z][A-Za-z'\- ]*$/.test(normalized)) return false;
  return normalized.split(/\s+/).length <= 4;
}

function isValidRussianTranslation(term: string): boolean {
  if (!term || term.length > 80) return false;
  if (!CYRILLIC_RE.test(term)) return false;
  // Reject mixed-script artifacts (e.g. "вариант sick").
  return !/[A-Za-z{}[\]|<>]/.test(term);
}

async function fetchWiktionaryWikitext(
  apiBase: string,
  title: string,
  timeoutMs = 4_500
): Promise<string | null> {
  try {
    const url = new URL(apiBase);
    url.searchParams.set('action', 'parse');
    url.searchParams.set('page', title);
    url.searchParams.set('prop', 'wikitext');
    url.searchParams.set('format', 'json');
    url.searchParams.set('origin', '*');
    url.searchParams.set('redirects', '1');

    const response = await fetchWithTimeout(url.toString(), {}, timeoutMs);
    if (!response.ok) return null;

    const data = (await response.json()) as {
      parse?: { wikitext?: string | { '*': string } };
      error?: unknown;
    };
    if (data.error) return null;
    const wikitext = data.parse?.wikitext;
    if (typeof wikitext === 'string') return wikitext;
    return wikitext?.['*'] ?? null;
  } catch {
    return null;
  }
}

function cleanRussianTranslation(raw: string): string {
  return raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/'''?/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .normalize('NFC')
    .replace(/[\u0301\u0341]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim();
}

function extractRussianTerms(line: string): string[] {
  const terms: string[] = [];
  const pattern =
    /\{\{\s*(t[^|}]*|l)\|\s*ru\s*\|\s*((?:\[\[[^\]]*\]\]|[^|}])+)[^}]*\}\}/gi;
  let match = pattern.exec(line);
  while (match) {
    const templateName = match[1].trim().toLowerCase();
    if (!templateName.includes('needed') && !templateName.includes('wanted')) {
      const term = cleanRussianTranslation(match[2]);
      if (isValidRussianTranslation(term)) terms.push(term);
    }
    match = pattern.exec(line);
  }
  return terms;
}

function mergeTranslationGroups(
  ...lists: DictionaryTranslationGroup[][]
): DictionaryTranslationGroup[] {
  const order: string[] = [];
  const byLabel = new Map<string, DictionaryTranslationGroup>();
  const seen = new Set<string>();

  for (const list of lists) {
    for (const group of list) {
      const labelKey = (group.partOfSpeech ?? '').toLowerCase();
      let target = byLabel.get(labelKey);
      if (!target) {
        target = { partOfSpeech: group.partOfSpeech, translations: [] };
        byLabel.set(labelKey, target);
        order.push(labelKey);
      }
      for (const rawTerm of group.translations) {
        const term = rawTerm.trim();
        if (!isValidRussianTranslation(term)) continue;
        const key = term.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        target.translations.push(term);
      }
    }
  }

  return order
    .map((label) => byLabel.get(label))
    .filter((group): group is DictionaryTranslationGroup =>
      Boolean(group && group.translations.length > 0)
    );
}

function extractEnglishWikitext(wikitext: string): string {
  const startMatch = /^==\s*English\s*==\s*$/m.exec(wikitext);
  if (!startMatch) return '';
  const start = startMatch.index + startMatch[0].length;
  const rest = wikitext.slice(start);
  const nextLanguage = /^==\s*[^=\s][^=]*\s*==\s*$/m.exec(rest);
  return nextLanguage ? rest.slice(0, nextLanguage.index) : rest;
}

function extractEnglishLemma(english: string): string | undefined {
  const patterns = [
    /\{\{\s*(?:infl|inflection)\s+of\s*\|\s*en\s*\|\s*([^|}]+)/i,
    /\{\{\s*plural of\s*\|\s*en\s*\|\s*([^|}]+)/i,
    /\{\{\s*alternative (?:form|spelling) of\s*\|\s*en\s*\|\s*([^|}]+)/i,
    /\{\{\s*form of\s*\|\s*en\s*\|\s*([^|}]+)/i,
    /\{\{\s*(?:en-)?(?:third-person singular|ing form|past participle|present participle|simple past|comparative|superlative|feminine|masculine|diminutive|plural|past) of\s*\|\s*(?:en\|)?\s*([^|}]+)/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(english);
    if (match?.[1]) return match[1].trim();
  }

  // Fallback for plain definition lines like
  // "# simple past and past participle of [[seek]]".
  const formWord =
    /\b(?:form|past|participle|plural|tense|singular|comparative|superlative|gerund|inflection|spelling)\b/i;
  for (const line of english.split(/\r?\n/)) {
    if (!/^#/.test(line) || !formWord.test(line)) continue;
    const match =
      /\bof\s+\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/i.exec(line);
    if (match?.[1]) return match[1].trim();
  }

  return undefined;
}

function parseEnglishWiktionary(english: string): WiktionaryParsed {
  const groupsByPos = new Map<string, string[]>();
  const seen = new Set<string>();
  let mainTranslation: string | undefined;
  let currentPos: string | undefined;
  let inTranslationBlock = false;
  let hasTranslationSubpage = false;

  for (const line of english.split(/\r?\n/)) {
    const headingMatch = /^={3,5}\s*([^=].*?)\s*={3,5}\s*$/.exec(line);
    if (headingMatch) {
      inTranslationBlock = false;
      const heading = headingMatch[1].trim();
      if (POS_HEADINGS.has(heading.toLowerCase())) {
        currentPos = heading;
      }
      continue;
    }

    if (/\{\{\s*see translation subpage\b/i.test(line)) {
      hasTranslationSubpage = true;
      continue;
    }

    if (/\{\{\s*trans-top\b/i.test(line)) {
      inTranslationBlock = true;
      continue;
    }
    if (/\{\{\s*trans-bottom\b/i.test(line)) {
      inTranslationBlock = false;
      continue;
    }

    if (!inTranslationBlock) continue;
    if (!/^\*+\s*:?\s*Russian\s*:/i.test(line)) continue;

    for (const term of extractRussianTerms(line)) {
      if (!isValidRussianTranslation(term)) continue;
      const key = term.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (!mainTranslation) mainTranslation = term;
      const posKey = (currentPos ?? 'meaning').toLowerCase();
      let bucket = groupsByPos.get(posKey);
      if (!bucket) {
        bucket = [];
        groupsByPos.set(posKey, bucket);
      }
      bucket.push(term);
    }
  }

  const groups: DictionaryTranslationGroup[] = [];
  for (const [posKey, translations] of groupsByPos) {
    groups.push({
      partOfSpeech: posKey === 'meaning' ? undefined : posKey,
      translations,
    });
  }

  let ipa: string | undefined;
  const ipaPattern = /\{\{\s*IPA\s*\|\s*en\s*\|\s*([^|}]+)/gi;
  let ipaMatch = ipaPattern.exec(english);
  while (ipaMatch) {
    const value = ipaMatch[1].trim();
    if (value && !value.startsWith('[')) {
      ipa = value.replace(/^\/+|\/+$/g, '');
      break;
    }
    ipaMatch = ipaPattern.exec(english);
  }

  return {
    groups,
    mainTranslation,
    ipa,
    hasTranslationSubpage,
    lemma: extractEnglishLemma(english),
  };
}

async function fetchParsedEnglishPage(title: string): Promise<WiktionaryParsed | null> {
  const wikitext = await fetchWiktionaryWikitext(EN_WIKTIONARY_API, title);
  if (!wikitext) return null;
  const english = extractEnglishWikitext(wikitext);
  if (!english) return null;

  const parsed = parseEnglishWiktionary(english);
  if (parsed.hasTranslationSubpage) {
    const subWikitext = await fetchWiktionaryWikitext(
      EN_WIKTIONARY_API,
      `${title}/translations`
    );
    if (subWikitext) {
      const subEnglish = extractEnglishWikitext(subWikitext);
      if (subEnglish) {
        const subParsed = parseEnglishWiktionary(subEnglish);
        parsed.groups = mergeTranslationGroups(parsed.groups, subParsed.groups);
        if (!parsed.mainTranslation) parsed.mainTranslation = subParsed.mainTranslation;
        if (!parsed.ipa) parsed.ipa = subParsed.ipa;
      }
    }
  }
  if (!parsed.mainTranslation) {
    parsed.mainTranslation = parsed.groups[0]?.translations[0];
  }
  return parsed;
}

const englishEntryCache = new Map<string, Promise<WiktionaryEntry>>();

async function lookupEnglishEntry(title: string): Promise<WiktionaryEntry> {
  const key = normalizeDictionaryQuery(title).toLowerCase();
  if (!key) return { translations: [] };

  const cached = englishEntryCache.get(key);
  if (cached) return cached;

  const promise = fetchEnglishEntryByTitle(key, 0).catch(
    (): WiktionaryEntry => ({ translations: [] })
  );
  englishEntryCache.set(key, promise);
  return promise;
}

async function fetchEnglishEntryByTitle(
  title: string,
  depth: number
): Promise<WiktionaryEntry> {
  const parsed = await fetchParsedEnglishPage(title);
  if (!parsed) return { translations: [] };

  let groups = parsed.groups;
  let ipa = parsed.ipa;
  let lemma = parsed.lemma;

  if (groups.length === 0 && lemma && depth < 2) {
    const lemmaKey = normalizeDictionaryQuery(lemma).toLowerCase();
    if (lemmaKey && lemmaKey !== title) {
      const lemmaEntry = await lookupEnglishEntry(lemmaKey);
      groups = lemmaEntry.translations;
      ipa = ipa ?? lemmaEntry.ipa;
      lemma = lemma ?? lemmaEntry.lemma;
    }
  }

  groups = mergeTranslationGroups(groups);
  return {
    translations: groups,
    mainTranslation: groups[0]?.translations[0] ?? parsed.mainTranslation,
    ipa,
    lemma,
  };
}

function extractRussianWiktionaryEnglish(wikitext: string): string {
  const lines = wikitext.split(/\r?\n/);
  const englishLines: string[] = [];
  let inEnglish = false;

  for (const line of lines) {
    const language = /^={1,3}\s*\{\{-([a-z-]+)-\}\}\s*={1,3}\s*$/i.exec(line.trim());
    if (language) {
      inEnglish = language[1].toLowerCase() === 'en';
      continue;
    }
    if (inEnglish) englishLines.push(line);
  }

  return englishLines.join('\n');
}

function russianPosFromHeading(heading: string): string | undefined {
  const lower = heading.toLowerCase();
  for (const [ru, en] of RU_PARTS_OF_SPEECH) {
    if (lower.includes(ru)) return en;
  }
  return undefined;
}

function russianPosFromTemplate(line: string): string | undefined {
  const match = /\{\{\s*(сущ|гл|глаг|прил|нар|мест|числ|предл|союз|част|межд|фраз)\s+en\b/i.exec(
    line
  );
  if (!match) return undefined;
  return RU_TEMPLATE_POS[match[1].toLowerCase()];
}

function parseRussianWiktionaryEnglish(english: string): WiktionaryParsed {
  const groupsByPos = new Map<string, string[]>();
  const seen = new Set<string>();
  let mainTranslation: string | undefined;
  let ipa: string | undefined;
  let currentPos: string | undefined;
  let inMeaning = false;

  const addTerm = (term: string, pos?: string) => {
    if (!isValidRussianTranslation(term)) return;
    const key = term.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    if (!mainTranslation) mainTranslation = term;
    const posKey = (pos ?? 'meaning').toLowerCase();
    let bucket = groupsByPos.get(posKey);
    if (!bucket) {
      bucket = [];
      groupsByPos.set(posKey, bucket);
    }
    bucket.push(term);
  };

  for (const rawLine of english.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const heading = /^(={2,6})\s*(.*?)\s*\1\s*$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const label = heading[2];
      if (level === 2) {
        currentPos = russianPosFromHeading(label);
        inMeaning = false;
      } else if (/значени/i.test(label)) {
        inMeaning = true;
      } else if (
        /синонимы|антонимы|гиперонимы|гипонимы|родственные|этимология|произношение|фразеологизм|библиограф|морфолог/i.test(
          label
        )
      ) {
        inMeaning = false;
      }
      continue;
    }

    if (!ipa) {
      const transcription = /\{\{\s*transcriptions?\s*\|\s*([^|}]+)/i.exec(line);
      if (transcription) {
        const value = transcription[1].trim().replace(/^\/+|\/+$/g, '');
        if (value && !/\.(?:ogg|wav|mp3|oga)$/i.test(value)) ipa = value;
      }
    }

    if (!currentPos) {
      const templatePos = russianPosFromTemplate(line);
      if (templatePos) currentPos = templatePos;
    }

    if (!inMeaning || !/^#\s+/.test(line)) continue;

    const withoutExample = line.split('{{пример')[0];
    // Parenthetical notes often contain links to related words
    // (e.g. "[[берег]] ([[река|реки]] или [[озеро|озера]])") — they are not
    // translations of the headword, so strip them before extracting links.
    const cleaned = withoutExample
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/\([^()]*\)/g, ' ');

    const linkedTerms: string[] = [];
    const linkPattern = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g;
    let linkMatch = linkPattern.exec(cleaned);
    while (linkMatch) {
      const raw = (linkMatch[2] ?? linkMatch[1] ?? '').trim();
      const term = cleanRussianTranslation(raw);
      if (isValidRussianTranslation(term)) linkedTerms.push(term);
      linkMatch = linkPattern.exec(cleaned);
    }

    if (linkedTerms.length > 0) {
      for (const term of linkedTerms) addTerm(term, currentPos);
      continue;
    }

    const plain = cleanRussianTranslation(cleaned.replace(/^#\s+/, ''))
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!plain) continue;

    for (const part of plain.split(/[,;]\s*/)) {
      const term = part.replace(/^[-–—\s]+|[-–—\s]+$/g, '').trim();
      if (term && term.split(/\s+/).length <= 5) addTerm(term, currentPos);
    }
  }

  const groups: DictionaryTranslationGroup[] = [];
  for (const [posKey, translations] of groupsByPos) {
    groups.push({
      partOfSpeech: posKey === 'meaning' ? undefined : posKey,
      translations,
    });
  }

  return {
    groups,
    mainTranslation,
    ipa,
    hasTranslationSubpage: false,
  };
}

const russianEntryCache = new Map<string, Promise<WiktionaryEntry>>();

async function lookupRussianEntry(title: string): Promise<WiktionaryEntry> {
  const key = normalizeDictionaryQuery(title).toLowerCase();
  if (!key) return { translations: [] };

  const cached = russianEntryCache.get(key);
  if (cached) return cached;

  const promise = (async (): Promise<WiktionaryEntry> => {
    const wikitext = await fetchWiktionaryWikitext(RU_WIKTIONARY_API, key);
    if (!wikitext) return { translations: [] };
    const english = extractRussianWiktionaryEnglish(wikitext);
    if (!english) return { translations: [] };
    const parsed = parseRussianWiktionaryEnglish(english);
    const groups = mergeTranslationGroups(parsed.groups);
    return {
      translations: groups,
      mainTranslation: groups[0]?.translations[0] ?? parsed.mainTranslation,
      ipa: parsed.ipa,
    };
  })().catch((): WiktionaryEntry => ({ translations: [] }));

  russianEntryCache.set(key, promise);
  return promise;
}

function mergeEntries(...entries: WiktionaryEntry[]): WiktionaryEntry {
  const translations = mergeTranslationGroups(...entries.map((entry) => entry.translations));
  return {
    translations,
    mainTranslation:
      translations[0]?.translations[0] ??
      entries.find((entry) => entry.mainTranslation)?.mainTranslation,
    ipa: entries.find((entry) => entry.ipa)?.ipa,
    lemma: entries.find((entry) => entry.lemma)?.lemma,
  };
}

const dictionaryCache = new Map<string, Promise<WiktionaryEntry>>();

const MAX_DICTIONARY_TRANSLATIONS = 12;
const MAX_TRANSLATIONS_PER_POS = 8;

/** Keeps the pop-up compact while preserving the most common meanings. */
function limitTranslationGroups(
  groups: DictionaryTranslationGroup[]
): DictionaryTranslationGroup[] {
  const result: DictionaryTranslationGroup[] = [];
  let total = 0;
  for (const group of groups) {
    if (total >= MAX_DICTIONARY_TRANSLATIONS) break;
    const remaining = MAX_DICTIONARY_TRANSLATIONS - total;
    const translations = group.translations.slice(
      0,
      Math.min(MAX_TRANSLATIONS_PER_POS, remaining)
    );
    if (translations.length === 0) continue;
    result.push({ ...group, translations });
    total += translations.length;
  }
  return result;
}

async function lookupDictionaryEntry(text: string): Promise<WiktionaryEntry> {
  const query = normalizeDictionaryQuery(text);
  if (!query || query.length > 60) return { translations: [] };

  const key = query.toLowerCase();
  const cached = dictionaryCache.get(key);
  if (cached) return cached;

  const promise = (async (): Promise<WiktionaryEntry> => {
    // Both static dictionaries are queried in parallel so a slow one never
    // delays the result of the other.
    const englishPromise = lookupEnglishEntry(key);
    const russianExactPromise = lookupRussianEntry(key);

    const english = await englishPromise;
    const russianExact = await russianExactPromise;

    let russianLemma: WiktionaryEntry = { translations: [] };
    if (english.lemma) {
      const lemmaKey = normalizeDictionaryQuery(english.lemma).toLowerCase();
      if (lemmaKey && lemmaKey !== key) {
        russianLemma = await lookupRussianEntry(lemmaKey);
      }
    }

    const russian = mergeEntries(russianExact, russianLemma);
    const merged = mergeEntries(english, russian);
    return {
      translations: limitTranslationGroups(merged.translations),
      mainTranslation:
        merged.translations[0]?.translations[0] ??
        english.mainTranslation ??
        russian.mainTranslation,
      ipa: english.ipa ?? russian.ipa,
      lemma: english.lemma,
    };
  })().catch((): WiktionaryEntry => ({ translations: [] }));

  dictionaryCache.set(key, promise);
  return promise;
}

/**
 * Returns several Russian translations of an English word/phrase (grouped by
 * part of speech) from the static Wiktionary dictionaries.
 */
export async function lookupDictionaryTranslations(
  text: string
): Promise<DictionaryTranslationGroup[]> {
  const entry = await lookupDictionaryEntry(text);
  return entry.translations;
}

// ---------------------------------------------------------------------------
// Machine translation providers (sentences/passages only)
// ---------------------------------------------------------------------------

function baseFor(proxyBase: string | undefined, direct: string): string {
  return proxyBase?.replace(/\/$/, '') || direct;
}

async function translateWithDeepL(
  text: string,
  key: string,
  proxyBase?: string
): Promise<string> {
  const response = await fetchWithTimeout(
    `${baseFor(proxyBase, 'https://api-free.deepl.com')}/v2/translate`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `DeepL-Auth-Key ${key}`,
      },
      body: JSON.stringify({
        text: [text],
        source_lang: SOURCE.toUpperCase(),
        target_lang: TARGET.toUpperCase(),
      }),
    }
  );

  if (response.status === 429 || response.status === 456) {
    throw new ProviderError('quota', 'DeepL quarterly/monthly quota reached');
  }
  if (!response.ok) {
    throw new ProviderError('http', `DeepL responded ${response.status}`);
  }

  const data = (await response.json()) as { translations?: Array<{ text?: string }> };
  const translated = data.translations?.[0]?.text;
  if (!translated) throw new ProviderError('malformed', 'DeepL returned no translation');
  return translated;
}

async function translateWithYandex(
  text: string,
  key: string,
  proxyBase?: string
): Promise<string> {
  const url = new URL(
    `${baseFor(proxyBase, 'https://translate.yandex.net')}/api/v1.5/tr.json/translate`
  );
  url.searchParams.set('key', key);
  url.searchParams.set('lang', `${SOURCE}-${TARGET}`);
  url.searchParams.set('format', 'plain');
  url.searchParams.set('text', text);

  const response = await fetchWithTimeout(url.toString());
  if ([401, 403, 429].includes(response.status)) {
    throw new ProviderError('quota', `Yandex responded ${response.status}`);
  }
  if (!response.ok) {
    throw new ProviderError('http', `Yandex responded ${response.status}`);
  }

  const data = (await response.json()) as { code?: number; text?: string[] };
  if (data.code && data.code !== 200) {
    throw new ProviderError('quota', `Yandex error ${data.code}`);
  }
  const translated = data.text?.[0];
  if (!translated) throw new ProviderError('malformed', 'Yandex returned no translation');
  return translated;
}

/**
 * Keyless Google Translate endpoint. Unlike translation-memory APIs it
 * translates the whole sentence in context and returns clean Russian.
 */
async function translateWithGoogle(text: string): Promise<string> {
  const url = new URL('https://translate.googleapis.com/translate_a/single');
  url.searchParams.set('client', 'gtx');
  url.searchParams.set('sl', SOURCE);
  url.searchParams.set('tl', TARGET);
  url.searchParams.append('dt', 't');
  url.searchParams.set('dj', '1');
  url.searchParams.set('q', text);

  const response = await fetchWithTimeout(url.toString(), {}, 7_000);
  if (!response.ok) {
    throw new ProviderError('http', `Google responded ${response.status}`);
  }

  const data = (await response.json()) as {
    sentences?: Array<{ trans?: string }>;
  };
  const translated = (data.sentences ?? [])
    .map((sentence) => sentence.trans ?? '')
    .join('')
    .trim();
  if (!translated) throw new ProviderError('malformed', 'Google returned no translation');
  return translated;
}

async function translateWithMyMemory(text: string, proxyBase?: string): Promise<string> {
  const url = new URL(
    `${baseFor(proxyBase, 'https://api.mymemory.translated.net')}/get`
  );
  url.searchParams.set('q', text);
  url.searchParams.set('langpair', `${SOURCE}|${TARGET}`);

  const response = await fetchWithTimeout(url.toString());
  if (!response.ok) {
    throw new ProviderError('http', `MyMemory responded ${response.status}`);
  }

  const data = (await response.json()) as {
    responseData?: { translatedText?: string };
  };
  const translated = data.responseData?.translatedText;
  if (!translated || /MYMEMORY WARNING/i.test(translated)) {
    throw new ProviderError('malformed', 'MyMemory returned no usable translation');
  }
  return translated;
}

// ---------------------------------------------------------------------------
// Public cascade
// ---------------------------------------------------------------------------

const sentenceTranslationCache = new Map<string, Promise<TranslationResult>>();

function normalizeForComparison(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function isValidMachineTranslation(source: string, translated: string): boolean {
  const normalizedSource = normalizeForComparison(source);
  const normalizedTranslated = normalizeForComparison(translated);
  if (!normalizedTranslated || normalizedTranslated === normalizedSource) return false;

  // English source must come back in Russian script.
  if (/[A-Za-z]/.test(source) && !CYRILLIC_RE.test(translated)) return false;

  // Reject translation-memory junk that echoes the whole source at the end.
  if (
    normalizedTranslated.endsWith(normalizedSource) &&
    normalizedTranslated.length > normalizedSource.length + 2
  ) {
    return false;
  }

  return true;
}

async function translateSentenceWithProviders(
  trimmed: string,
  options: TranslationOptions
): Promise<TranslationResult> {
  const log = await refreshMonthlyLimits();
  const errors: string[] = [];

  const record = async (
    provider: TranslationProvider,
    translated: string
  ): Promise<TranslationResult> => {
    if (!isValidMachineTranslation(trimmed, translated)) {
      throw new ProviderError('malformed', `${provider} returned an invalid translation`);
    }
    log.lastProvider = provider;
    log.lastError = undefined;
    await saveApiLog(log);
    return {
      text: translated,
      provider,
      dictionaryTranslations: [],
    };
  };

  // 1) DeepL — 500k chars/month on the free tier.
  if (options.deeplKey && !log.limits.deepl.limitReached) {
    try {
      const translated = await translateWithDeepL(trimmed, options.deeplKey, options.proxyBase);
      log.lastDeepLUsageDate = Date.now();
      log.totalDeepLChars += trimmed.length;
      return await record('deepl', translated);
    } catch (error) {
      if (error instanceof ProviderError && error.kind === 'quota') {
        log.limits.deepl.limitReached = true;
      }
      errors.push(`DeepL: ${(error as Error).message}`);
      log.lastError = errors.join(' | ');
      await saveApiLog(log);
    }
  }

  // 2) Yandex — generally the best free option for Russian.
  if (options.yandexKey && !log.limits.yandex.limitReached) {
    try {
      const translated = await translateWithYandex(trimmed, options.yandexKey, options.proxyBase);
      return await record('yandex', translated);
    } catch (error) {
      if (error instanceof ProviderError && error.kind === 'quota') {
        log.limits.yandex.limitReached = true;
      }
      errors.push(`Yandex: ${(error as Error).message}`);
      log.lastError = errors.join(' | ');
      await saveApiLog(log);
    }
  }

  // 3) Google — keyless, handles whole sentences in context.
  if (!log.limits.google.limitReached) {
    try {
      const translated = await translateWithGoogle(trimmed);
      return await record('google', translated);
    } catch (error) {
      errors.push(`Google: ${(error as Error).message}`);
      log.lastError = errors.join(' | ');
      await saveApiLog(log);
    }
  }

  // 4) MyMemory — last resort fallback.
  try {
    const translated = await translateWithMyMemory(trimmed, options.proxyBase);
    return await record('mymemory', translated);
  } catch (error) {
    errors.push(`MyMemory: ${(error as Error).message}`);
    log.lastError = errors.join(' | ');
    await saveApiLog(log);
    throw new Error('No translation available.');
  }
}

export async function translateText(
  text: string,
  options: TranslationOptions = {}
): Promise<TranslationResult> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Nothing to translate.');

  const isSingleToken = !/\s/.test(trimmed);
  const dictionaryQuery = normalizeDictionaryQuery(trimmed);

  // Words and short phrases: static dictionaries only.
  if (isDictionaryLookupCandidate(trimmed)) {
    const dictionary = await lookupDictionaryEntry(dictionaryQuery);
    if (dictionary.mainTranslation) {
      return {
        text: dictionary.mainTranslation,
        provider: 'wiktionary',
        ipa: dictionary.ipa,
        lemma: dictionary.lemma,
        dictionaryTranslations: dictionary.translations,
      };
    }
  }

  // A single word is never sent to a machine translator. If neither static
  // dictionary has it, report that instead of showing guessed garbage.
  if (isSingleToken) {
    throw new Error('No dictionary translation found.');
  }

  // Multi-word sentences/passages: translate the whole text in context.
  const cacheKey = normalizeForComparison(trimmed);
  const cached = sentenceTranslationCache.get(cacheKey);
  if (cached) return cached;

  const promise = translateSentenceWithProviders(trimmed, options).catch((error) => {
    sentenceTranslationCache.delete(cacheKey);
    throw error;
  });
  sentenceTranslationCache.set(cacheKey, promise);
  return promise;
}
