import { visibleCharacterIndex, type SpokenSpan } from '@/lib/audio/narrationWords';
import type { PlayPart } from '@/lib/types';
import { canHighlightText, shownTextNodes, shownTextRanges } from './shownText';

// Styled by ::highlight(spoken-text) in app/globals.css.
const SPOKEN_TEXT_HIGHLIGHT = 'spoken-text';
// Where the line being read lands after a scroll, as a share of the screen height.
const FOLLOWED_LINE_POSITION = 0.3;

/** A unit's text being read: its original, or the やさしく text below it. */
export interface SpokenText {
  unitIndex: number;
  part: PlayPart;
}

/** The element holding the text, or null while its page or its やさしく panel is closed. */
function spokenTextElement({ unitIndex, part }: SpokenText): Element | null {
  const textSelector = part === 'sub' ? '.sub-item-text' : '.head-text';
  return document.querySelector(`[data-global-index="${unitIndex}"] ${textSelector}`);
}

/** Calls back when the text being read is replaced (furigana, translation, AI explanation), which drops its mark. */
export function watchSpokenText(spokenText: SpokenText, onReplaced: () => void): () => void {
  const itemText = spokenTextElement(spokenText);
  if (!itemText) return () => {};
  const observer = new MutationObserver(onReplaced);
  observer.observe(itemText, { childList: true, subtree: true, characterData: true });
  return () => observer.disconnect();
}

export function clearSpokenText(): void {
  if (canHighlightText()) CSS.highlights.delete(SPOKEN_TEXT_HIGHLIGHT);
}

/** Marks the part of a unit being read. Returns its ranges, none when that text is not on the page. */
export function markSpokenText(spokenText: SpokenText, span: SpokenSpan): Range[] {
  clearSpokenText();
  const itemText = spokenTextElement(spokenText);
  // A translation stands in for the original, so the word offsets do not fit it.
  if (!itemText || !canHighlightText() || itemText.querySelector('[data-translation]')) return [];

  const nodes = shownTextNodes(itemText).filter((node) => !node.parentElement?.closest('[data-book-image]'));
  const text = nodes.map((node) => node.data).join('');
  const start = visibleCharacterIndex(text, span.from);
  const end = text.slice(0, visibleCharacterIndex(text, span.to)).trimEnd().length;
  const ranges = shownTextRanges(nodes, start, end);
  CSS.highlights.set(SPOKEN_TEXT_HIGHLIGHT, new Highlight(...ranges));
  return ranges;
}

function isOnScreen(range: Range): boolean {
  const { top, bottom } = range.getBoundingClientRect();
  return bottom > 0 && top < window.innerHeight;
}

/**
 * Scrolls on when the reading runs below the screen or behind the audio bar. A reader who has
 * scrolled away from the previous part is looking at something else and is left there.
 */
export function followSpokenText(previous: readonly Range[], current: readonly Range[], bottomInsetPx: number): void {
  if (current.length === 0 || !previous.some(isOnScreen)) return;
  const { top } = current[0].getBoundingClientRect();
  const { bottom } = current[current.length - 1].getBoundingClientRect();
  if (bottom <= window.innerHeight - bottomInsetPx) return;
  window.scrollBy({ top: top - window.innerHeight * FOLLOWED_LINE_POSITION, behavior: 'smooth' });
}
