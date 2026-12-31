/** The text a reader sees: everything but the furigana above it. */
export function shownTextNodes(node: Node): Text[] {
  if (node instanceof Text) return [node];
  if (node instanceof Element && node.matches('rt, rp')) return [];
  return Array.from(node.childNodes).flatMap(shownTextNodes);
}

export function shownTextRange(nodes: readonly Text[], start: number, end: number): Range {
  const nodeStarts = nodes.map((_, index) => nodes.slice(0, index).reduce((length, node) => length + node.data.length, 0));
  const startIndex = nodes.findIndex((node, index) => start < nodeStarts[index] + node.data.length);
  const endIndex = nodes.findIndex((node, index) => end <= nodeStarts[index] + node.data.length);
  const range = document.createRange();
  range.setStart(nodes[startIndex], start - nodeStarts[startIndex]);
  range.setEnd(nodes[endIndex], end - nodeStarts[endIndex]);
  return range;
}

/** One range per text node, so that a highlight leaves out the furigana between them. */
export function shownTextRanges(nodes: readonly Text[], start: number, end: number): Range[] {
  return nodes.flatMap((node, index) => {
    const nodeStart = nodes.slice(0, index).reduce((length, earlier) => length + earlier.data.length, 0);
    const from = Math.max(start - nodeStart, 0);
    const to = Math.min(end - nodeStart, node.data.length);
    return from < to ? [shownTextRange([node], from, to)] : [];
  });
}

/** False in browsers without the CSS highlight registry, which show the text unmarked. */
export function canHighlightText(): boolean {
  return typeof CSS !== 'undefined' && 'highlights' in CSS;
}
