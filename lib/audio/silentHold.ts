/**
 * Keeps a paused reader awake on a locked iPhone. iOS freezes the page about 9 s after its audio
 * stops, which drops the glasses link, so a tap on the glasses can no longer resume. Instead of
 * pausing, the same element loops silence (iOS cannot tell it is silent) and is restored on resume.
 */

type AudioHandler = ((this: GlobalEventHandlers, event: Event) => unknown) | null;

export interface HoldableAudio {
  src: string;
  currentSrc: string;
  currentTime: number;
  playbackRate: number;
  preservesPitch: boolean;
  loop: boolean;
  ontimeupdate: AudioHandler;
  onended: AudioHandler;
  onerror: OnErrorEventHandler;
  play(): Promise<void>;
}

export interface HeldAudio {
  src: string;
  timeSecs: number;
  playbackRate: number;
  ontimeupdate: AudioHandler;
  onended: AudioHandler;
  onerror: OnErrorEventHandler;
}

const SAMPLE_RATE = 8_000;

/** One second of 8-bit mono silence as a WAV data URL. */
export function buildSilentWavDataUrl(): string {
  const header = new DataView(new ArrayBuffer(44));
  const writeText = (offset: number, text: string) =>
    [...text].forEach((character, character_i) => header.setUint8(offset + character_i, character.charCodeAt(0)));
  writeText(0, 'RIFF');
  header.setUint32(4, 36 + SAMPLE_RATE, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, SAMPLE_RATE, true);
  header.setUint32(28, SAMPLE_RATE, true);
  header.setUint16(32, 1, true);
  header.setUint16(34, 8, true);
  writeText(36, 'data');
  header.setUint32(40, SAMPLE_RATE, true);
  // 128 is the zero level of unsigned 8-bit PCM.
  const bytes = [...new Uint8Array(header.buffer), ...new Array<number>(SAMPLE_RATE).fill(128)];
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`;
}

/** Swaps the element to looping silence and returns what is needed to put it back. */
export function holdWithSilence(audio: HoldableAudio, silentUrl: string): HeldAudio {
  const held: HeldAudio = {
    src: audio.currentSrc || audio.src,
    timeSecs: audio.currentTime,
    playbackRate: audio.playbackRate,
    ontimeupdate: audio.ontimeupdate,
    onended: audio.onended,
    onerror: audio.onerror,
  };
  audio.ontimeupdate = null;
  audio.onended = null;
  audio.onerror = null;
  audio.loop = true;
  audio.src = silentUrl;
  // A refusal only means iOS may freeze the page as it did before; the reader stays paused either way.
  audio.play().catch(() => undefined);
  return held;
}

/** Puts the held source and handlers back without playing; the caller seeks to held.timeSecs and plays. */
export function restoreHeldAudio(audio: HoldableAudio, held: HeldAudio): void {
  audio.loop = false;
  audio.src = held.src;
  // Assigning src resets the rate to the default.
  audio.playbackRate = held.playbackRate;
  audio.preservesPitch = true;
  audio.ontimeupdate = held.ontimeupdate;
  audio.onended = held.onended;
  audio.onerror = held.onerror;
}
