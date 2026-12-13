import { applyRelayEvent } from './relayCore';
import type { RelayEvent, RelayState, RelayStep } from './relayCore';
import type { RelayServerMessage } from './relayMessages';

export type StoredRelayState = { state: RelayState; version: number };

export interface RelayStateStore {
  load(): Promise<StoredRelayState>;
  // false when another event saved first, so the caller reloads and applies its event again.
  save(state: RelayState, expectedVersion: number): Promise<boolean>;
}

export type DeliveryResult = 'sent' | 'gone';

export interface RelayDeliverer {
  deliver(connectionId: string, message: RelayServerMessage): Promise<DeliveryResult>;
  // Closing a socket the relay expired makes its client reconnect and say hello again.
  close(connectionId: string): Promise<void>;
}

type RelayProcessorDeps = { store: RelayStateStore; deliverer: RelayDeliverer; nowMs: () => number };

// Two clients rarely send at the same moment; a handful of retries covers it.
const MAX_SAVE_ATTEMPTS = 5;
// A socket found gone while sending is disconnected, which can send to another gone socket; this bounds that chain.
const MAX_GONE_ROUNDS = 3;

async function saveEvent(deps: RelayProcessorDeps, event: RelayEvent, attempt = 1): Promise<RelayStep> {
  const loaded = await deps.store.load();
  const step = applyRelayEvent(loaded.state, event, deps.nowMs());
  if (await deps.store.save(step.state, loaded.version)) return step;
  if (attempt >= MAX_SAVE_ATTEMPTS) throw new Error(`relay state stayed contended after ${MAX_SAVE_ATTEMPTS} attempts`);
  return saveEvent(deps, event, attempt + 1);
}

/** Applies one event under optimistic locking, sends its messages, and disconnects sockets that turn out to be gone. */
export async function processRelayEvent(deps: RelayProcessorDeps, event: RelayEvent, goneRound = 1): Promise<void> {
  const { deliveries, closedConnectionIds } = await saveEvent(deps, event);
  await Promise.all(closedConnectionIds.map((connectionId) => deps.deliverer.close(connectionId)));
  const results = await Promise.all(deliveries.map((delivery) => deps.deliverer.deliver(delivery.connectionId, delivery.message)));
  const goneIds = [...new Set(deliveries.filter((_, index) => results[index] === 'gone').map((delivery) => delivery.connectionId))];
  if (goneIds.length === 0 || goneRound >= MAX_GONE_ROUNDS) return;
  for (const connectionId of goneIds) {
    await processRelayEvent(deps, { kind: 'disconnect', connectionId }, goneRound + 1);
  }
}
