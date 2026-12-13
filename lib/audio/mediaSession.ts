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
  status: MediaSessionStatus;
  togglePlayPause: () => void;
  next: () => void;
  previous: () => void;
}

const HANDLED_ACTIONS: MediaSessionAction[] = ['play', 'pause', 'nexttrack', 'previoustrack'];

const PLAYBACK_STATE: Record<MediaSessionStatus, MediaSessionPlaybackState> = {
  idle: 'none',
  loading: 'none',
  playing: 'playing',
  paused: 'paused',
};

/** Binds the controls and returns a function that unbinds them. */
export function bindMediaSession(session: MediaSessionLike, controls: AudioBookControls): () => void {
  const { status, togglePlayPause, next, previous } = controls;
  // The lock screen sends play and pause separately, while the reader only has a
  // toggle, so each button acts only in the state it is meant for.
  const handlers: Record<string, MediaSessionActionHandler> = {
    play: () => {
      if (status === 'playing') return;
      togglePlayPause();
    },
    pause: () => {
      if (status !== 'playing') return;
      togglePlayPause();
    },
    nexttrack: () => next(),
    previoustrack: () => previous(),
  };
  HANDLED_ACTIONS.forEach((action) => session.setActionHandler(action, handlers[action]));
  session.playbackState = PLAYBACK_STATE[status];
  return () => HANDLED_ACTIONS.forEach((action) => session.setActionHandler(action, null));
}
