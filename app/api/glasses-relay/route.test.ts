import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/auth/guards', () => ({
  withAuth: (_policy: string, handler: (request: Request) => Promise<Response>) => handler,
}));

const { GET } = await import('./route');

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /api/glasses-relay', () => {
  it('Test_GET_ReturnsTheRelayLink', async () => {
    vi.stubEnv('GLASSES_RELAY_URL', 'wss://relay.example/ws');
    vi.stubEnv('GLASSES_RELAY_TOKEN', 'secret');
    const response = await GET(new Request('http://localhost/api/glasses-relay'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ relayUrl: 'wss://relay.example/ws', token: 'secret' });
  });

  it('Test_GET_AnswersNotConfiguredWithoutTheRelay', async () => {
    vi.stubEnv('GLASSES_RELAY_URL', '');
    vi.stubEnv('GLASSES_RELAY_TOKEN', '');
    const response = await GET(new Request('http://localhost/api/glasses-relay'));
    expect(response.status).toBe(503);
  });
});
