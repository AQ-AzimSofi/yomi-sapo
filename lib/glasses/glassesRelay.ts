import type { GlassesCommand, GlassesLines } from './glassesLink';
import { parseRelayCommand } from './glassesLink';

/** The part of a WebSocket the relay connection uses. */
export interface RelaySocket {
  readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: 'open' | 'close', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
}

interface GlassesRelayOptions {
  url: string;
  // Read on every (re)connect, so a relay that restarts gets the sentence being read straight away.
  getLines: () => GlassesLines | null;
  onCommand: (command: GlassesCommand) => void;
  createSocket?: (url: string) => RelaySocket;
}

export interface GlassesRelay {
  sendLines: (lines: GlassesLines) => void;
  close: () => void;
}

const OPEN = 1;
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 10_000;

/** Connects as a player and reconnects with backoff until closed. */
export function connectGlassesRelay({
  url,
  getLines,
  onCommand,
  createSocket = (socketUrl) => new WebSocket(socketUrl),
}: GlassesRelayOptions): GlassesRelay {
  const connection = {
    socket: null as RelaySocket | null,
    retryMs: FIRST_RETRY_MS,
    retryTimer: undefined as ReturnType<typeof setTimeout> | undefined,
    isClosed: false,
  };

  const sendLines = (lines: GlassesLines) => {
    if (connection.socket?.readyState !== OPEN) return;
    connection.socket.send(JSON.stringify({ type: 'lines', lines }));
  };

  const connect = () => {
    const socket = createSocket(url);
    connection.socket = socket;
    socket.addEventListener('open', () => {
      connection.retryMs = FIRST_RETRY_MS;
      socket.send(JSON.stringify({ type: 'hello', role: 'player' }));
      const lines = getLines();
      if (lines) sendLines(lines);
    });
    socket.addEventListener('message', (event) => {
      const command = parseRelayCommand(String(event.data));
      if (command) onCommand(command);
    });
    socket.addEventListener('close', () => {
      if (connection.isClosed) return;
      connection.retryTimer = setTimeout(connect, connection.retryMs);
      connection.retryMs = Math.min(connection.retryMs * 2, MAX_RETRY_MS);
    });
  };

  connect();

  return {
    sendLines,
    close: () => {
      connection.isClosed = true;
      clearTimeout(connection.retryTimer);
      connection.socket?.close();
    },
  };
}
