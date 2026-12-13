/**
 * The messages of the glasses relay, the same protocol the even-audiobook relay speaks, minus the
 * Safari player's audio anchors: the cloud relay only links the reader to the glasses.
 */
import type { GlassesCommand, GlassesLines } from '@/lib/glasses/glassesLink';

export type RelayRole = 'player' | 'glasses';

// keepalive replaces the server's ping: API Gateway never pings clients, so a client that stops sending it counts as gone.
export type RelayClientMessage =
  | { type: 'hello'; role: RelayRole }
  // seq rises with every lines message on one socket: API Gateway can run two frames from one socket at once, so the
  // relay uses it to drop an older sentence that finishes last.
  | { type: 'lines'; lines: GlassesLines | null; seq?: number }
  | { type: 'command'; action: GlassesCommand }
  | { type: 'keepalive' };

export type RelayServerMessage =
  | { type: 'lines'; lines: GlassesLines | null }
  | { type: 'command'; action: GlassesCommand; issuedMs: number };

const RELAY_ROLES: readonly RelayRole[] = ['player', 'glasses'];
const GLASSES_COMMANDS: readonly GlassesCommand[] = ['toggle', 'previousLine', 'nextLine', 'replayLine'];
// Far more than a sentence; it only stops a client from making the relay store and forward megabytes.
const MAX_LINE_CHARS = 2_000;

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord => typeof value === 'object' && value !== null;

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function parseLines(value: unknown): GlassesLines | null {
  if (!isRecord(value)) return null;
  const { previous, current, next } = value;
  const isValid = [previous, current, next].every((text) => typeof text === 'string' && text.length <= MAX_LINE_CHARS);
  return isValid ? { previous: previous as string, current: current as string, next: next as string } : null;
}

// Optional for clients that predate it; null means present but not a usable number.
function parseSeq(value: unknown): { seq?: number } | null {
  if (value === undefined) return {};
  return Number.isSafeInteger(value) ? { seq: value as number } : null;
}

const PARSERS: Record<string, (message: JsonRecord) => RelayClientMessage | null> = {
  hello: (message) => {
    const role = RELAY_ROLES.find((candidate) => candidate === message.role);
    return role ? { type: 'hello', role } : null;
  },
  lines: (message) => {
    const seq = parseSeq(message.seq);
    if (seq === null) return null;
    if (message.lines === null) return { type: 'lines', lines: null, ...seq };
    const lines = parseLines(message.lines);
    return lines ? { type: 'lines', lines, ...seq } : null;
  },
  command: (message) => {
    const action = GLASSES_COMMANDS.find((command) => command === message.action);
    return action ? { type: 'command', action } : null;
  },
  keepalive: () => ({ type: 'keepalive' }),
};

/** The client message in a frame, or null for anything malformed or unknown. */
export function parseRelayClientMessage(raw: string): RelayClientMessage | null {
  const message = parseJson(raw);
  if (!isRecord(message) || typeof message.type !== 'string') return null;
  // Own keys only: a type such as 'valueOf' would otherwise reach an Object.prototype method.
  if (!Object.hasOwn(PARSERS, message.type)) return null;
  return PARSERS[message.type](message);
}
