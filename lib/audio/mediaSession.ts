/**
 * Connects the audiobook to the lock screen, Control Center and headphone buttons.
 * Those are the only controls that reach the page while the phone is locked.
 */

export type MediaSessionStatus = 'idle' | 'loading' | 'playing' | 'paused';

/** The part of navigator.mediaSession the reader uses. */
export interface MediaSessionLike {
  playbackState: MediaSessionPlaybackState;
  setActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null): void;
}

export interface AudioBookControls {
  // Read on each press, so the handlers can stay bound while the status changes.
  getStatus: () => MediaSessionStatus;
  togglePlayPause: () => void;
  next: () => void;
  previous: () => void;
}

const HANDLED_ACTIONS: MediaSessionAction[] = ['play', 'pause', 'nexttrack', 'previoustrack'];

// 'loading' is the moment between two sentences, so the lock screen keeps showing pause.
const PLAYBACK_STATE: Record<MediaSessionStatus, MediaSessionPlaybackState> = {
  idle: 'none',
  loading: 'playing',
  playing: 'playing',
  paused: 'paused',
};

export function playbackStateFor(status: MediaSessionStatus): MediaSessionPlaybackState {
  return PLAYBACK_STATE[status];
}

/** Binds the controls and returns a function that unbinds them. */
export function bindMediaSession(session: MediaSessionLike, controls: AudioBookControls): () => void {
  const { getStatus, togglePlayPause, next, previous } = controls;
  // The lock screen sends play and pause separately, while the reader only has a toggle.
  // A paused reader keeps looping silence (see silentHold), so iOS may still show a pause
  // button and send pause; while paused, either button resumes.
  const handlers: Record<string, MediaSessionActionHandler> = {
    play: () => {
      if (getStatus() === 'playing') return;
      togglePlayPause();
    },
    pause: () => {
      const status = getStatus();
      if (status !== 'playing' && status !== 'paused') return;
      togglePlayPause();
    },
    nexttrack: () => next(),
    previoustrack: () => previous(),
  };
  HANDLED_ACTIONS.forEach((action) => session.setActionHandler(action, handlers[action]));
  return () => {
    HANDLED_ACTIONS.forEach((action) => session.setActionHandler(action, null));
    session.playbackState = 'none';
  };
}
