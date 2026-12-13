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
  // null tells the glasses the reader stopped.
  sendLines: (lines: GlassesLines | null) => void;
  close: () => void;
}

const OPEN = 1;
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 10_000;
// The cloud relay (API Gateway) never pings and drops a socket silent for 45 s; 15 s also stays under its 10-minute idle cut.
export const KEEPALIVE_MS = 15_000;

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
    keepaliveTimer: undefined as ReturnType<typeof setInterval> | undefined,
    isClosed: false,
    // Rises with every lines message, so the cloud relay can drop one that API Gateway delivers late.
    linesSeq: 0,
  };

  const sendLines = (lines: GlassesLines | null) => {
    if (connection.socket?.readyState !== OPEN) return;
    connection.linesSeq += 1;
    connection.socket.send(JSON.stringify({ type: 'lines', lines, seq: connection.linesSeq }));
  };

  const stopKeepalive = () => clearInterval(connection.keepaliveTimer);

  const scheduleRetry = () => {
    stopKeepalive();
    if (connection.isClosed) return;
    connection.retryTimer = setTimeout(connect, connection.retryMs);
    connection.retryMs = Math.min(connection.retryMs * 2, MAX_RETRY_MS);
  };

  // A constructor error (bad address, blocked by the browser) is retried like a dropped connection,
  // so it never escapes into React or a timer as an uncaught error.
  const openSocket = (): RelaySocket | null => {
    try {
      return createSocket(url);
    } catch {
      return null;
    }
  };

  function connect() {
    const socket = openSocket();
    connection.socket = socket;
    if (!socket) return scheduleRetry();
    socket.addEventListener('open', () => {
      connection.retryMs = FIRST_RETRY_MS;
      socket.send(JSON.stringify({ type: 'hello', role: 'player' }));
      // Sent even when null: the relay keeps the last lines, so a reader that died mid-sentence clears them on return.
      sendLines(getLines());
      stopKeepalive();
      connection.keepaliveTimer = setInterval(() => {
        if (socket.readyState === OPEN) socket.send(JSON.stringify({ type: 'keepalive' }));
      }, KEEPALIVE_MS);
    });
    socket.addEventListener('message', (event) => {
      const command = parseRelayCommand(String(event.data));
      if (command) onCommand(command);
    });
    socket.addEventListener('close', scheduleRetry);
  }

  connect();

  return {
    sendLines,
    close: () => {
      connection.isClosed = true;
      clearTimeout(connection.retryTimer);
      stopKeepalive();
      connection.socket?.close();
    },
  };
}
