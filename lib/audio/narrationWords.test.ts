import { describe, expect, it } from 'vitest';
import type { NarrationWord } from '@/lib/types';
import { parseNarrationWords, spokenSpanAt, visibleCharacterIndex } from './narrationWords';

// 愛は | 技術 だろうか
const WORDS: NarrationWord[] = [[0, 1, 1], [1, 1.2, 0], [2, 1.5, 1], [4, 2, 0]];

describe('spokenSpanAt', () => {
  it('marks nothing before the first word', () => {
    expect(spokenSpanAt(WORDS, 'phrase', 0.9)).toBeNull();
  });

  it('marks a whole phrase while any of its words is read', () => {
    expect(spokenSpanAt(WORDS, 'phrase', 1.3)).toStrictEqual({ from: 0, to: 2 });
  });

  it('marks one word at a time in word mode', () => {
    expect(spokenSpanAt(WORDS, 'word', 1.3)).toStrictEqual({ from: 1, to: 2 });
  });

  it('moves on at the exact start of the next part', () => {
    expect(spokenSpanAt(WORDS, 'phrase', 1.5)).toStrictEqual({ from: 2, to: Infinity });
  });

  it('keeps the last part marked until the unit ends', () => {
    expect(spokenSpanAt(WORDS, 'word', 60)).toStrictEqual({ from: 4, to: Infinity });
  });

  it('marks nothing when the highlight is off', () => {
    expect(spokenSpanAt(WORDS, 'off', 1.3)).toBeNull();
  });
});

describe('parseNarrationWords', () => {
  it('keeps well-formed words', () => {
    expect(parseNarrationWords([[0, 1, 1], [2, 1.5, 0]])).toStrictEqual([[0, 1, 1], [2, 1.5, 0]]);
  });

  it.each([
    ['a cue without words', undefined],
    ['an empty list', []],
    ['a missing phrase flag', [[0, 1]]],
    ['a negative offset', [[-1, 1, 1]]],
    ['a time that is not a number', [[0, '1', 1]]],
    ['one bad word among good ones', [[0, 1, 1], null]],
  ])('gives none for %s', (_case, value) => {
    expect(parseNarrationWords(value)).toBeUndefined();
  });
});

describe('visibleCharacterIndex', () => {
  it.each([
    [0, 1],
    [1, 2],
    [2, 4],
  ])('finds visible character %i past the whitespace', (visibleOffset, index) => {
    expect(visibleCharacterIndex('　愛は\n技術', visibleOffset)).toBe(index);
  });

  it('counts a character stored as two code units once', () => {
    expect(visibleCharacterIndex('𠮟る', 1)).toBe(2);
  });

  it('gives the text length past the last character', () => {
    expect(visibleCharacterIndex('愛は ', Infinity)).toBe(3);
  });
});
