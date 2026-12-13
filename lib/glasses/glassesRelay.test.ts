import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEEPALIVE_MS, connectGlassesRelay, type RelaySocket } from './glassesRelay';

const LINES = { previous: '前。', current: '今。', next: '次。' };

class FakeSocket implements RelaySocket {
  readyState = 0;
  sent: unknown[] = [];
  closed = false;
  private listeners = new Map<string, ((event: { data: unknown }) => void)[]>();

  addEventListener(type: string, listener: (event: { data: unknown }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  close() {
    this.closed = true;
  }

  emit(type: 'open' | 'close' | 'message', data?: unknown) {
    if (type === 'open') this.readyState = 1;
    if (type === 'close') this.readyState = 3;
    this.listeners.get(type)?.forEach((listener) => listener({ data }));
  }
}

function connectWithFakes(getLines = () => LINES as typeof LINES | null) {
  const sockets: FakeSocket[] = [];
  const onCommand = vi.fn();
  const relay = connectGlassesRelay({
    url: 'wss://relay.example/ws?token=t',
    getLines,
    onCommand,
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
  });
  return { relay, sockets, onCommand };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('connectGlassesRelay', () => {
  it('Test_connectGlassesRelay_SaysHelloAndSendsTheCurrentLinesOnOpen', () => {
    const { sockets } = connectWithFakes();
    sockets[0].emit('open');
    expect(sockets[0].sent).toEqual([{ type: 'hello', role: 'player' }, { type: 'lines', lines: LINES, seq: 1 }]);
  });

  it('Test_connectGlassesRelay_NotReading_SendsNullLinesOnOpen', () => {
    const { sockets } = connectWithFakes(() => null);
    sockets[0].emit('open');
    expect(sockets[0].sent).toEqual([{ type: 'hello', role: 'player' }, { type: 'lines', lines: null, seq: 1 }]);
  });

  it('Test_connectGlassesRelay_SendsNoLinesBeforeTheSocketIsOpen', () => {
    const { relay, sockets } = connectWithFakes(() => null);
    relay.sendLines(LINES);
    expect(sockets[0].sent).toEqual([]);
  });

  it('Test_connectGlassesRelay_PassesCommandsOn', () => {
    const { sockets, onCommand } = connectWithFakes();
    sockets[0].emit('open');
    sockets[0].emit('message', '{"type":"command","action":"toggle","issuedMs":1}');
    expect(onCommand).toHaveBeenCalledWith('toggle');
  });

  it('Test_connectGlassesRelay_ReconnectsAfterTheSocketCloses', () => {
    vi.useFakeTimers();
    const { sockets } = connectWithFakes();
    sockets[0].emit('close');
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
  });

  it('Test_connectGlassesRelay_RetriesWhenTheSocketCannotBeCreated', () => {
    vi.useFakeTimers();
    const attempts: string[] = [];
    connectGlassesRelay({
      url: 'wss://relay.example/ws',
      getLines: () => null,
      onCommand: vi.fn(),
      createSocket: (url) => {
        attempts.push(url);
        throw new Error('SecurityError');
      },
    });
    vi.advanceTimersByTime(1_000);
    expect(attempts).toHaveLength(2);
  });

  it('Test_connectGlassesRelay_SendsNullLinesWhenTheReaderStops', () => {
    const { relay, sockets } = connectWithFakes(() => null);
    sockets[0].emit('open');
    relay.sendLines(null);
    expect(sockets[0].sent.at(-1)).toMatchObject({ type: 'lines', lines: null });
  });

  it('Test_connectGlassesRelay_StopsReconnectingOnceClosed', () => {
    vi.useFakeTimers();
    const { relay, sockets } = connectWithFakes();
    relay.close();
    sockets[0].emit('close');
    vi.advanceTimersByTime(20_000);
    expect(sockets).toHaveLength(1);
    expect(sockets[0].closed).toBe(true);
  });

  it('Test_connectGlassesRelay_SendsAKeepaliveWhileOpen', () => {
    vi.useFakeTimers();
    const { sockets } = connectWithFakes();
    sockets[0].emit('open');
    vi.advanceTimersByTime(KEEPALIVE_MS);
    expect(sockets[0].sent.at(-1)).toEqual({ type: 'keepalive' });
  });

  it('Test_connectGlassesRelay_StopsTheKeepaliveWhenTheSocketCloses', () => {
    vi.useFakeTimers();
    const { sockets } = connectWithFakes();
    sockets[0].emit('open');
    sockets[0].emit('close');
    // Only the reconnect timer is left.
    expect(vi.getTimerCount()).toBe(1);
  });

  it('Test_connectGlassesRelay_CloseStopsTheKeepalive', () => {
    vi.useFakeTimers();
    const { relay, sockets } = connectWithFakes();
    sockets[0].emit('open');
    relay.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('Test_connectGlassesRelay_NumbersEachLinesMessage', () => {
    const { relay, sockets } = connectWithFakes();
    sockets[0].emit('open');
    relay.sendLines(LINES);
    expect(sockets[0].sent.slice(1).map((message) => (message as { seq: number }).seq)).toEqual([1, 2]);
  });
});
