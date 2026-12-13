import { describe, expect, it } from 'vitest';
import { isRelayTokenValid, relayEventFor } from './relaySocketEvents';

const socketEvent = (routeKey: string, body?: string) => ({ requestContext: { routeKey, connectionId: 'c1' }, body });

describe('isRelayTokenValid', () => {
  it('Test_isRelayTokenValid_AcceptsTheToken', () => {
    expect(isRelayTokenValid('secret', 'secret')).toBe(true);
  });

  it('Test_isRelayTokenValid_RejectsAnotherToken', () => {
    expect(isRelayTokenValid('secreT', 'secret')).toBe(false);
  });

  it('Test_isRelayTokenValid_RejectsAMissingToken', () => {
    expect(isRelayTokenValid(undefined, 'secret')).toBe(false);
  });
});

describe('relayEventFor', () => {
  it('Test_relayEventFor_MapsConnect', () => {
    expect(relayEventFor(socketEvent('$connect'))).toEqual({ kind: 'connect', connectionId: 'c1' });
  });

  it('Test_relayEventFor_MapsDisconnect', () => {
    expect(relayEventFor(socketEvent('$disconnect'))).toEqual({ kind: 'disconnect', connectionId: 'c1' });
  });

  it('Test_relayEventFor_ParsesAMessage', () => {
    expect(relayEventFor(socketEvent('$default', '{"type":"keepalive"}'))).toEqual({ kind: 'message', connectionId: 'c1', message: { type: 'keepalive' } });
  });

  it('Test_relayEventFor_IgnoresAMalformedMessage', () => {
    expect(relayEventFor(socketEvent('$default', 'not json'))).toBeNull();
  });
});
