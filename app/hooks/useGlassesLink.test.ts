import { describe, expect, it } from 'vitest';
import { linesForReader } from './useGlassesLink';

const UNITS = [
  { globalIndex: 0, main: '原文。', sub: '言い換え。' },
  { globalIndex: 1, main: '二つ目。', sub: null },
];

describe('linesForReader', () => {
  it('Test_linesForReader_StoppedReader_ClearsTheGlasses', () => {
    expect(linesForReader(UNITS, -1, 'main')).toBeNull();
  });

  it('Test_linesForReader_BothMode_ShowsTheOriginal', () => {
    expect(linesForReader(UNITS, 0, 'both')?.current).toBe('原文。');
  });

  it('Test_linesForReader_SubMode_ShowsTheRephrase', () => {
    expect(linesForReader(UNITS, 0, 'sub')?.current).toBe('言い換え。');
  });
});
