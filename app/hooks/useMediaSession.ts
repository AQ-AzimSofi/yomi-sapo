'use client';

import { useEffect } from 'react';
import { bindMediaSession, type AudioBookControls } from '@/lib/audio/mediaSession';

interface UseMediaSessionOptions extends AudioBookControls {
  title: string;
}

/** Lets the lock screen and headphone buttons drive the audiobook while the phone is locked. */
export function useMediaSession({ title, status, togglePlayPause, next, previous }: UseMediaSessionOptions) {
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title, artist: 'よみサポ' });
    return () => {
      navigator.mediaSession.metadata = null;
    };
  }, [title]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    return bindMediaSession(navigator.mediaSession, { status, togglePlayPause, next, previous });
  }, [status, togglePlayPause, next, previous]);
}
