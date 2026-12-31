import type { NarrationWord } from '@/lib/types';

/** How much of the text is marked while the recording reads it. */
export type SpokenHighlightMode = 'phrase' | 'word' | 'off';

/** Part of a unit's text, in visible characters; the last part runs to the end of the text. */
export interface SpokenSpan {
  from: number;
  to: number;
}

function isNarrationWord(value: unknown): value is NarrationWord {
  if (!Array.isArray(value) || value.length !== 3) return false;
  const [offset, startSecs, startsPhrase] = value;
  return Number.isInteger(offset) && offset >= 0 && Number.isFinite(startSecs) && (startsPhrase === 0 || startsPhrase === 1);
}

/** The words of a stored cue, or undefined when it has none or any of them is malformed. */
export function parseNarrationWords(value: unknown): NarrationWord[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  return value.every(isNarrationWord) ? value : undefined;
}

/** The part being read at a time of the recording, or null before the first word. */
export function spokenSpanAt(words: readonly NarrationWord[], mode: SpokenHighlightMode, timeSecs: number): SpokenSpan | null {
  if (mode === 'off') return null;
  const parts = mode === 'word' ? words : words.filter(([, , startsPhrase]) => startsPhrase === 1);
  const nextIndex = parts.findIndex(([, startSecs]) => startSecs > timeSecs);
  const spokenIndex = (nextIndex === -1 ? parts.length : nextIndex) - 1;
  if (spokenIndex < 0) return null;
  return { from: parts[spokenIndex][0], to: parts[spokenIndex + 1]?.[0] ?? Infinity };
}

/**
 * Where the visible character with this number sits in the text, or the text's length past the
 * last one. The reader trims and re-spaces book text, so word offsets do not count whitespace.
 */
export function visibleCharacterIndex(text: string, visibleOffset: number): number {
  const visible = [...text.matchAll(/\S/gu)];
  return visible[visibleOffset]?.index ?? text.length;
}
