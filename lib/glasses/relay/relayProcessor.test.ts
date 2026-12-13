import { describe, expect, it, vi } from 'vitest';
import { EMPTY_RELAY_STATE, STALE_CONNECTION_MS } from './relayCore';
import type { RelayState } from './relayCore';
import type { RelayServerMessage } from './relayMessages';
import { processRelayEvent } from './relayProcessor';
import type { DeliveryResult, RelayStateStore } from './relayProcessor';

const LINES = { previous: 'a', current: 'b', next: 'c' };
const NOW = 1_000;

function memoryStore(conflicts = 0) {
  const stored = { state: EMPTY_RELAY_STATE as RelayState, version: 0, conflictsLeft: conflicts, saves: 0 };
  const store: RelayStateStore = {
    load: async () => ({ state: stored.state, version: stored.version }),
    save: async (state, expectedVersion) => {
      stored.saves += 1;
      if (stored.conflictsLeft > 0) {
        stored.conflictsLeft -= 1;
        return false;
      }
      if (expectedVersion !== stored.version) return false;
      stored.state = state;
      stored.version += 1;
      return true;
    },
  };
  return { store, stored };
}

function recorder(goneIds: string[] = []) {
  const sent: { connectionId: string; message: RelayServerMessage }[] = [];
  const closed: string[] = [];
  const deliverer = {
    deliver: async (connectionId: string, message: RelayServerMessage): Promise<DeliveryResult> => {
      if (goneIds.includes(connectionId)) return 'gone';
      sent.push({ connectionId, message });
      return 'sent';
    },
    close: async (connectionId: string) => {
      closed.push(connectionId);
    },
  };
  return { deliverer, sent, closed };
}

async function seed(store: RelayStateStore, deliverer = recorder().deliverer) {
  const deps = { store, deliverer, nowMs: () => NOW };
  await processRelayEvent(deps, { kind: 'message', connectionId: 'reader', message: { type: 'hello', role: 'player' } });
  await processRelayEvent(deps, { kind: 'message', connectionId: 'glasses', message: { type: 'hello', role: 'glasses' } });
}

describe('processRelayEvent', () => {
  it('Test_processRelayEvent_SavesAndSendsTheStep', async () => {
    const { store, stored } = memoryStore();
    await seed(store);
    const { deliverer, sent } = recorder();
    await processRelayEvent({ store, deliverer, nowMs: () => NOW }, { kind: 'message', connectionId: 'reader', message: { type: 'lines', lines: LINES } });
    expect(stored.state.lines).toEqual(LINES);
    expect(sent).toEqual([{ connectionId: 'glasses', message: { type: 'lines', lines: LINES } }]);
  });

  it('Test_processRelayEvent_RetriesAfterAConflictingSave', async () => {
    const { store, stored } = memoryStore(2);
    await processRelayEvent({ store, deliverer: recorder().deliverer, nowMs: () => NOW }, { kind: 'connect', connectionId: 'reader' });
    expect(stored.saves).toBe(3);
    expect(Object.keys(stored.state.connections)).toEqual(['reader']);
  });

  it('Test_processRelayEvent_FailsLoudlyWhenAlwaysContended', async () => {
    const { store } = memoryStore(99);
    await expect(processRelayEvent({ store, deliverer: recorder().deliverer, nowMs: () => NOW }, { kind: 'connect', connectionId: 'reader' })).rejects.toThrow('contended');
  });

  it('Test_processRelayEvent_DisconnectsAGoneSocket', async () => {
    const { store, stored } = memoryStore();
    await seed(store);
    const { deliverer } = recorder(['glasses']);
    await processRelayEvent({ store, deliverer, nowMs: () => NOW }, { kind: 'message', connectionId: 'reader', message: { type: 'lines', lines: LINES } });
    expect(Object.keys(stored.state.connections)).toEqual(['reader']);
  });

  it('Test_processRelayEvent_ClosesAnExpiredSocket', async () => {
    const { store } = memoryStore();
    await seed(store);
    const { deliverer, closed } = recorder();
    await processRelayEvent({ store, deliverer, nowMs: () => NOW + STALE_CONNECTION_MS + 1 }, { kind: 'message', connectionId: 'glasses', message: { type: 'keepalive' } });
    expect(closed).toEqual(['reader']);
  });

  it('Test_processRelayEvent_AFailedCloseStillSendsTheMessages', async () => {
    const { store } = memoryStore();
    await seed(store);
    const { deliverer, sent } = recorder();
    const failingClose = { ...deliverer, close: async () => Promise.reject(new Error('throttled')) };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const later = NOW + STALE_CONNECTION_MS + 1;
    await processRelayEvent({ store, deliverer: failingClose, nowMs: () => later }, { kind: 'message', connectionId: 'glasses', message: { type: 'hello', role: 'glasses' } });
    expect(sent).toEqual([{ connectionId: 'glasses', message: { type: 'lines', lines: null } }]);
  });

  it('Test_processRelayEvent_AFailedDeliveryStillClosesExpiredSockets', async () => {
    const { store } = memoryStore();
    await seed(store);
    const { deliverer, closed } = recorder();
    const failingDeliver = { ...deliverer, deliver: async () => Promise.reject(new Error('throttled')) };
    const later = NOW + STALE_CONNECTION_MS + 1;
    const hello = processRelayEvent({ store, deliverer: failingDeliver, nowMs: () => later }, { kind: 'message', connectionId: 'glasses', message: { type: 'hello', role: 'glasses' } });
    await expect(hello).rejects.toThrow('throttled');
    expect(closed).toEqual(['reader']);
  });
});

