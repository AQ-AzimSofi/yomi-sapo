/**
 * The Lambda behind the glasses relay's API Gateway WebSocket routes ($connect, $disconnect, $default).
 */
import { ApiGatewayManagementApiClient } from '@aws-sdk/client-apigatewaymanagementapi';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { createApiGatewayDeliverer } from './apiGatewayDeliverer';
import { createDynamoRelayStore } from './dynamoRelayStore';
import { processRelayEvent } from './relayProcessor';
import { isRelayTokenValid, relayEventFor } from './relaySocketEvents';
import type { RelaySocketEvent } from './relaySocketEvents';

type RelayResponse = { statusCode: number };

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

const relayToken = requireEnv('GLASSES_RELAY_TOKEN');
const deps = {
  store: createDynamoRelayStore(new DynamoDBClient({}), requireEnv('GLASSES_RELAY_TABLE')),
  deliverer: createApiGatewayDeliverer(new ApiGatewayManagementApiClient({ endpoint: requireEnv('GLASSES_RELAY_MANAGEMENT_ENDPOINT') })),
  nowMs: () => Date.now(),
};

export async function handler(socketEvent: RelaySocketEvent): Promise<RelayResponse> {
  const isConnect = socketEvent.requestContext.routeKey === '$connect';
  if (isConnect && !isRelayTokenValid(socketEvent.queryStringParameters?.token, relayToken)) return { statusCode: 401 };
  const event = relayEventFor(socketEvent);
  if (!event) return { statusCode: 400 };
  await processRelayEvent(deps, event);
  return { statusCode: 200 };
}
