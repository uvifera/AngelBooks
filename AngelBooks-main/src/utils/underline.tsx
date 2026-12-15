import React from 'react';

export interface UnderlineOptions {
  className?: string;
  accent?: string;
  onWordClick?: (word: string, contextSentence?: string) => void;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractSentenceContaining(fullText: string, matchText: string): string {
  const sentences = fullText
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const lower = matchText.toLowerCase();
  const found = sentences.find((s) => s.toLowerCase().includes(lower));
  return found ?? fullText.slice(0, 220);
}

/**
 * Renders `text` as React nodes, wrapping every saved dictionary word (or
 * multi-word phrase, e.g. "set up") in the Figma highlighted & underlined pill.
 */
export function renderUnderlinedText(
  text: string,
  knownWords: string[],
  options: UnderlineOptions = {}
): React.ReactNode {
  const words = Array.from(
    new Set(
      knownWords
        .map((word) => word.trim().toLowerCase())
        .filter((word) => word.length > 0)
    )
  ).sort((a, b) => b.length - a.length);

  if (words.length === 0 || !text) return <>{text}</>;

  const pattern = new RegExp(`\\b(${words.map(escapeRegExp).join('|')})\\b`, 'gi');
  const parts = text.split(pattern);

  return (
    <>
      {parts.map((part, index) => {
        if (index % 2 === 1) {
          return (
            <span
              key={index}
              role="button"
              tabIndex={0}
              className={
                options.className ??
                'inline-flex cursor-pointer items-center justify-center rounded-[5px] bg-selected px-1 text-accent underline decoration-accent decoration-1 underline-offset-4 transition-opacity hover:opacity-90'
              }
              onClick={(event) => {
                event.stopPropagation();
                options.onWordClick?.(part, extractSentenceContaining(text, part));
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  options.onWordClick?.(part, extractSentenceContaining(text, part));
                }
              }}
            >
              {part}
            </span>
          );
        }
        return <React.Fragment key={index}>{part}</React.Fragment>;
      })}
    </>
  );
}
