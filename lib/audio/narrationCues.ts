import type { NarrationCue, NarrationManifest, PlayPart } from '@/lib/types';
import { parseNarrationWords } from './narrationWords';

/** A stored cue, or null when it is malformed. Malformed word times only lose the words. */
export function parseCue(value: unknown): NarrationCue | null {
  if (!value || typeof value !== 'object') return null;
  const { start, end, words } = value as Record<string, unknown>;
  if (typeof start !== 'number' || typeof end !== 'number') return null;
  if (!isFinite(start) || !isFinite(end)) return null;
  if (start < 0 || end <= start) return null;
  const parsedWords = parseNarrationWords(words);
  return parsedWords ? { start, end, words: parsedWords } : { start, end };
}

/**
 * The cues of the やさしく text, or null when the recording does not read it. Cues are positional,
 * so a list of another length is not used; the original's cues still are.
 */
export function parseSubCues(value: unknown, unitCount: number): (NarrationCue | null)[] | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value) || value.length !== unitCount) {
    console.error(`Narration manifest has unusable subCues for ${unitCount} units, the やさしく text falls back to TTS`);
    return null;
  }
  return value.map(parseCue);
}

/** Where the recording reads this part of a unit, or null when it does not. */
export function cueOfPart(
  manifest: NarrationManifest | null | undefined,
  { index, part }: { index: number; part: PlayPart }
): NarrationCue | null {
  const cues = part === 'sub' ? manifest?.subCues : manifest?.cues;
  return cues?.[index] ?? null;
}
