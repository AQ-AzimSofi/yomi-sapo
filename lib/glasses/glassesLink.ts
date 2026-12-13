/**
 * The reader's side of the Even G2 glasses link. The relay runs on the user's own
 * computer (the even-audiobook project); the reader sends it the sentence being read
 * and receives the glasses' taps and swipes as commands.
 */
import type { PlayableUnit } from '@/lib/types';
import { cleanTextForTTS } from '@/lib/utils/ttsTextCleaner';

export interface GlassesLinkConfig {
  relayUrl: string;
  token: string;
}

export interface GlassesLines {
  previous: string;
  current: string;
  next: string;
}

export type GlassesCommand = 'toggle' | 'previousLine' | 'nextLine' | 'replayLine';

const GLASSES_COMMANDS: readonly GlassesCommand[] = ['toggle', 'previousLine', 'nextLine', 'replayLine'];

function isRelayUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const { protocol } = new URL(value);
  return protocol === 'wss:' || protocol === 'ws:';
}

/** Reads the link the relay's /pair page opens: #relay=<ws url>&token=<token>. */
export function parseGlassesLinkFragment(hash: string): GlassesLinkConfig | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const relayUrl = params.get('relay') ?? '';
  const token = params.get('token') ?? '';
  if (!token || !isRelayUrl(relayUrl)) return null;
  return { relayUrl, token };
}

/** Reads a config saved by the link page; anything else in storage counts as no link. */
export function parseStoredGlassesLink(stored: string | null): GlassesLinkConfig | null {
  if (!stored) return null;
  try {
    const value: unknown = JSON.parse(stored);
    if (typeof value !== 'object' || value === null) return null;
    const { relayUrl, token } = value as Record<string, unknown>;
    if (typeof relayUrl !== 'string' || typeof token !== 'string' || !token || !isRelayUrl(relayUrl)) return null;
    return { relayUrl, token };
  } catch {
    return null;
  }
}

export function glassesSocketUrl({ relayUrl, token }: GlassesLinkConfig): string {
  const url = new URL(relayUrl);
  url.searchParams.set('token', token);
  return url.toString();
}

const unitText = (unit: PlayableUnit | undefined) => (unit ? cleanTextForTTS(unit.main) : '');

/** The sentence being read and its neighbours, as plain text for the glasses. */
export function linesAround(units: readonly PlayableUnit[], index: number): GlassesLines {
  return {
    previous: unitText(units[index - 1]),
    current: unitText(units[index]),
    next: unitText(units[index + 1]),
  };
}

/** The command in a relay message, or null for any other message. */
export function parseRelayCommand(raw: string): GlassesCommand | null {
  try {
    const message: unknown = JSON.parse(raw);
    if (typeof message !== 'object' || message === null) return null;
    const { type, action } = message as Record<string, unknown>;
    if (type !== 'command') return null;
    return GLASSES_COMMANDS.find((command) => command === action) ?? null;
  } catch {
    return null;
  }
}
