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
   * provider (MyMemory allows it; DeepL/Yandex usually need a proxy).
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

/** Never let a stalled provider leave the pop-up spinning forever. */
async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 10_000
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

/**
 * DeepL and Yandex quotas reset monthly. This runs at app launch and before
 * every translation. Whenever the stored `YYYY-MM` differs from the current
 * month it clears every `limitReached` flag, so the first request of a new
 * month automatically retries DeepL — no user action needed.
 */
export async function refreshMonthlyLimits(): Promise<ApiLog> {
  const log = await getApiLog();
  const current = monthKey();

  if (log.lastResetMonth !== current) {
    log.limits = {
      deepl: { limitReached: false },
      yandex: { limitReached: false },
      mymemory: { limitReached: false },
    };
    log.lastResetMonth = current;
    log.lastError = undefined;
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
// Static dictionary (English Wiktionary) — Russian translations for words
// ---------------------------------------------------------------------------

const WIKTIONARY_API = 'https://en.wiktionary.org/w/api.php';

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
}

const wiktionaryCache = new Map<string, Promise<WiktionaryEntry>>();

function isDictionaryLookupCandidate(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 60) return false;
  if (!/^[A-Za-z][A-Za-z'’\- ]*$/.test(trimmed)) return false;
  return trimmed.split(/\s+/).length <= 4;
}

async function fetchWiktionaryWikitext(title: string): Promise<string | null> {
  try {
    const url = new URL(WIKTIONARY_API);
    url.searchParams.set('action', 'parse');
    url.searchParams.set('page', title);
    url.searchParams.set('prop', 'wikitext');
    url.searchParams.set('format', 'json');
    url.searchParams.set('origin', '*');
    url.searchParams.set('redirects', '1');

    const response = await fetchWithTimeout(url.toString(), {}, 4_500);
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

function extractEnglishWikitext(wikitext: string): string {
  const startMatch = /^==\s*English\s*==\s*$/m.exec(wikitext);
  if (!startMatch) return '';
  const start = startMatch.index + startMatch[0].length;
  const rest = wikitext.slice(start);
  const nextLanguage = /^==\s*[^=\s][^=]*\s*==\s*$/m.exec(rest);
  return nextLanguage ? rest.slice(0, nextLanguage.index) : rest;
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
    /\{\{\s*(t[^|}]*)\|\s*ru\s*\|\s*((?:\[\[[^\]]*\]\]|[^|}])+)[^}]*\}\}/gi;
  let match = pattern.exec(line);
  while (match) {
    const templateName = match[1].trim().toLowerCase();
    if (!templateName.includes('needed') && !templateName.includes('wanted')) {
      const term = cleanRussianTranslation(match[2]);
      if (term) terms.push(term);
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
        const key = term.toLowerCase();
        if (!term || seen.has(key)) continue;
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

  const lemmaPatterns = [
    /\{\{\s*plural of\s*\|\s*en\s*\|\s*([^|}]+)/i,
    /\{\{\s*inflection of\s*\|\s*en\s*\|\s*([^|}]+)/i,
    /\{\{\s*(?:en-)?(?:third-person singular|ing form|past|past participle|present participle|simple past) of\s*\|\s*(?:en\|)?\s*([^|}]+)/i,
    /\{\{\s*alternative form of\s*\|\s*en\s*\|\s*([^|}]+)/i,
  ];
  let lemma: string | undefined;
  for (const pattern of lemmaPatterns) {
    const match = pattern.exec(english);
    if (match?.[1]) {
      lemma = match[1].trim();
      break;
    }
  }

  return { groups, mainTranslation, ipa, hasTranslationSubpage, lemma };
}

async function fetchParsedWiktionaryPage(title: string): Promise<WiktionaryParsed | null> {
  const wikitext = await fetchWiktionaryWikitext(title);
  if (!wikitext) return null;
  const english = extractEnglishWikitext(wikitext);
  if (!english) return null;

  const parsed = parseEnglishWiktionary(english);
  if (parsed.hasTranslationSubpage) {
    const subWikitext = await fetchWiktionaryWikitext(`${title}/translations`);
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

async function fetchWiktionaryEntryByTitle(title: string): Promise<WiktionaryEntry> {
  const parsed = await fetchParsedWiktionaryPage(title);
  if (!parsed) return { translations: [] };

  let groups = parsed.groups;
  let ipa = parsed.ipa;

  if (groups.length === 0 && parsed.lemma) {
    const lemmaTitle = parsed.lemma.trim().toLowerCase();
    if (lemmaTitle && lemmaTitle !== title) {
      const lemmaParsed = await fetchParsedWiktionaryPage(lemmaTitle);
      if (lemmaParsed) {
        groups = lemmaParsed.groups;
        if (!ipa) ipa = lemmaParsed.ipa;
      }
    }
  }

  groups = mergeTranslationGroups(groups);
  return {
    translations: groups,
    mainTranslation: groups[0]?.translations[0] ?? parsed.mainTranslation,
    ipa,
  };
}

async function lookupWiktionaryEntry(text: string): Promise<WiktionaryEntry> {
  const trimmed = text.trim();
  if (!isDictionaryLookupCandidate(trimmed)) return { translations: [] };

  const title = trimmed.toLowerCase().replace(/’/g, "'");
  const cached = wiktionaryCache.get(title);
  if (cached) return cached;

  const promise = fetchWiktionaryEntryByTitle(title).catch(
    (): WiktionaryEntry => ({ translations: [] })
  );
  wiktionaryCache.set(title, promise);
  return promise;
}

/**
 * Returns several Russian translations of an English word/phrase (grouped by
 * part of speech) from the static English Wiktionary dictionary.
 */
export async function lookupDictionaryTranslations(
  text: string
): Promise<DictionaryTranslationGroup[]> {
  const entry = await lookupWiktionaryEntry(text);
  return entry.translations;
}

// ---------------------------------------------------------------------------
// Providers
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

export async function translateText(
  text: string,
  options: TranslationOptions = {}
): Promise<TranslationResult> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Nothing to translate.');

  // Words and short phrases are translated from the static Wiktionary
  // dictionary first. Machine translators are only a fallback when the word
  // is missing from the dictionary, and for sentences/longer passages.
  if (isDictionaryLookupCandidate(trimmed)) {
    const wiktionary = await lookupWiktionaryEntry(trimmed);
    if (wiktionary.mainTranslation) {
      return {
        text: wiktionary.mainTranslation,
        provider: 'wiktionary',
        ipa: wiktionary.ipa,
        dictionaryTranslations: wiktionary.translations,
      };
    }
  }

  const log = await refreshMonthlyLimits();
  const errors: string[] = [];

  const record = async (
    provider: TranslationProvider,
    translated: string
  ): Promise<TranslationResult> => {
    const normalizedSource = trimmed.toLowerCase().replace(/\s+/g, ' ');
    const normalizedTranslated = translated.trim().toLowerCase().replace(/\s+/g, ' ');
    // Some providers echo the source text unchanged when they have no
    // translation (e.g. unusual hyphenated words). Treat that as a failure so
    // the next provider is tried instead of showing the English word as Russian.
    if (!normalizedTranslated || normalizedTranslated === normalizedSource) {
      throw new ProviderError('malformed', `${provider} returned the text unchanged`);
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

  // 3) MyMemory — always available, no key required.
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
