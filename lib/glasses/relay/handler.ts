/**
 * The Lambda behind the glasses relay's API Gateway WebSocket routes ($connect, $disconnect, $default).
 */
import { ApiGatewayManagementApiClient } from '@aws-sdk/client-apigatewaymanagementapi';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { createApiGatewayDeliverer } from './apiGatewayDeliverer';
import { createDynamoRelayStore } from './dynamoRelayStore';
import { createRelayHandler } from './relayHandler';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export const handler = createRelayHandler({
  relayToken: requireEnv('GLASSES_RELAY_TOKEN'),
  deps: {
    store: createDynamoRelayStore(new DynamoDBClient({}), requireEnv('GLASSES_RELAY_TABLE')),
    deliverer: createApiGatewayDeliverer(new ApiGatewayManagementApiClient({ endpoint: requireEnv('GLASSES_RELAY_MANAGEMENT_ENDPOINT') })),
    nowMs: () => Date.now(),
  },
});
