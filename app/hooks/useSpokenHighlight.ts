'use client';

import { useEffect, useRef } from 'react';
import type { AudioBookStatus } from '@/app/hooks/useAudioBook';
import { clearSpokenText, followSpokenText, markSpokenText } from '@/app/read/spokenTextMark';
import { spokenSpanAt, type SpokenHighlightMode } from '@/lib/audio/narrationWords';
import type { NarrationWord } from '@/lib/types';

interface UseSpokenHighlightOptions {
  unitIndex: number;
  /** The unit's word times, absent when the recording has none for it. */
  words: readonly NarrationWord[] | undefined;
  mode: SpokenHighlightMode;
  status: AudioBookStatus;
  /** Seconds into the recording, or null while something else plays. */
  getNarrationTime: () => number | null;
  bottomInsetPx: number;
  /** Changes when the page redraws the text, which drops the marked range. */
  textVersion: string;
}

/** Marks the phrase or word being read, keeps it marked on pause, and scrolls along inside long units. */
export function useSpokenHighlight({
  unitIndex,
  words,
  mode,
  status,
  getNarrationTime,
  bottomInsetPx,
  textVersion,
}: UseSpokenHighlightOptions): void {
  const lastHeardRef = useRef<{ unitIndex: number; timeSecs: number } | null>(null);
  const frameRef = useRef(0);

  useEffect(() => {
    if (!words || mode === 'off') return;
    const drawn: { from: number | null; ranges: Range[] } = { from: null, ranges: [] };

    const draw = (timeSecs: number | null) => {
      const span = timeSecs === null ? null : spokenSpanAt(words, mode, timeSecs);
      const from = span?.from ?? null;
      if (from === drawn.from) return;
      drawn.from = from;
      if (!span) {
        clearSpokenText();
        return;
      }
      const ranges = markSpokenText(unitIndex, span);
      if (status === 'playing') followSpokenText(drawn.ranges, ranges, bottomInsetPx);
      drawn.ranges = ranges;
    };

    const followRecording = () => {
      const timeSecs = getNarrationTime();
      if (timeSecs !== null) lastHeardRef.current = { unitIndex, timeSecs };
      draw(timeSecs);
      frameRef.current = requestAnimationFrame(followRecording);
    };

    if (status === 'playing') followRecording();
    // A paused recording gives its element to a silent loop, so the time comes from the last frame.
    if (status === 'paused' && lastHeardRef.current?.unitIndex === unitIndex) draw(lastHeardRef.current.timeSecs);

    return () => {
      cancelAnimationFrame(frameRef.current);
      clearSpokenText();
    };
  }, [unitIndex, words, mode, status, getNarrationTime, bottomInsetPx, textVersion]);
}
