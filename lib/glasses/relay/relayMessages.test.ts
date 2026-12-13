import { describe, expect, it } from 'vitest';
import { parseRelayClientMessage } from './relayMessages';

const LINES = { previous: 'a', current: 'b', next: 'c' };
const parse = (message: unknown) => parseRelayClientMessage(JSON.stringify(message));

describe('parseRelayClientMessage', () => {
  it('Test_parseRelayClientMessage_ReadsHello', () => {
    expect(parse({ type: 'hello', role: 'glasses' })).toEqual({ type: 'hello', role: 'glasses' });
  });

  it('Test_parseRelayClientMessage_RejectsAnUnknownRole', () => {
    expect(parse({ type: 'hello', role: 'admin' })).toBeNull();
  });

  it('Test_parseRelayClientMessage_ReadsLines', () => {
    expect(parse({ type: 'lines', lines: LINES })).toEqual({ type: 'lines', lines: LINES });
  });

  it('Test_parseRelayClientMessage_ReadsClearedLines', () => {
    expect(parse({ type: 'lines', lines: null })).toEqual({ type: 'lines', lines: null });
  });

  it('Test_parseRelayClientMessage_RejectsOverlongLines', () => {
    expect(parse({ type: 'lines', lines: { ...LINES, current: 'x'.repeat(2_001) } })).toBeNull();
  });

  it('Test_parseRelayClientMessage_ReadsACommand', () => {
    expect(parse({ type: 'command', action: 'nextLine' })).toEqual({ type: 'command', action: 'nextLine' });
  });

  it('Test_parseRelayClientMessage_RejectsAnUnknownCommand', () => {
    expect(parse({ type: 'command', action: 'eject' })).toBeNull();
  });

  it('Test_parseRelayClientMessage_ReadsKeepalive', () => {
    expect(parse({ type: 'keepalive' })).toEqual({ type: 'keepalive' });
  });

  it('Test_parseRelayClientMessage_RejectsAPrototypeKeyAsType', () => {
    expect(parse({ type: 'valueOf' })).toBeNull();
  });

  it('Test_parseRelayClientMessage_RejectsMalformedJson', () => {
    expect(parseRelayClientMessage('{')).toBeNull();
  });

  it('Test_parseRelayClientMessage_ReadsASeq', () => {
    expect(parse({ type: 'lines', lines: LINES, seq: 3 })).toEqual({ type: 'lines', lines: LINES, seq: 3 });
  });

  it('Test_parseRelayClientMessage_RejectsANonIntegerSeq', () => {
    expect(parse({ type: 'lines', lines: null, seq: 1.5 })).toBeNull();
  });
});

