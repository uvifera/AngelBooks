import React from 'react';
import { extractSentenceAtOffset, extractSentenceContaining } from './sentences';

export interface UnderlineOptions {
  className?: string;
  accent?: string;
  onWordClick?: (word: string, contextSentence?: string) => void;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const BLOCK_SELECTOR = 'p, li, blockquote, h1, h2, h3, h4, h5, h6';

function sentenceForClickedElement(
  element: HTMLElement,
  word: string,
  fallbackText: string
): string {
  const block = element.closest<HTMLElement>(BLOCK_SELECTOR);
  const blockText = block?.textContent ?? fallbackText;
  if (block) {
    try {
      const range = document.createRange();
      range.selectNodeContents(block);
      range.setEnd(element, 0);
      return extractSentenceAtOffset(blockText, range.toString().length);
    } catch {
      // Fall back to text matching if the DOM range is unavailable.
    }
  }
  return extractSentenceContaining(blockText, word);
}

interface CachedWordPattern {
  source: string;
}

const patternCache = new WeakMap<readonly string[], CachedWordPattern>();

function getWordPattern(knownWords: string[]): RegExp | null {
  let cached = patternCache.get(knownWords);
  if (!cached) {
    const words = Array.from(
      new Set(
        knownWords
          .map((word) => word.trim().toLowerCase())
          .filter((word) => word.length > 0)
      )
    ).sort((a, b) => b.length - a.length);
    cached = {
      source: words.length > 0 ? `\\b(${words.map(escapeRegExp).join('|')})\\b` : '',
    };
    patternCache.set(knownWords, cached);
  }
  return cached.source ? new RegExp(cached.source, 'gi') : null;
}

/**
 * Renders `text` as React nodes, wrapping every saved dictionary word (and its
 * inflected forms / multi-word phrases) in an underlined clickable span.
 */
export function renderUnderlinedText(
  text: string,
  knownWords: string[],
  options: UnderlineOptions = {}
): React.ReactNode {
  const pattern = text ? getWordPattern(knownWords) : null;
  if (!pattern) return <>{text}</>;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let nodeKey = 0;
  let match = pattern.exec(text);
  while (match !== null) {
    const matchedText = match[1] ?? match[0];
    if (match.index > lastIndex) {
      nodes.push(<React.Fragment key={nodeKey++}>{text.slice(lastIndex, match.index)}</React.Fragment>);
    }
    nodes.push(
      <span
        key={nodeKey++}
        role="button"
        tabIndex={0}
        className={
          options.className ??
          'cursor-pointer underline decoration-accent decoration-1 underline-offset-4 transition-opacity hover:opacity-80'
        }
        onClick={(event) => {
          options.onWordClick?.(
            matchedText,
            sentenceForClickedElement(event.currentTarget, matchedText, text)
          );
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            options.onWordClick?.(
              matchedText,
              sentenceForClickedElement(event.currentTarget, matchedText, text)
            );
          }
        }}
      >
        {matchedText}
      </span>
    );
    lastIndex = match.index + match[0].length;
    if (match[0].length === 0) pattern.lastIndex += 1;
    match = pattern.exec(text);
  }
  if (lastIndex < text.length) {
    nodes.push(<React.Fragment key={nodeKey++}>{text.slice(lastIndex)}</React.Fragment>);
  }
  return <>{nodes}</>;
}
