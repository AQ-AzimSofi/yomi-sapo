import { describe, expect, it, vi } from 'vitest';
import { bindMediaSession, type MediaSessionLike, type MediaSessionStatus } from './mediaSession';

function fakeSession() {
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler | null>();
  const session: MediaSessionLike = {
    playbackState: 'none',
    setActionHandler: (action, handler) => handlers.set(action, handler),
  };
  const press = (action: MediaSessionAction) => handlers.get(action)?.({ action });
  return { session, handlers, press };
}

function bindWith(status: MediaSessionStatus) {
  const fake = fakeSession();
  const controls = { status, togglePlayPause: vi.fn(), next: vi.fn(), previous: vi.fn() };
  const unbind = bindMediaSession(fake.session, controls);
  return { ...fake, controls, unbind };
}

describe('bindMediaSession', () => {
  it('Test_bindMediaSession_PlayStartsWhenPaused', () => {
    const { press, controls } = bindWith('paused');
    press('play');
    expect(controls.togglePlayPause).toHaveBeenCalledTimes(1);
  });

  it('Test_bindMediaSession_PlayDoesNothingWhilePlaying', () => {
    const { press, controls } = bindWith('playing');
    press('play');
    expect(controls.togglePlayPause).not.toHaveBeenCalled();
  });

  it('Test_bindMediaSession_PauseStopsWhilePlaying', () => {
    const { press, controls } = bindWith('playing');
    press('pause');
    expect(controls.togglePlayPause).toHaveBeenCalledTimes(1);
  });

  it('Test_bindMediaSession_PauseDoesNothingWhenIdle', () => {
    const { press, controls } = bindWith('idle');
    press('pause');
    expect(controls.togglePlayPause).not.toHaveBeenCalled();
  });

  it('Test_bindMediaSession_TrackButtonsMoveBetweenSentences', () => {
    const { press, controls } = bindWith('playing');
    press('nexttrack');
    press('previoustrack');
    expect(controls.next).toHaveBeenCalledTimes(1);
    expect(controls.previous).toHaveBeenCalledTimes(1);
  });

  it('Test_bindMediaSession_ReportsThePlaybackState', () => {
    expect(bindWith('playing').session.playbackState).toBe('playing');
    expect(bindWith('paused').session.playbackState).toBe('paused');
    expect(bindWith('loading').session.playbackState).toBe('none');
  });

  it('Test_bindMediaSession_UnbindClearsEveryHandler', () => {
    const { handlers, unbind } = bindWith('playing');
    unbind();
    expect([...handlers.values()].every((handler) => handler === null)).toBe(true);
  });
});
