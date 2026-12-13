import { processRelayEvent } from './relayProcessor';
import type { RelayDeliverer, RelayStateStore } from './relayProcessor';
import { isRelayTokenValid, relayEventFor } from './relaySocketEvents';
import type { RelaySocketEvent } from './relaySocketEvents';

type RelayResponse = { statusCode: number };

type RelayHandlerConfig = {
  relayToken: string;
  deps: { store: RelayStateStore; deliverer: RelayDeliverer; nowMs: () => number };
};

/** Routes one API Gateway WebSocket event; only $connect is checked, since API Gateway refuses the socket when it fails. */
export function createRelayHandler({ relayToken, deps }: RelayHandlerConfig) {
  return async (socketEvent: RelaySocketEvent): Promise<RelayResponse> => {
    const isConnect = socketEvent.requestContext.routeKey === '$connect';
    if (isConnect && !isRelayTokenValid(socketEvent.queryStringParameters?.token, relayToken)) return { statusCode: 401 };
    const event = relayEventFor(socketEvent);
    if (!event) return { statusCode: 400 };
    await processRelayEvent(deps, event);
    return { statusCode: 200 };
  };
}
