import { savedWordStart, type SavedWordQuery } from '@/lib/vocabulary/sourceLink';
import { canHighlightText, shownTextNodes, shownTextRange } from './shownText';

// Styled by ::highlight(saved-word) in app/globals.css.
const SAVED_WORD_HIGHLIGHT = 'saved-word';

/**
 * Marks the saved word in its unit through the CSS highlight registry, which
 * leaves the item's DOM to React. Returns the unmarking; does nothing when the
 * unit is not on the page, the word is not shown, or the browser has no highlights.
 */
export function markSavedWord(unitIndex: number, savedWord: SavedWordQuery): () => void {
  const itemText = document.querySelector(`[data-global-index="${unitIndex}"] .head-text`);
  if (!itemText || !canHighlightText()) return () => {};

  const nodes = shownTextNodes(itemText);
  const start = savedWordStart(nodes.map((node) => node.data).join(''), savedWord);
  if (start === -1) return () => {};

  CSS.highlights.set(SAVED_WORD_HIGHLIGHT, new Highlight(shownTextRange(nodes, start, start + savedWord.word.length)));
  return () => CSS.highlights.delete(SAVED_WORD_HIGHLIGHT);
}
