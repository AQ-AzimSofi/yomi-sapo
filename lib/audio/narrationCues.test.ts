import { afterEach, describe, expect, it, vi } from 'vitest';
import { cueOfPart, parseCue, parseSubCues } from './narrationCues';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('parseCue', () => {
  it('keeps the times and the words', () => {
    const cue = { start: 1, end: 2, words: [[0, 1, 1]] };
    expect(parseCue(cue)).toStrictEqual(cue);
  });

  it('drops only the words when those are malformed', () => {
    expect(parseCue({ start: 1, end: 2, words: [[0, 1]] })).toStrictEqual({ start: 1, end: 2 });
  });

  it.each([null, 'cue', { start: 2, end: 1 }, { start: -1, end: 1 }, { start: 1, end: NaN }])('gives null for %j', (value) => {
    expect(parseCue(value)).toBeNull();
  });
});

describe('parseSubCues', () => {
  it('reads one cue per unit', () => {
    expect(parseSubCues([{ start: 9, end: 10 }, null], 2)).toStrictEqual([{ start: 9, end: 10 }, null]);
  });

  it('gives null for a recording of the original only', () => {
    expect(parseSubCues(null, 2)).toBeNull();
  });

  it('refuses a list that does not match the units', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(parseSubCues([{ start: 9, end: 10 }], 2)).toBeNull();
  });
});

describe('cueOfPart', () => {
  const manifest = { audioUrl: 'u', unitCount: 2, cues: [{ start: 1, end: 2 }, null], subCues: [{ start: 9, end: 10 }, null] };

  it('finds the cue of each part', () => {
    expect(cueOfPart(manifest, { index: 0, part: 'main' })).toBe(manifest.cues[0]);
    expect(cueOfPart(manifest, { index: 0, part: 'sub' })).toBe(manifest.subCues[0]);
  });

  it('has no やさしく cue when only the original was recorded', () => {
    expect(cueOfPart({ ...manifest, subCues: null }, { index: 0, part: 'sub' })).toBeNull();
  });

  it('has no cue for an unrecorded unit, before playback starts, or without a recording', () => {
    expect(cueOfPart(manifest, { index: 1, part: 'main' })).toBeNull();
    expect(cueOfPart(manifest, { index: -1, part: 'main' })).toBeNull();
    expect(cueOfPart(null, { index: 0, part: 'main' })).toBeNull();
  });
});
