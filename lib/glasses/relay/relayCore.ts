/**
 * The glasses relay's rules as a pure function of its stored state, so the Lambda handler only loads, applies and
 * saves. The same rules as the even-audiobook relay: the glasses follow the reader that last sent lines, and their
 * commands go to that reader.
 */
import type { GlassesLines } from '@/lib/glasses/glassesLink';
import type { RelayClientMessage, RelayRole, RelayServerMessage } from './relayMessages';

// Clients send a keepalive every 15 s; three missed ones mean the socket is gone even if API Gateway never said so.
export const STALE_CONNECTION_MS = 45_000;

export type RelayConnection = { role: RelayRole | null; lastSeenMs: number };

export type RelayState = {
  lines: GlassesLines | null;
  followedPlayer: string | null;
  // A null from another socket may be the followed reader back on a new socket; it is applied when the old one goes.
  isClearPending: boolean;
  // The seq of the followed reader's last lines message, when it sent one.
  linesSeq: number | null;
  connections: Readonly<Record<string, RelayConnection>>;
};

export type RelayEvent =
  | { kind: 'connect'; connectionId: string }
  | { kind: 'message'; connectionId: string; message: RelayClientMessage }
  | { kind: 'disconnect'; connectionId: string };

export type RelayDelivery = { connectionId: string; message: RelayServerMessage };

// closedConnectionIds are sockets the relay expired: the handler closes them so the client reconnects and says hello again,
// instead of carrying on unrecognised on a socket the relay no longer knows.
export type RelayStep = { state: RelayState; deliveries: RelayDelivery[]; closedConnectionIds: string[] };

export const EMPTY_RELAY_STATE: RelayState = { lines: null, followedPlayer: null, isClearPending: false, linesSeq: null, connections: {} };

const connectionIdsWithRole = (state: RelayState, role: RelayRole) =>
  Object.entries(state.connections)
    .filter(([, connection]) => connection.role === role)
    .map(([connectionId]) => connectionId);

const toRole = (state: RelayState, role: RelayRole, message: RelayServerMessage): RelayDelivery[] =>
  connectionIdsWithRole(state, role).map((connectionId) => ({ connectionId, message }));

const unchanged = (state: RelayState): RelayStep => ({ state, deliveries: [], closedConnectionIds: [] });

const isFollowedPlayerGone = (state: RelayState) =>
  !state.followedPlayer || state.connections[state.followedPlayer]?.role !== 'player';

function clearLines(state: RelayState): RelayStep {
  const cleared = { ...state, lines: null, isClearPending: false };
  if (!state.lines) return unchanged(cleared);
  return { state: cleared, deliveries: toRole(cleared, 'glasses', { type: 'lines', lines: null }), closedConnectionIds: [] };
}

function withoutConnection(state: RelayState, connectionId: string): RelayState {
  const connections = Object.fromEntries(Object.entries(state.connections).filter(([id]) => id !== connectionId));
  return { ...state, connections };
}

function disconnect(state: RelayState, connectionId: string): RelayStep {
  if (!state.connections[connectionId]) return unchanged(state);
  const remaining = withoutConnection(state, connectionId);
  const isFollowedClearPending = connectionId === state.followedPlayer && state.isClearPending;
  return isFollowedClearPending ? clearLines(remaining) : unchanged(remaining);
}

// API Gateway's $disconnect is best effort, so a socket that stopped sending keepalives is dropped by whichever event comes next.
function expireStale(state: RelayState, nowMs: number, exceptConnectionId: string): RelayStep {
  const staleIds = Object.entries(state.connections)
    .filter(([id, connection]) => id !== exceptConnectionId && nowMs - connection.lastSeenMs > STALE_CONNECTION_MS)
    .map(([id]) => id);
  const expired = staleIds.reduce<RelayStep>((step, id) => {
    const next = disconnect(step.state, id);
    return { state: next.state, deliveries: [...step.deliveries, ...next.deliveries], closedConnectionIds: [] };
  }, unchanged(state));
  return { ...expired, closedConnectionIds: staleIds };
}

function touch(state: RelayState, connectionId: string, nowMs: number): RelayState {
  const role = state.connections[connectionId]?.role ?? null;
  return { ...state, connections: { ...state.connections, [connectionId]: { role, lastSeenMs: nowMs } } };
}

type MessageEvent<Type extends RelayClientMessage['type']> = {
  connectionId: string;
  message: Extract<RelayClientMessage, { type: Type }>;
};

type MessageHandlers = { [Type in RelayClientMessage['type']]: (state: RelayState, event: MessageEvent<Type>, nowMs: number) => RelayStep };

// An idle reader tab says lines: null on every connect; only the followed reader, or one returning after the
// followed reader went, may clear what the glasses show.
function clearLinesFrom(state: RelayState, connectionId: string): RelayStep {
  if (connectionId === state.followedPlayer || isFollowedPlayerGone(state)) return clearLines(state);
  return unchanged({ ...state, isClearPending: true });
}

// Only the followed reader's own messages are ordered: a new socket (a reconnect, another tab) starts its own count.
function isOutOfOrder(state: RelayState, connectionId: string, seq: number | undefined): boolean {
  if (connectionId !== state.followedPlayer || seq === undefined || state.linesSeq === null) return false;
  return seq <= state.linesSeq;
}

const MESSAGE_HANDLERS: MessageHandlers = {
  hello: (state, { connectionId, message }, nowMs) => {
    const connections = { ...state.connections, [connectionId]: { role: message.role, lastSeenMs: nowMs } };
    return { state: { ...state, connections }, deliveries: [{ connectionId, message: { type: 'lines', lines: state.lines } }], closedConnectionIds: [] };
  },
  lines: (state, { connectionId, message }) => {
    if (isOutOfOrder(state, connectionId, message.seq)) return unchanged(state);
    const linesSeq = message.seq ?? null;
    if (!message.lines) return clearLinesFrom({ ...state, linesSeq: connectionId === state.followedPlayer ? linesSeq : state.linesSeq }, connectionId);
    const next = { ...state, lines: message.lines, followedPlayer: connectionId, isClearPending: false, linesSeq };
    return { state: next, deliveries: toRole(next, 'glasses', { type: 'lines', lines: message.lines }), closedConnectionIds: [] };
  },
  command: (state, { message }, nowMs) => {
    const command: RelayServerMessage = { type: 'command', action: message.action, issuedMs: nowMs };
    // A followed reader that has gone (Safari reconnects on a new socket) falls back to every reader.
    const recipients = state.followedPlayer && !isFollowedPlayerGone(state) ? [state.followedPlayer] : connectionIdsWithRole(state, 'player');
    return { state, deliveries: recipients.map((connectionId) => ({ connectionId, message: command })), closedConnectionIds: [] };
  },
  keepalive: (state) => unchanged(state),
};

function handleMessage(state: RelayState, event: MessageEvent<RelayClientMessage['type']>, nowMs: number): RelayStep {
  const handle = MESSAGE_HANDLERS[event.message.type] as (state: RelayState, event: MessageEvent<RelayClientMessage['type']>, nowMs: number) => RelayStep;
  return handle(state, event, nowMs);
}

function handleEvent(state: RelayState, event: RelayEvent, nowMs: number): RelayStep {
  if (event.kind === 'disconnect') return disconnect(state, event.connectionId);
  const touched = touch(state, event.connectionId, nowMs);
  if (event.kind === 'connect') return unchanged(touched);
  return handleMessage(touched, event, nowMs);
}

/** Applies one API Gateway event to the stored state and lists the messages to send. */
export function applyRelayEvent(state: RelayState, event: RelayEvent, nowMs: number): RelayStep {
  const expired = expireStale(state, nowMs, event.connectionId);
  const handled = handleEvent(expired.state, event, nowMs);
  return { state: handled.state, deliveries: [...expired.deliveries, ...handled.deliveries], closedConnectionIds: expired.closedConnectionIds };
}
