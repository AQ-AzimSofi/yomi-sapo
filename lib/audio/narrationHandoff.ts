import type { NarrationCue } from '@/lib/types';

// Aligned cues end and start inside the narrator's pause, so a gap this short is
// silence worth playing through; a longer one is skipped content and needs a seek.
export const MAX_PLAY_THROUGH_GAP_SECS = 3;
// timeupdate fires a few times per second, so the playhead can already be a little
// past the next cue's start when the previous cue's end is noticed.
const MAX_OVERSHOOT_SECS = 0.5;

/** Whether the recording, now at `playheadSecs`, can run on into `nextCue` without a seek. */
export function canPlayThroughInto(playheadSecs: number, nextCue: NarrationCue): boolean {
  const secsUntilStart = nextCue.start - playheadSecs;
  return secsUntilStart <= MAX_PLAY_THROUGH_GAP_SECS && -secsUntilStart <= MAX_OVERSHOOT_SECS;
}
