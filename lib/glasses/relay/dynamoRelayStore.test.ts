import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { describe, expect, it } from 'vitest';
import { EMPTY_RELAY_STATE } from './relayCore';
import { createDynamoRelayStore } from './dynamoRelayStore';

type SentCommand = { input: Record<string, unknown> };

function fakeClient(answer: (command: SentCommand) => unknown) {
  const sent: SentCommand[] = [];
  const client = {
    send: async (command: SentCommand) => {
      sent.push(command);
      return answer(command);
    },
  } as unknown as DynamoDBClient;
  return { client, sent };
}

describe('createDynamoRelayStore', () => {
  it('Test_load_ReturnsTheEmptyStateWhenNothingIsStored', async () => {
    const { client } = fakeClient(() => ({}));
    expect(await createDynamoRelayStore(client, 'table').load()).toEqual({ state: EMPTY_RELAY_STATE, version: 0 });
  });

  it('Test_load_ReadsTheStoredStateAndVersion', async () => {
    const state = { ...EMPTY_RELAY_STATE, followedPlayer: 'reader' };
    const { client } = fakeClient(() => ({ Item: { pk: { S: 'relay' }, version: { N: '4' }, state: { S: JSON.stringify(state) } } }));
    expect(await createDynamoRelayStore(client, 'table').load()).toEqual({ state, version: 4 });
  });

  it('Test_save_FirstWriteRequiresNoExistingItem', async () => {
    const { client, sent } = fakeClient(() => ({}));
    expect(await createDynamoRelayStore(client, 'table').save(EMPTY_RELAY_STATE, 0)).toBe(true);
    expect(sent[0].input.ConditionExpression).toBe('attribute_not_exists(pk)');
  });

  it('Test_save_LaterWriteRequiresTheLoadedVersion', async () => {
    const { client, sent } = fakeClient(() => ({}));
    await createDynamoRelayStore(client, 'table').save(EMPTY_RELAY_STATE, 4);
    expect(sent[0].input).toMatchObject({ ConditionExpression: 'version = :expected', ExpressionAttributeValues: { ':expected': { N: '4' } } });
    expect((sent[0].input.Item as Record<string, unknown>).version).toEqual({ N: '5' });
  });

  it('Test_save_ReportsAConflict', async () => {
    const { client } = fakeClient(() => {
      throw new ConditionalCheckFailedException({ message: 'conflict', $metadata: {} });
    });
    expect(await createDynamoRelayStore(client, 'table').save(EMPTY_RELAY_STATE, 4)).toBe(false);
  });
});
