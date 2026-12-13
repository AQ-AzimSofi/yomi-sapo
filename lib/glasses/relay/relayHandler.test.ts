import { describe, expect, it, vi } from 'vitest';
import { EMPTY_RELAY_STATE } from './relayCore';
import { createRelayHandler } from './relayHandler';

function handlerWithSpies() {
  const store = { load: vi.fn(async () => ({ state: EMPTY_RELAY_STATE, version: 0 })), save: vi.fn(async () => true) };
  const deliverer = { deliver: vi.fn(async () => 'sent' as const), close: vi.fn(async () => undefined) };
  const handle = createRelayHandler({ relayToken: 'secret', deps: { store, deliverer, nowMs: () => 0 } });
  return { handle, store };
}

const connectEvent = (token?: string) => ({
  requestContext: { routeKey: '$connect', connectionId: 'c1' },
  queryStringParameters: token === undefined ? null : { token },
});

describe('createRelayHandler', () => {
  it('Test_handler_RefusesAConnectWithoutAToken', async () => {
    const { handle, store } = handlerWithSpies();
    expect(await handle(connectEvent())).toEqual({ statusCode: 401 });
    expect(store.load).not.toHaveBeenCalled();
  });

  it('Test_handler_RefusesAConnectWithAWrongToken', async () => {
    const { handle, store } = handlerWithSpies();
    expect(await handle(connectEvent('guess'))).toEqual({ statusCode: 401 });
    expect(store.load).not.toHaveBeenCalled();
  });

  it('Test_handler_AcceptsAConnectWithTheToken', async () => {
    const { handle, store } = handlerWithSpies();
    expect(await handle(connectEvent('secret'))).toEqual({ statusCode: 200 });
    expect(store.save).toHaveBeenCalled();
  });

  it('Test_handler_MessagesOnAnAcceptedSocketNeedNoToken', async () => {
    const { handle, store } = handlerWithSpies();
    const response = await handle({ requestContext: { routeKey: '$default', connectionId: 'c1' }, body: '{"type":"keepalive"}' });
    expect(response).toEqual({ statusCode: 200 });
    expect(store.save).toHaveBeenCalled();
  });

  it('Test_handler_AnswersBadRequestForAMalformedMessage', async () => {
    const { handle } = handlerWithSpies();
    expect(await handle({ requestContext: { routeKey: '$default', connectionId: 'c1' }, body: 'nope' })).toEqual({ statusCode: 400 });
  });
});
