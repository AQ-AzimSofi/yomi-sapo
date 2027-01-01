'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { STORAGE_KEYS, TTS_CONFIG, type TTSVoiceGender } from '@/lib/constants';
import type { AudioBookContentMode, NarrationCue, NarrationManifest, PlayableUnit, PlayPart } from '@/lib/types';
import { cleanTextForTTS } from '@/lib/utils/ttsTextCleaner';
import { fetchTTS } from '@/lib/utils/ttsCache';
import { cueOfPart } from '@/lib/audio/narrationCues';
import { canPlayThroughInto } from '@/lib/audio/narrationHandoff';
import { buildSilentWavDataUrl, holdWithSilence, restoreHeldAudio, type HeldAudio } from '@/lib/audio/silentHold';

export type AudioBookStatus = 'idle' | 'loading' | 'playing' | 'paused';

interface PlayStep {
  index: number;
  part: PlayPart;
}

const MAX_CONSECUTIVE_FAILURES = 3;
const NARRATION_LOAD_TIMEOUT_MS = 20000;
// A pause longer than this really pauses: looping silence for hours would drain the battery,
// at the cost of the glasses no longer resuming a phone that is locked by then.
const MAX_SILENT_HOLD_MS = 30 * 60_000;
const TTS_FETCH_TIMEOUT_MS = 30000;

interface UseAudioBookOptions {
  units: PlayableUnit[];
  contentMode: AudioBookContentMode;
  narration?: NarrationManifest | null;
  onEnd?: () => void;
  getStartIndex?: () => number;
}

/**
 * Rejects when `work` outlives `timeoutMs`. The losing side keeps running, so a
 * caller that owns media or a request has to stop it on rejection itself.
 */
function withTimeout<T>(work: Promise<T>, message: string, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    work.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); }
    );
  });
}

/**
 * Seeks once the recording knows its duration, clamped so a cue that runs past
 * the decoded end (chapter marks routinely do) still lands inside the media.
 * Rejects rather than waiting forever when the media never becomes seekable.
 */
function seekTo(audio: HTMLAudioElement, time: number): Promise<void> {
  const applySeek = () => {
    audio.currentTime = isFinite(audio.duration) ? Math.min(time, audio.duration) : time;
  };

  if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
    applySeek();
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const settle = (finish: () => void) => {
      clearTimeout(timer);
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('error', onFailed);
      finish();
    };
    const onLoaded = () => settle(() => {
      applySeek();
      resolve();
    });
    const onFailed = () => settle(() => reject(new Error('Narration audio failed to load')));
    const timer = setTimeout(onFailed, NARRATION_LOAD_TIMEOUT_MS);


    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('error', onFailed);
  });
}

function partText(unit: PlayableUnit, part: PlayPart): string {
  const raw = part === 'sub' ? unit.sub : unit.main;
  return raw ? cleanTextForTTS(raw) : '';
}

function firstPlayablePart(unit: PlayableUnit, mode: AudioBookContentMode): PlayPart | null {
  if (mode === 'sub') {
    return partText(unit, 'sub') ? 'sub' : null;
  }
  if (partText(unit, 'main')) return 'main';
  if (mode === 'both' && partText(unit, 'sub')) return 'sub';
  return null;
}

function stepAtOrAfter(units: PlayableUnit[], from: number, mode: AudioBookContentMode): PlayStep | null {
  for (let unitIndex = Math.max(0, from); unitIndex < units.length; unitIndex++) {
    const part = firstPlayablePart(units[unitIndex], mode);
    if (part) return { index: unitIndex, part };
  }
  return null;
}

function stepAtOrBefore(units: PlayableUnit[], from: number, mode: AudioBookContentMode): PlayStep | null {
  for (let unitIndex = Math.min(units.length - 1, from); unitIndex >= 0; unitIndex--) {
    const part = firstPlayablePart(units[unitIndex], mode);
    if (part) return { index: unitIndex, part };
  }
  return null;
}

function stepAfter(units: PlayableUnit[], step: PlayStep, mode: AudioBookContentMode): PlayStep | null {
  if (mode === 'both' && step.part === 'main' && partText(units[step.index], 'sub')) {
    return { index: step.index, part: 'sub' };
  }
  return stepAtOrAfter(units, step.index + 1, mode);
}

export function useAudioBook({
  units,
  contentMode,
  narration,
  onEnd,
  getStartIndex,
}: UseAudioBookOptions) {
  const [status, setStatus] = useState<AudioBookStatus>('idle');
  const [index, setIndex] = useState(-1);
  const [part, setPart] = useState<PlayPart>('main');
  const [cursor, setCursor] = useState(-1);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [narrationDisabled, setNarrationDisabled] = useState(false);
  const [speed, setSpeedState] = useState<number>(TTS_CONFIG.DEFAULT_SPEED);
  const [voiceGender, setVoiceGenderState] = useState<TTSVoiceGender>(TTS_CONFIG.DEFAULT_VOICE_GENDER);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playTokenRef = useRef(0);
  const isAutoRef = useRef(false);
  const indexRef = useRef(-1);
  const cursorRef = useRef(-1);
  const phaseRef = useRef<PlayPart>('main');
  const statusRef = useRef<AudioBookStatus>('idle');

  const narrationAudioRef = useRef<HTMLAudioElement | null>(null);
  // One element plays every TTS clip: on a locked iPhone, iOS refuses to start a new
  // element after the previous one ends, but lets the same element play its next clip.
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const narrationUrlRef = useRef<string | null>(null);
  const heldAudioRef = useRef<HeldAudio | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const silentUrlRef = useRef<string | null>(null);
  const narrationFailuresRef = useRef(0);
  const narrationDisabledRef = useRef(false);

  const unitsRef = useRef(units);
  const narrationRef = useRef(narration);
  const contentModeRef = useRef(contentMode);
  const speedRef = useRef(speed);
  const voiceRef = useRef(voiceGender);
  const startIndexRef = useRef(getStartIndex);
  const onEndRef = useRef(onEnd);
  const playStepRef = useRef<(step: PlayStep, isAuto: boolean, isPlayThrough?: boolean) => void>(() => {});
  const consecutiveFailuresRef = useRef(0);

  // A manifest whose cues are all null covers nothing, and one we gave up on is
  // no longer being played, so the player must not claim narration in either case.
  const hasNarration = useMemo(
    () => !narrationDisabled && Boolean(narration?.cues.some(Boolean)),
    [narration, narrationDisabled]
  );
  const hasSubNarration = useMemo(
    () => !narrationDisabled && Boolean(narration?.subCues?.some(Boolean)),
    [narration, narrationDisabled]
  );

  useEffect(() => {
    narrationRef.current = narration;
    narrationFailuresRef.current = 0;
    narrationDisabledRef.current = false;
    setNarrationDisabled(false);
  }, [narration]);
  useEffect(() => { contentModeRef.current = contentMode; }, [contentMode]);
  useEffect(() => { speedRef.current = speed; }, [speed]);
  useEffect(() => { voiceRef.current = voiceGender; }, [voiceGender]);
  useEffect(() => { startIndexRef.current = getStartIndex; }, [getStartIndex]);
  useEffect(() => { onEndRef.current = onEnd; }, [onEnd]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savedSpeed = localStorage.getItem(STORAGE_KEYS.TTS_SPEED);
    const parsedSpeed = savedSpeed ? parseFloat(savedSpeed) : NaN;
    if (!isNaN(parsedSpeed) && parsedSpeed >= TTS_CONFIG.MIN_SPEED && parsedSpeed <= TTS_CONFIG.MAX_SPEED) {
      speedRef.current = parsedSpeed;
      setSpeedState(parsedSpeed);
    }
    const savedVoice = localStorage.getItem(STORAGE_KEYS.TTS_VOICE_GENDER);
    if (savedVoice === 'MALE' || savedVoice === 'FEMALE') {
      voiceRef.current = savedVoice;
      setVoiceGenderState(savedVoice);
    }
  }, []);

  const updateStatus = useCallback((next: AudioBookStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  /** Drops the cached recording. Returns whether it was the element being played. */
  const discardNarrationAudio = useCallback(() => {
    const audio = narrationAudioRef.current;
    if (!audio) return false;
    audio.ontimeupdate = null;
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio.src = '';
    narrationAudioRef.current = null;
    narrationUrlRef.current = null;
    return audioRef.current === audio;
  }, []);

  const releaseNarrationAudio = useCallback(() => {
    if (!discardNarrationAudio()) return;
    // Dropping the recording mid-sentence has to cancel the play in flight too,
    // or the player keeps reporting itself as playing with nothing to play.
    clearTimeout(holdTimerRef.current);
    heldAudioRef.current = null;
    audioRef.current = null;
    playTokenRef.current++;
    isAutoRef.current = false;
    updateStatus('idle');
  }, [discardNarrationAudio, updateStatus]);

  useEffect(() => {
    if (narration?.audioUrl === narrationUrlRef.current) return;
    releaseNarrationAudio();
  }, [narration, releaseNarrationAudio]);

  const updateIndex = useCallback((next: number) => {
    indexRef.current = next;
    setIndex(next);
  }, []);

  const updatePart = useCallback((next: PlayPart) => {
    phaseRef.current = next;
    setPart(next);
  }, []);

  const setStartCursor = useCallback((unitIndex: number) => {
    cursorRef.current = unitIndex;
    setCursor(unitIndex);
  }, []);

  const clearStartCursor = useCallback(() => {
    if (cursorRef.current < 0) return;
    cursorRef.current = -1;
    setCursor(-1);
  }, []);

  /** Ends a silent hold, putting the paused clip back on its element. Returns what was held. */
  const releaseHold = useCallback((): HeldAudio | null => {
    const held = heldAudioRef.current;
    if (!held) return null;
    clearTimeout(holdTimerRef.current);
    heldAudioRef.current = null;
    const audio = audioRef.current;
    if (!audio) return held;
    restoreHeldAudio(audio, held);
    // The speed may have changed while paused; setSpeed only reached the silent loop.
    audio.playbackRate = speedRef.current;
    return held;
  }, []);

  const detachAudio = useCallback(() => {
    releaseHold();
    const audio = audioRef.current;
    if (!audio) return;
    audio.onended = null;
    audio.onerror = null;
    audio.ontimeupdate = null;
    audio.pause();
    // Both elements are reused for the next unit: clearing the narration src would
    // re-download the recording, and clearing the TTS one would end the iOS session.
    audioRef.current = null;
  }, [releaseHold]);

  // A stopped reader must leave no clip loaded for the lock screen to replay.
  const emptyTtsAudio = useCallback(() => {
    const audio = ttsAudioRef.current;
    if (!audio) return;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }, []);

  const acquireNarrationAudio = useCallback((audioUrl: string) => {
    const existing = narrationAudioRef.current;
    // An element that already failed keeps its error and never re-fires load
    // events, so reusing it would make every retry wait out the load timeout.
    if (existing && narrationUrlRef.current === audioUrl && !existing.error) return existing;
    releaseNarrationAudio();
    const audio = new Audio(audioUrl);
    audio.preload = 'auto';
    audio.preservesPitch = true;
    narrationAudioRef.current = audio;
    narrationUrlRef.current = audioUrl;
    return audio;
  }, [releaseNarrationAudio]);

  const cueForStep = useCallback((step: PlayStep): NarrationCue | null => {
    if (narrationDisabledRef.current) return null;
    return cueOfPart(narrationRef.current, step);
  }, []);

  const prefetch = useCallback((step: PlayStep) => {
    const next = stepAfter(unitsRef.current, step, contentModeRef.current);
    if (!next) return;
    if (cueForStep(next)) return;
    const unit = unitsRef.current[next.index];
    const text = next.part === 'sub' ? unit.sub : unit.main;
    fetchTTS({ text: text ?? '', speed: 1, voiceGender: voiceRef.current }).catch(() => {});
  }, [cueForStep]);

  const advanceAfter = useCallback((token: number) => {
    if (token !== playTokenRef.current) return;
    if (!isAutoRef.current) {
      updateStatus('idle');
      return;
    }
    const next = stepAfter(
      unitsRef.current,
      { index: indexRef.current, part: phaseRef.current },
      contentModeRef.current
    );
    if (!next) {
      isAutoRef.current = false;
      updateStatus('idle');
      onEndRef.current?.();
      return;
    }
    playStepRef.current(next, true);
  }, [updateStatus]);

  // A clip failing (fetch error or decode/play error) is per-clip and usually transient,
  // so skip and keep going while under the limit; only stop once failures pile up.
  const skipOrEndOnFailure = useCallback((token: number) => {
    if (token !== playTokenRef.current) return;
    if (isAutoRef.current && consecutiveFailuresRef.current < MAX_CONSECUTIVE_FAILURES) {
      consecutiveFailuresRef.current += 1;
      advanceAfter(token);
      return;
    }
    consecutiveFailuresRef.current = 0;
    isAutoRef.current = false;
    updateStatus('idle');
  }, [advanceAfter, updateStatus]);

  /** The next step, when the recording can run on into its cue without pausing or seeking. */
  const playThroughStep = useCallback((playheadSecs: number, token: number): PlayStep | null => {
    if (token !== playTokenRef.current || !isAutoRef.current) return null;
    const next = stepAfter(
      unitsRef.current,
      { index: indexRef.current, part: phaseRef.current },
      contentModeRef.current
    );
    if (!next) return null;
    const nextCue = cueForStep(next);
    if (!nextCue || !canPlayThroughInto(playheadSecs, nextCue)) return null;
    return next;
  }, [cueForStep]);

  // A narration failure is a whole-recording problem rather than a bad clip, so
  // it stops playback instead of skipping ahead like the TTS path does.
  const playNarration = useCallback(async (
    step: PlayStep,
    cue: NarrationCue,
    { token, isPlayThrough }: { token: number; isPlayThrough: boolean }
  ) => {
    const stopOnFailure = (error: unknown) => {
      console.error('Narration playback failed:', error);
      // A superseded step must not touch playback state -- the step that replaced
      // it may already be mid-flight -- but its element still has to go, since
      // leaving an errored one cached poisons the next attempt.
      if (token !== playTokenRef.current) {
        if (narrationAudioRef.current?.error) discardNarrationAudio();
        return;
      }
      isAutoRef.current = false;
      // Retrying a broken recording forever would leave the book unplayable even
      // though speech synthesis could read it, so give up on the recording and
      // let the next play fall through to TTS.
      narrationFailuresRef.current += 1;
      const givingUp = narrationFailuresRef.current >= MAX_CONSECUTIVE_FAILURES;
      if (givingUp) {
        narrationDisabledRef.current = true;
        setNarrationDisabled(true);
      }
      setPlaybackError(givingUp
        ? 'Audiobook recording unavailable, reading with speech synthesis'
        : 'Audiobook recording could not be played');
      // A failed element keeps its error state and will not re-fire load events,
      // so leaving it cached would make every retry wait out the load timeout.
      releaseNarrationAudio();
      updateStatus('idle');
    };

    const manifest = narrationRef.current;
    if (!manifest) {
      stopOnFailure(new Error('Narration manifest disappeared mid-step'));
      return;
    }

    // Pausing and seeking at every cue boundary leaves about a second of silence
    // between sentences, so a recording that is already playing just runs on.
    const playing = audioRef.current;
    const isRunningOn = isPlayThrough && playing !== null && playing === narrationAudioRef.current && !playing.paused;
    // detachAudio must run first: it clears audioRef so the release inside
    // acquireNarrationAudio cannot mistake this play for one it should cancel.
    if (!isRunningOn) detachAudio();
    const audio = isRunningOn && playing ? playing : acquireNarrationAudio(manifest.audioUrl);
    audio.playbackRate = speedRef.current;
    // timeupdate fires a few times per second, so playback overshoots the cue end
    // slightly -- more so above 1x, since the cadence is wall clock rather than
    // media time. Aligned cues normally end in the narrator's pause, which absorbs
    // it; interpolated cues can clip. Chosen over requestAnimationFrame because
    // that stops firing in a background tab, which is a normal way to listen.
    audio.ontimeupdate = () => {
      if (audio.currentTime < cue.end) return;
      // pause() fires one last timeupdate, which must not carry playback on. The
      // element is checked rather than the status, since a media key can play it
      // without going through the reader.
      if (audio.paused) return;
      audio.ontimeupdate = null;
      const next = playThroughStep(audio.currentTime, token);
      if (next) {
        playStepRef.current(next, true, true);
        return;
      }
      audio.pause();
      advanceAfter(token);
    };
    // The recording can run out before the cue end is crossed, which would
    // otherwise leave playback stuck reporting itself as playing.
    const onEnded = () => advanceAfter(token);
    audio.onended = onEnded;
    audio.onerror = () => stopOnFailure(audio.error);
    audioRef.current = audio;

    /** Seeks to the cue and starts playing. Returns false when it stopped playback instead. */
    const seekAndPlay = async (): Promise<boolean> => {
      // An unloaded recording (first play, or its src just put back after a silent hold) waits for the
      // network before it can seek. On a locked iPhone play() is called before that wait, straight after
      // the source change; the seek still lands on loadedmetadata, before any sound.
      const earlyPlay = audio.readyState < HTMLMediaElement.HAVE_METADATA ? audio.play() : null;
      earlyPlay?.catch(() => undefined);
      // A newer step that has not taken this element yet (a TTS step still fetching) would otherwise hear
      // this stale step's early play; a newer recorded step installs its own onended, and owns the element.
      const silenceIfSuperseded = () => {
        if (token === playTokenRef.current) return;
        if (earlyPlay && audio.onended === onEnded) audio.pause();
      };
      try {
        await seekTo(audio, cue.start);
        if (token !== playTokenRef.current) {
          silenceIfSuperseded();
          return false;
        }
        // A cue starting past the end means the hosted recording is shorter than the
        // one it was aligned against. Playing anyway restarts the media from zero,
        // which ends, advances, and loops the whole book forever.
        if (isFinite(audio.duration) && cue.start >= audio.duration) {
          stopOnFailure(new Error(`Cue starts at ${cue.start}s, past the ${audio.duration}s recording`));
          return false;
        }
        // Seeking into an unbuffered range can leave play() pending indefinitely on
        // a hung range request, which would pin the player on its loading spinner.
        await withTimeout(earlyPlay ?? audio.play(), 'Narration audio did not start playing', NARRATION_LOAD_TIMEOUT_MS);
        return true;
      } catch (error) {
        silenceIfSuperseded();
        stopOnFailure(error);
        return false;
      }
    };

    if (!isRunningOn && !(await seekAndPlay())) return;
    if (token !== playTokenRef.current) return;
    narrationFailuresRef.current = 0;
    setPlaybackError(null);
    updateStatus('playing');
    consecutiveFailuresRef.current = 0;
    clearStartCursor();
    prefetch(step);
  }, [acquireNarrationAudio, advanceAfter, clearStartCursor, detachAudio, discardNarrationAudio, playThroughStep, prefetch, releaseNarrationAudio, updateStatus]);

  const playStep = useCallback(async (step: PlayStep, isAuto: boolean, isPlayThrough = false) => {
    const units2 = unitsRef.current;
    if (step.index < 0 || step.index >= units2.length) return;

    const token = ++playTokenRef.current;
    isAutoRef.current = isAuto;
    updatePart(step.part);
    updateIndex(step.index);
    updateStatus('loading');

    const cue = cueForStep(step);
    if (cue) {
      await playNarration(step, cue, { token, isPlayThrough });
      return;
    }

    const unit = units2[step.index];
    const text = step.part === 'sub' ? unit.sub : unit.main;

    let audioBase64: string | null = null;
    try {
      // Without a deadline a hung /api/tts leaves status on 'loading', where
      // togglePlayPause refuses to act and the player looks frozen.
      audioBase64 = await withTimeout(
        fetchTTS({ text: text ?? '', speed: 1, voiceGender: voiceRef.current }),
        'Speech synthesis did not respond',
        TTS_FETCH_TIMEOUT_MS
      );
    } catch (error) {
      if (token !== playTokenRef.current) return;
      console.error('Audiobook TTS fetch failed:', error);
      setPlaybackError('Speech synthesis failed');
      // A skip while paused keeps the silent hold through the fetch so the locked page stays awake;
      // a failed fetch has nothing to play next, so the hold ends here.
      releaseHold();
      skipOrEndOnFailure(token);
      return;
    }
    if (token !== playTokenRef.current) return;
    if (!audioBase64) {
      releaseHold();
      advanceAfter(token);
      return;
    }

    detachAudio();
    const audio = ttsAudioRef.current ?? new Audio();
    ttsAudioRef.current = audio;
    audio.src = `data:audio/mp3;base64,${audioBase64}`;
    // Speed is applied client-side via playbackRate, so one cached clip serves every speed and changes are instant.
    // It is set after src, because loading a new source resets it to the default.
    audio.preservesPitch = true;
    audio.playbackRate = speedRef.current;
    audio.onended = () => advanceAfter(token);
    audio.onerror = () => {
      if (token !== playTokenRef.current) return;
      console.error('Audiobook clip failed to decode/play');
      setPlaybackError('Speech synthesis clip could not be played');
      skipOrEndOnFailure(token);
    };
    audioRef.current = audio;

    try {
      await audio.play();
    } catch (error) {
      if (token !== playTokenRef.current) return;
      console.error('Audiobook playback failed:', error);
      setPlaybackError('Playback could not start');
      isAutoRef.current = false;
      updateStatus('idle');
      return;
    }
    if (token !== playTokenRef.current) return;
    setPlaybackError(null);
    updateStatus('playing');
    consecutiveFailuresRef.current = 0;
    clearStartCursor();
    prefetch(step);
  }, [advanceAfter, clearStartCursor, cueForStep, detachAudio, playNarration, prefetch, releaseHold, skipOrEndOnFailure, updateIndex, updatePart, updateStatus]);

  useEffect(() => { playStepRef.current = playStep; }, [playStep]);

  /** Seconds into the recording, also while it is paused, or null when another voice has the turn. */
  const getNarrationTime = useCallback((): number | null => {
    const audio = audioRef.current;
    if (!audio || audio !== narrationAudioRef.current) return null;
    // A paused element plays a silent loop, so its own clock says nothing about the recording.
    return heldAudioRef.current?.timeSecs ?? audio.currentTime;
  }, []);

  const resolveStartIndex = useCallback(() => {
    if (cursorRef.current >= 0) return cursorRef.current;
    if (indexRef.current >= 0) return indexRef.current;
    return startIndexRef.current?.() ?? 0;
  }, []);

  const pause = useCallback(() => {
    if (statusRef.current !== 'playing') return;
    const audio = audioRef.current;
    updateStatus('paused');
    if (!audio) return;
    silentUrlRef.current ??= buildSilentWavDataUrl();
    const held = holdWithSilence(audio, silentUrlRef.current);
    heldAudioRef.current = held;
    holdTimerRef.current = setTimeout(() => {
      if (heldAudioRef.current === held) audio.pause();
    }, MAX_SILENT_HOLD_MS);
  }, [updateStatus]);

  const resume = useCallback(() => {
    if (statusRef.current !== 'paused') return;
    const audio = audioRef.current;
    if (!audio) {
      updateStatus('idle');
      return;
    }
    const held = releaseHold();
    const token = playTokenRef.current;
    // play() has to be called straight after the source swap, as when a TTS clip follows the last;
    // the seek back to the paused position lands on loadedmetadata, before any sound.
    const seeking = held ? seekTo(audio, held.timeSecs) : Promise.resolve();
    // A recording reloads on resume, and its range request can hang like the first load does.
    const playing = withTimeout(audio.play(), 'Audiobook did not resume', NARRATION_LOAD_TIMEOUT_MS);
    Promise.all([playing, seeking])
      .then(() => {
        if (token === playTokenRef.current) updateStatus('playing');
      })
      .catch((error) => {
        if (token !== playTokenRef.current) return;
        console.error('Audiobook resume failed:', error);
        // A play() that resolves after the timeout must not sound, or carry on through its restored handlers.
        audio.pause();
        isAutoRef.current = false;
        updateStatus('idle');
      });
  }, [releaseHold, updateStatus]);

  const stop = useCallback(() => {
    playTokenRef.current++;
    detachAudio();
    emptyTtsAudio();
    isAutoRef.current = false;
    updatePart('main');
    updateIndex(-1);
    clearStartCursor();
    setPlaybackError(null);
    updateStatus('idle');
  }, [clearStartCursor, detachAudio, emptyTtsAudio, updateIndex, updatePart, updateStatus]);

  const togglePlayPause = useCallback(() => {
    if (statusRef.current === 'loading') return;
    if (statusRef.current === 'playing') {
      pause();
      return;
    }
    if (statusRef.current === 'paused') {
      resume();
      return;
    }
    const step = stepAtOrAfter(unitsRef.current, resolveStartIndex(), contentModeRef.current);
    if (step) playStep(step, true);
  }, [pause, resume, resolveStartIndex, playStep]);

  const next = useCallback(() => {
    const continueAuto = statusRef.current !== 'paused';
    const from = indexRef.current >= 0 ? indexRef.current + 1 : resolveStartIndex();
    const step = stepAtOrAfter(unitsRef.current, from, contentModeRef.current);
    if (step) playStep(step, continueAuto);
  }, [resolveStartIndex, playStep]);

  const previous = useCallback(() => {
    const continueAuto = statusRef.current !== 'paused';
    const from = indexRef.current >= 0 ? indexRef.current - 1 : resolveStartIndex();
    const step = stepAtOrBefore(unitsRef.current, from, contentModeRef.current);
    if (step) playStep(step, continueAuto);
  }, [resolveStartIndex, playStep]);

  // Replay always reads on afterwards: a listener replays a sentence to hear it again, not to stop there,
  // and on the glasses a double tap can arrive after the single tap that paused the reader.
  const replay = useCallback(() => {
    const step = stepAtOrAfter(unitsRef.current, resolveStartIndex(), contentModeRef.current);
    if (step) playStep(step, true);
  }, [resolveStartIndex, playStep]);

  const playSub = useCallback(() => {
    const targetIndex = indexRef.current >= 0 ? indexRef.current : resolveStartIndex();
    const units2 = unitsRef.current;
    if (targetIndex < 0 || targetIndex >= units2.length) return;
    if (!partText(units2[targetIndex], 'sub')) return;
    const continueAuto = statusRef.current !== 'paused';
    playStep({ index: targetIndex, part: 'sub' }, continueAuto);
  }, [resolveStartIndex, playStep]);

  const setSpeed = useCallback((value: number) => {
    const clamped = Math.max(TTS_CONFIG.MIN_SPEED, Math.min(TTS_CONFIG.MAX_SPEED, value));
    speedRef.current = clamped;
    setSpeedState(clamped);
    if (audioRef.current) audioRef.current.playbackRate = clamped;
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.TTS_SPEED, clamped.toString());
    }
  }, []);

  useEffect(() => {
    unitsRef.current = units;
    playTokenRef.current++;
    detachAudio();
    emptyTtsAudio();
    isAutoRef.current = false;
    updatePart('main');
    indexRef.current = -1;
    cursorRef.current = -1;
    statusRef.current = 'idle';
    setIndex(-1);
    setCursor(-1);
    setPlaybackError(null);
    setStatus('idle');
  }, [units, detachAudio, emptyTtsAudio, updatePart]);

  useEffect(() => {
    return () => {
      playTokenRef.current++;
      detachAudio();
      releaseNarrationAudio();
      emptyTtsAudio();
      ttsAudioRef.current = null;
    };
  }, [detachAudio, emptyTtsAudio, releaseNarrationAudio]);

  return {
    status,
    index,
    part,
    cursor,
    total: units.length,
    speed,
    hasNarration,
    hasSubNarration,
    playbackError,
    togglePlayPause,
    pause,
    resume,
    stop,
    next,
    previous,
    replay,
    playSub,
    setStartCursor,
    setSpeed,
    getNarrationTime,
  };
}
