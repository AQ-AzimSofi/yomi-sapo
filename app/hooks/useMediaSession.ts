'use client';

import { useEffect, useRef } from 'react';
import { bindMediaSession, playbackStateFor, type MediaSessionStatus } from '@/lib/audio/mediaSession';

interface UseMediaSessionOptions {
  title: string;
  // Off while the audiobook is disabled or another player is speaking, so the
  // buttons then fall back to the browser's own handling of whatever is playing.
  isEnabled: boolean;
  status: MediaSessionStatus;
  togglePlayPause: () => void;
  next: () => void;
  previous: () => void;
}

/** Lets the lock screen and headphone buttons drive the audiobook while the phone is locked. */
export function useMediaSession({ title, isEnabled, status, togglePlayPause, next, previous }: UseMediaSessionOptions) {
  const statusRef = useRef(status);
  const isAvailable = isEnabled && typeof navigator !== 'undefined' && 'mediaSession' in navigator;

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    if (!isAvailable) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title, artist: 'よみサポ' });
    return () => {
      navigator.mediaSession.metadata = null;
    };
  }, [isAvailable, title]);

  useEffect(() => {
    if (!isAvailable) return;
    return bindMediaSession(navigator.mediaSession, {
      getStatus: () => statusRef.current,
      togglePlayPause,
      next,
      previous,
    });
  }, [isAvailable, togglePlayPause, next, previous]);

  useEffect(() => {
    if (!isAvailable) return;
    navigator.mediaSession.playbackState = playbackStateFor(status);
  }, [isAvailable, status]);
}
