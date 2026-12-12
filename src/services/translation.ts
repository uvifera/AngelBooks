import { getApiLog, monthKey, saveApiLog } from '../data/db';
import type { ApiLog, TranslationProvider } from '../types';

export interface TranslationResult {
  text: string;
  provider: TranslationProvider;
  ipa?: string;
  definition?: string;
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

  const log = await refreshMonthlyLimits();
  // Start IPA/definition lookup in parallel so a slow dictionary API never
  // delays the translation itself (it is capped at 4 s).
  const dictionaryPromise = lookupDictionary(trimmed);
  const errors: string[] = [];

  const record = async (
    provider: TranslationProvider,
    translated: string
  ): Promise<TranslationResult> => {
    const dictionary = await dictionaryPromise;
    log.lastProvider = provider;
    log.lastError = undefined;
    await saveApiLog(log);
    return { text: translated, provider, ...dictionary };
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
    throw new Error('All translation services failed.');
  }
}
