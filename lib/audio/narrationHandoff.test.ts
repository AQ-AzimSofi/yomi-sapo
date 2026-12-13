import { describe, expect, it } from 'vitest';
import { canPlayThroughInto, MAX_PLAY_THROUGH_GAP_SECS } from './narrationHandoff';

const cueAt = (start: number) => ({ start, end: start + 4 });

describe('canPlayThroughInto', () => {
  it('Test_canPlayThroughInto_PlaysThroughTheNarratorsPause', () => {
    expect(canPlayThroughInto(10.1, cueAt(10.6))).toBe(true);
  });

  it('Test_canPlayThroughInto_AcceptsAGapOfExactlyTheLimit', () => {
    expect(canPlayThroughInto(10, cueAt(10 + MAX_PLAY_THROUGH_GAP_SECS))).toBe(true);
  });

  it('Test_canPlayThroughInto_SeeksOverALongerGap', () => {
    expect(canPlayThroughInto(10, cueAt(10 + MAX_PLAY_THROUGH_GAP_SECS + 0.1))).toBe(false);
  });

  it('Test_canPlayThroughInto_AcceptsASmallOvershootPastTheStart', () => {
    expect(canPlayThroughInto(10.4, cueAt(10))).toBe(true);
  });

  it('Test_canPlayThroughInto_SeeksBackWhenThePlayheadIsWellPastTheStart', () => {
    expect(canPlayThroughInto(12, cueAt(10))).toBe(false);
  });
});
