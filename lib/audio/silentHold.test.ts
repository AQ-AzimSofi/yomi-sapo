import { describe, expect, it, vi } from 'vitest';
import { buildSilentWavDataUrl, holdWithSilence, restoreHeldAudio, type HoldableAudio } from './silentHold';

function fakeAudio(): HoldableAudio {
  return {
    src: 'data:audio/mp3;base64,clip',
    currentSrc: 'data:audio/mp3;base64,clip',
    currentTime: 2.5,
    playbackRate: 1.5,
    preservesPitch: true,
    loop: false,
    ontimeupdate: vi.fn(),
    onended: vi.fn(),
    onerror: vi.fn(),
    play: vi.fn().mockResolvedValue(undefined),
  };
}

describe('buildSilentWavDataUrl', () => {
  it('Test_buildSilentWavDataUrl_IsOneSecondOfSilentWav', () => {
    const url = buildSilentWavDataUrl();
    const bytes = Uint8Array.from(atob(url.replace('data:audio/wav;base64,', '')), (character) => character.charCodeAt(0));
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF');
    expect(bytes.length).toBe(44 + 8_000);
    expect(bytes.slice(44).every((sample) => sample === 128)).toBe(true);
  });
});

describe('holdWithSilence', () => {
  it('Test_holdWithSilence_LoopsSilenceWithoutTheReadersHandlers', () => {
    const audio = fakeAudio();
    holdWithSilence(audio, 'data:silence');
    expect(audio).toMatchObject({ src: 'data:silence', loop: true, ontimeupdate: null, onended: null, onerror: null });
    expect(audio.play).toHaveBeenCalled();
  });

  it('Test_holdWithSilence_SurvivesARefusedPlay', async () => {
    const audio = { ...fakeAudio(), play: vi.fn().mockRejectedValue(new Error('NotAllowedError')) };
    expect(() => holdWithSilence(audio, 'data:silence')).not.toThrow();
    await Promise.resolve();
  });
});

describe('restoreHeldAudio', () => {
  it('Test_restoreHeldAudio_PutsBackSourceRateAndHandlers', () => {
    const audio = fakeAudio();
    const { ontimeupdate, onended, onerror } = audio;
    const held = holdWithSilence(audio, 'data:silence');
    audio.playbackRate = 1;
    restoreHeldAudio(audio, held);
    expect(audio).toMatchObject({ src: 'data:audio/mp3;base64,clip', playbackRate: 1.5, loop: false, ontimeupdate, onended, onerror });
    expect(held.timeSecs).toBe(2.5);
  });
});
