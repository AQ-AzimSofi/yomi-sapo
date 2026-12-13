import { describe, expect, it, vi } from 'vitest';
import { bindMediaSession, playbackStateFor, type MediaSessionLike, type MediaSessionStatus } from './mediaSession';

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
  const controls = { getStatus: () => status, togglePlayPause: vi.fn(), next: vi.fn(), previous: vi.fn() };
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

  it('Test_bindMediaSession_PauseResumesWhilePaused', () => {
    const { press, controls } = bindWith('paused');
    press('pause');
    expect(controls.togglePlayPause).toHaveBeenCalledTimes(1);
  });

  it('Test_bindMediaSession_PauseDoesNothingWhileLoading', () => {
    const { press, controls } = bindWith('loading');
    press('pause');
    expect(controls.togglePlayPause).not.toHaveBeenCalled();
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

  it('Test_bindMediaSession_ReadsTheStatusAtEachPress', () => {
    const fake = fakeSession();
    const state = { status: 'paused' as MediaSessionStatus };
    const controls = { getStatus: () => state.status, togglePlayPause: vi.fn(), next: vi.fn(), previous: vi.fn() };
    bindMediaSession(fake.session, controls);
    state.status = 'playing';
    fake.press('play');
    expect(controls.togglePlayPause).not.toHaveBeenCalled();
  });

  it('Test_bindMediaSession_UnbindResetsThePlaybackState', () => {
    const { session, unbind } = bindWith('playing');
    session.playbackState = 'playing';
    unbind();
    expect(session.playbackState).toBe('none');
  });

  it('Test_bindMediaSession_UnbindClearsEveryHandler', () => {
    const { handlers, unbind } = bindWith('playing');
    unbind();
    expect([...handlers.values()].every((handler) => handler === null)).toBe(true);
  });
});

describe('playbackStateFor', () => {
  it('Test_playbackStateFor_KeepsShowingPlayingBetweenSentences', () => {
    expect(playbackStateFor('loading')).toBe('playing');
  });

  it('Test_playbackStateFor_MapsIdleToNone', () => {
    expect(playbackStateFor('idle')).toBe('none');
  });

  it('Test_playbackStateFor_MapsPaused', () => {
    expect(playbackStateFor('paused')).toBe('paused');
  });
});
