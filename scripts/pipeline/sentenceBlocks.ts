// The reader shows one original and its rewrite per block, so a long paragraph is cut at its
// sentence ends into blocks short enough to read next to their rewrite.
const MAX_BLOCK_CHARS = 90;
const MAX_SENTENCES_PER_BLOCK = 2;
// A quotation is kept whole unless its sentence is longer than this.
const LONG_SENTENCE_CHARS = 120;

// Closing brackets and footnote marks after the punctuation belong to the sentence they end.
const SENTENCE_END_PATTERN = /[。？！?!]+((?:[」』）)》〉】〟”］]|<sup>[^<]*<\/sup>|\\?\*\d+|[［[][\d０-９]+[］\]])*)/g;
// Books put a full-width space after ？ and ！ even when the sentence runs on (「なぜ？　と思った」),
// so the words that only begin with と are named: they open a new sentence.
const CONTINUES_SENTENCE_PATTERN = /^\s*(?:[、。]|と(?!りあえず|にかく|もかく|ころ|ても|いうわけ|なり|んだ|きどき|もに)|って|っと|なんて)/;
const OPENING_BRACKETS = '「『（(《〈【〝“［';
const CLOSING_BRACKETS = '」』）)》〉】〟”］';

interface Block {
  text: string;
  sentenceCount: number;
}

// A closing bracket without its opening one (a quotation cut by a page break) counts as nothing.
function bracketDepth(text: string): number {
  return [...text].reduce((depth, character) => {
    if (OPENING_BRACKETS.includes(character)) return depth + 1;
    if (CLOSING_BRACKETS.includes(character)) return Math.max(0, depth - 1);
    return depth;
  }, 0);
}

function isSentenceEnd(text: string, match: RegExpExecArray): boolean {
  const [ending, closing] = match;
  const following = text.slice(match.index + ending.length);
  const canRunOn = closing !== '' || !ending.startsWith('。');
  return !(canRunOn && CONTINUES_SENTENCE_PATTERN.test(following));
}

function cutAt(text: string, ends: readonly number[]): string[] {
  return [0, ...ends]
    .map((begin, index) => text.slice(begin, ends[index]))
    .filter((sentence) => sentence.trim() !== '');
}

function splitSentences(text: string): string[] {
  const sentenceEnds = [...text.matchAll(SENTENCE_END_PATTERN)].filter((match) => isSentenceEnd(text, match));
  const endOf = (match: RegExpExecArray) => match.index + match[0].length;
  const endsOutsideQuotes = sentenceEnds.filter((match) => bracketDepth(text.slice(0, match.index)) === 0);
  return cutAt(text, endsOutsideQuotes.map(endOf)).flatMap((sentence) => {
    if (sentence.length <= LONG_SENTENCE_CHARS) return [sentence];
    const innerEnds = [...sentence.matchAll(SENTENCE_END_PATTERN)].filter((match) => isSentenceEnd(sentence, match));
    return cutAt(sentence, innerEnds.map(endOf));
  });
}

/** Cuts a paragraph into blocks of one or two sentences; a short quotation counts as part of its sentence. Only whitespace between blocks is dropped. */
export function splitIntoBlocks(paragraph: string): string[] {
  return splitSentences(paragraph)
    .reduce<Block[]>((blocks, sentence) => {
      const last = blocks.at(-1);
      const fitsInLast = last !== undefined && last.sentenceCount < MAX_SENTENCES_PER_BLOCK && (last.text + sentence).trim().length <= MAX_BLOCK_CHARS;
      if (!fitsInLast) return [...blocks, { text: sentence, sentenceCount: 1 }];
      return [...blocks.slice(0, -1), { text: last.text + sentence, sentenceCount: last.sentenceCount + 1 }];
    }, [])
    .map((block) => block.text.trim());
}
