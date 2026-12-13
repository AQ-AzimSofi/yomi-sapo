import { describe, expect, it } from 'vitest';
import { EMPTY_RELAY_STATE, STALE_CONNECTION_MS, applyRelayEvent } from './relayCore';
import type { RelayEvent, RelayState } from './relayCore';
import type { RelayClientMessage } from './relayMessages';

const LINES = { previous: 'a', current: 'b', next: 'c' };
const NOW = 1_000_000;

const message = (connectionId: string, body: RelayClientMessage): RelayEvent => ({ kind: 'message', connectionId, message: body });

// Applies events in order at the same moment and returns the final state and the last event's deliveries.
function run(events: RelayEvent[], state: RelayState = EMPTY_RELAY_STATE, nowMs = NOW) {
  return events.reduce((step, event) => applyRelayEvent(step.state, event, nowMs), { state, deliveries: [], closedConnectionIds: [] } as ReturnType<typeof applyRelayEvent>);
}

const READER_AND_GLASSES = [
  message('reader', { type: 'hello', role: 'player' }),
  message('glasses', { type: 'hello', role: 'glasses' }),
];

describe('applyRelayEvent', () => {
  it('Test_applyRelayEvent_HelloAnswersWithTheCurrentLines', () => {
    const step = run([...READER_AND_GLASSES, message('reader', { type: 'lines', lines: LINES }), message('late', { type: 'hello', role: 'glasses' })]);
    expect(step.deliveries).toEqual([{ connectionId: 'late', message: { type: 'lines', lines: LINES } }]);
  });

  it('Test_applyRelayEvent_LinesGoToEveryGlasses', () => {
    const step = run([...READER_AND_GLASSES, message('reader', { type: 'lines', lines: LINES })]);
    expect(step.deliveries).toEqual([{ connectionId: 'glasses', message: { type: 'lines', lines: LINES } }]);
  });

  it('Test_applyRelayEvent_CommandGoesOnlyToTheFollowedReader', () => {
    const step = run([
      ...READER_AND_GLASSES,
      message('idle', { type: 'hello', role: 'player' }),
      message('reader', { type: 'lines', lines: LINES }),
      message('glasses', { type: 'command', action: 'toggle' }),
    ]);
    expect(step.deliveries).toEqual([{ connectionId: 'reader', message: { type: 'command', action: 'toggle', issuedMs: NOW } }]);
  });

  it('Test_applyRelayEvent_CommandGoesToEveryReaderWhenNoneIsFollowed', () => {
    const step = run([...READER_AND_GLASSES, message('glasses', { type: 'command', action: 'nextLine' })]);
    expect(step.deliveries.map((delivery) => delivery.connectionId)).toEqual(['reader']);
  });

  it('Test_applyRelayEvent_NullFromTheFollowedReaderClearsTheGlasses', () => {
    const step = run([...READER_AND_GLASSES, message('reader', { type: 'lines', lines: LINES }), message('reader', { type: 'lines', lines: null })]);
    expect(step.state.lines).toBeNull();
    expect(step.deliveries).toEqual([{ connectionId: 'glasses', message: { type: 'lines', lines: null } }]);
  });

  it('Test_applyRelayEvent_NullFromAnIdleTabIsHeldUntilTheFollowedReaderGoes', () => {
    const held = run([
      ...READER_AND_GLASSES,
      message('reader', { type: 'lines', lines: LINES }),
      message('idle', { type: 'hello', role: 'player' }),
      message('idle', { type: 'lines', lines: null }),
    ]);
    expect(held.state.lines).toEqual(LINES);
    const released = applyRelayEvent(held.state, { kind: 'disconnect', connectionId: 'reader' }, NOW);
    expect(released.state.lines).toBeNull();
    expect(released.deliveries).toEqual([{ connectionId: 'glasses', message: { type: 'lines', lines: null } }]);
  });

  it('Test_applyRelayEvent_NewLinesCancelAHeldClear', () => {
    const step = run([
      ...READER_AND_GLASSES,
      message('reader', { type: 'lines', lines: LINES }),
      message('idle', { type: 'hello', role: 'player' }),
      message('idle', { type: 'lines', lines: null }),
      message('reader', { type: 'lines', lines: LINES }),
      { kind: 'disconnect', connectionId: 'reader' },
    ]);
    expect(step.state.lines).toEqual(LINES);
  });

  it('Test_applyRelayEvent_StaleConnectionIsDroppedByTheNextEvent', () => {
    const before = run([...READER_AND_GLASSES, message('reader', { type: 'lines', lines: LINES })]);
    const later = NOW + STALE_CONNECTION_MS + 1;
    const step = applyRelayEvent(before.state, message('glasses', { type: 'command', action: 'toggle' }), later);
    expect(Object.keys(step.state.connections)).toEqual(['glasses']);
    expect(step.deliveries).toEqual([]);
  });

  it('Test_applyRelayEvent_KeepaliveKeepsAConnection', () => {
    const before = run([...READER_AND_GLASSES]);
    const midway = applyRelayEvent(before.state, message('reader', { type: 'keepalive' }), NOW + STALE_CONNECTION_MS);
    const step = applyRelayEvent(midway.state, message('glasses', { type: 'keepalive' }), NOW + STALE_CONNECTION_MS + 1);
    expect(Object.keys(step.state.connections).sort()).toEqual(['glasses', 'reader']);
  });

  it('Test_applyRelayEvent_DisconnectOfAnUnknownSocketChangesNothing', () => {
    const before = run([...READER_AND_GLASSES]);
    expect(applyRelayEvent(before.state, { kind: 'disconnect', connectionId: 'ghost' }, NOW).state).toEqual(before.state);
  });

  it('Test_applyRelayEvent_ExpiredConnectionIsListedForClosing', () => {
    const before = run([...READER_AND_GLASSES]);
    const step = applyRelayEvent(before.state, message('glasses', { type: 'keepalive' }), NOW + STALE_CONNECTION_MS + 1);
    expect(step.closedConnectionIds).toEqual(['reader']);
  });

  it('Test_applyRelayEvent_LiveConnectionsAreNotClosed', () => {
    const step = run([...READER_AND_GLASSES, message('reader', { type: 'keepalive' })]);
    expect(step.closedConnectionIds).toEqual([]);
  });

  it('Test_applyRelayEvent_DropsAnOlderLinesMessageFromTheFollowedReader', () => {
    const later = { previous: 'b', current: 'c', next: 'd' };
    const step = run([...READER_AND_GLASSES, message('reader', { type: 'lines', lines: later, seq: 2 }), message('reader', { type: 'lines', lines: LINES, seq: 1 })]);
    expect(step.state.lines).toEqual(later);
    expect(step.deliveries).toEqual([]);
  });

  it('Test_applyRelayEvent_DropsAnOlderClearFromTheFollowedReader', () => {
    const step = run([...READER_AND_GLASSES, message('reader', { type: 'lines', lines: LINES, seq: 2 }), message('reader', { type: 'lines', lines: null, seq: 1 })]);
    expect(step.state.lines).toEqual(LINES);
  });

  it('Test_applyRelayEvent_ANewSocketStartsItsOwnCount', () => {
    const step = run([
      ...READER_AND_GLASSES,
      message('reader', { type: 'lines', lines: LINES, seq: 9 }),
      message('reconnected', { type: 'hello', role: 'player' }),
      message('reconnected', { type: 'lines', lines: { ...LINES, current: 'new' }, seq: 1 }),
    ]);
    expect(step.state.lines?.current).toBe('new');
  });

  it('Test_applyRelayEvent_LinesWithoutSeqAreNeverDropped', () => {
    const step = run([...READER_AND_GLASSES, message('reader', { type: 'lines', lines: LINES, seq: 5 }), message('reader', { type: 'lines', lines: { ...LINES, current: 'x' } })]);
    expect(step.state.lines?.current).toBe('x');
  });
});

