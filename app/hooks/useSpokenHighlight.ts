'use client';

import { useEffect, useRef } from 'react';
import type { AudioBookStatus } from '@/app/hooks/useAudioBook';
import { clearSpokenText, followSpokenText, markSpokenText, watchSpokenText } from '@/app/read/spokenTextMark';
import { spokenSpanAt, type SpokenHighlightMode } from '@/lib/audio/narrationWords';
import type { NarrationWord, PlayPart } from '@/lib/types';

interface UseSpokenHighlightOptions {
  unitIndex: number;
  /** Which text of the unit is being read. */
  part: PlayPart;
  /** That text's word times, absent when the recording has none for it. */
  words: readonly NarrationWord[] | undefined;
  mode: SpokenHighlightMode;
  status: AudioBookStatus;
  /** Seconds into the recording, or null while another voice has the turn. */
  getNarrationTime: () => number | null;
  bottomInsetPx: number;
  /** The page of the book on screen, since turning it replaces every unit. */
  page: number;
}

/** Marks the phrase or word being read, keeps it marked on pause, and scrolls along inside long units. */
export function useSpokenHighlight({
  unitIndex,
  part,
  words,
  mode,
  status,
  getNarrationTime,
  bottomInsetPx,
  page,
}: UseSpokenHighlightOptions): void {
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
      const ranges = markSpokenText({ unitIndex, part }, span);
      if (status === 'playing') followSpokenText(drawn.ranges, ranges, bottomInsetPx);
      drawn.ranges = ranges;
    };

    const followRecording = () => {
      draw(getNarrationTime());
      frameRef.current = requestAnimationFrame(followRecording);
    };

    if (status === 'playing') followRecording();
    if (status === 'paused') draw(getNarrationTime());

    const stopWatching = watchSpokenText({ unitIndex, part }, () => {
      if (drawn.from === null) return;
      drawn.from = null;
      draw(getNarrationTime());
    });

    return () => {
      stopWatching();
      cancelAnimationFrame(frameRef.current);
      clearSpokenText();
    };
  }, [unitIndex, part, words, mode, status, getNarrationTime, bottomInsetPx, page]);
}
