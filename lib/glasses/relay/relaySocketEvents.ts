import { createHash, timingSafeEqual } from 'node:crypto';
import type { RelayEvent } from './relayCore';
import { parseRelayClientMessage } from './relayMessages';

export type RelaySocketEvent = {
  requestContext: { routeKey: string; connectionId: string };
  body?: string | null;
  queryStringParameters?: Record<string, string | undefined> | null;
};

const digest = (value: string) => createHash('sha256').update(value).digest();

// Browsers cannot set headers on a WebSocket, so the token comes as a query parameter; hashing first keeps the
// comparison constant-time whatever the lengths.
export function isRelayTokenValid(given: string | undefined, expected: string): boolean {
  if (!given) return false;
  return timingSafeEqual(digest(given), digest(expected));
}

export function relayEventFor(socketEvent: RelaySocketEvent): RelayEvent | null {
  const { routeKey, connectionId } = socketEvent.requestContext;
  if (routeKey === '$connect') return { kind: 'connect', connectionId };
  if (routeKey === '$disconnect') return { kind: 'disconnect', connectionId };
  const message = parseRelayClientMessage(socketEvent.body ?? '');
  return message ? { kind: 'message', connectionId, message } : null;
}
