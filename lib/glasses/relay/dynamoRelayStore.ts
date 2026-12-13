import { ConditionalCheckFailedException, GetItemCommand, PutItemCommand } from '@aws-sdk/client-dynamodb';
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { EMPTY_RELAY_STATE } from './relayCore';
import type { RelayState } from './relayCore';
import type { RelayStateStore } from './relayProcessor';

// One user, one relay: the whole state is a single small item, so one conditional write keeps it consistent.
const RELAY_ITEM_KEY = { pk: { S: 'relay' } };

export function createDynamoRelayStore(client: DynamoDBClient, tableName: string): RelayStateStore {
  return {
    load: async () => {
      const { Item } = await client.send(new GetItemCommand({ TableName: tableName, Key: RELAY_ITEM_KEY, ConsistentRead: true }));
      if (!Item?.state?.S || !Item.version?.N) return { state: EMPTY_RELAY_STATE, version: 0 };
      return { state: JSON.parse(Item.state.S) as RelayState, version: Number(Item.version.N) };
    },
    save: async (state, expectedVersion) => {
      const condition = expectedVersion === 0 ? 'attribute_not_exists(pk)' : 'version = :expected';
      const values = expectedVersion === 0 ? undefined : { ':expected': { N: String(expectedVersion) } };
      try {
        await client.send(
          new PutItemCommand({
            TableName: tableName,
            Item: { ...RELAY_ITEM_KEY, version: { N: String(expectedVersion + 1) }, state: { S: JSON.stringify(state) } },
            ConditionExpression: condition,
            ExpressionAttributeValues: values,
          }),
        );
        return true;
      } catch (error) {
        if (error instanceof ConditionalCheckFailedException) return false;
        throw error;
      }
    },
  };
}
