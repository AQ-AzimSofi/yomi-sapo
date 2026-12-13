/**
 * The reader's side of the Even G2 glasses link. The relay is yomi-sapo's own
 * (lib/glasses/relay, on API Gateway) or the even-audiobook relay on the user's computer;
 * the reader sends it the sentence being read and receives the glasses' taps and swipes as commands.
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

// Only wss: the reader is served over https, where the browser refuses a plain ws: socket.
function isRelayUrl(value: string): boolean {
  return URL.canParse(value) && new URL(value).protocol === 'wss:';
}

/** Reads the link the relay's /pair page opens: #relay=<ws url>&token=<token>. */
export function parseGlassesLinkFragment(hash: string): GlassesLinkConfig | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const relayUrl = params.get('relay') ?? '';
  const token = params.get('token') ?? '';
  if (!token || !isRelayUrl(relayUrl)) return null;
  return { relayUrl, token };
}

/** A link config from storage or the API, or null for anything else. */
export function toGlassesLinkConfig(value: unknown): GlassesLinkConfig | null {
  if (typeof value !== 'object' || value === null) return null;
  const { relayUrl, token } = value as Record<string, unknown>;
  if (typeof relayUrl !== 'string' || typeof token !== 'string' || !token || !isRelayUrl(relayUrl)) return null;
  return { relayUrl, token };
}

/** Reads a config saved by the link page; anything else in storage counts as no link. */
export function parseStoredGlassesLink(stored: string | null): GlassesLinkConfig | null {
  if (!stored) return null;
  try {
    return toGlassesLinkConfig(JSON.parse(stored));
  } catch {
    return null;
  }
}

export function glassesSocketUrl({ relayUrl, token }: GlassesLinkConfig): string {
  const url = new URL(relayUrl);
  url.searchParams.set('token', token);
  return url.toString();
}

// Which text of a unit is being read aloud: the original sentence or its rephrase.
export type UnitPart = 'main' | 'sub';

function unitText(unit: PlayableUnit | undefined, part: UnitPart): string {
  if (!unit) return '';
  return cleanTextForTTS(part === 'sub' && unit.sub ? unit.sub : unit.main);
}

/** The sentence being read and its neighbours, as plain text for the glasses. */
export function linesAround(units: readonly PlayableUnit[], index: number, part: UnitPart): GlassesLines {
  return {
    previous: unitText(units[index - 1], part),
    current: unitText(units[index], part),
    next: unitText(units[index + 1], part),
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
