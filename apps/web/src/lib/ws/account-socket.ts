import {
  WS_CLOSE_UNAUTHORIZED,
  accountServerMessageSchema,
  parseWsMessage,
  type AccountClientMessage,
  type AccountServerMessage,
} from '@coin/shared';
import { retryDelay, type SocketState } from './market-socket.js';

/** Lo mínimo que se usa de un WebSocket; permite sustituirlo en los tests. */
export type AccountSocketLike = {
  readyState: number;
  send: (data: string) => void;
  close: () => void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number }) => void) | null;
};

export type AccountSocketOptions = {
  url: string;
  onMessage: (message: AccountServerMessage) => void;
  onState: (state: SocketState) => void;
  /** La sesión no vale (cierre 4401 o `error` `unauthorized`). Ya no se reintenta. */
  onUnauthorized: () => void;
  createSocket?: (url: string) => AccountSocketLike;
  random?: () => number;
};

export type AccountSocket = { close: () => void };

const OPEN = 1;
const PING_MS = 20_000;
/** Sin ningún mensaje en este tiempo (ni siquiera un pong) la conexión se da por caída. */
const SILENCE_MS = 45_000;

/**
 * WebSocket privado de cuenta (`/ws/account`, D-04). Se autentica con la cookie que el navegador
 * envía al abrir; no hay mensaje `auth`. Tras cada (re)conexión el servidor manda
 * `account.snapshot`. Un 403 por `Origin` llega como un cierre sin código: es un problema de
 * conexión y se reintenta (B2).
 */
export function createAccountSocket(options: AccountSocketOptions): AccountSocket {
  const createSocket =
    options.createSocket ?? ((url: string) => new WebSocket(url) as unknown as AccountSocketLike);
  const random = options.random ?? Math.random;

  let socket: AccountSocketLike | undefined;
  let attempt = 0;
  let closed = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let lastMessageAt = 0;

  function send(message: AccountClientMessage): void {
    if (socket?.readyState === OPEN) socket.send(JSON.stringify(message));
  }

  function stopPing(): void {
    clearInterval(pingTimer);
    pingTimer = undefined;
  }

  function stop(): void {
    closed = true;
    clearTimeout(retryTimer);
    stopPing();
  }

  function unauthorized(): void {
    if (closed) return;
    stop();
    socket?.close();
    options.onUnauthorized();
  }

  function connect(): void {
    const current = createSocket(options.url);
    socket = current;

    current.onopen = () => {
      attempt = 0;
      lastMessageAt = Date.now();
      options.onState('open');
      stopPing();
      pingTimer = setInterval(() => {
        if (Date.now() - lastMessageAt > SILENCE_MS) {
          current.close();
          return;
        }
        send({ type: 'ping' });
      }, PING_MS);
    };

    current.onmessage = (event) => {
      lastMessageAt = Date.now();
      const message = parseWsMessage(accountServerMessageSchema, String(event.data));
      if (!message) return;
      if (message.type === 'error' && message.code === 'unauthorized') {
        unauthorized();
        return;
      }
      options.onMessage(message);
    };

    current.onclose = (event) => {
      if (socket !== current) return;
      stopPing();
      if (closed) return;
      if (event.code === WS_CLOSE_UNAUTHORIZED) {
        unauthorized();
        return;
      }
      attempt += 1;
      options.onState('reconnecting');
      retryTimer = setTimeout(connect, retryDelay(attempt, random));
    };
  }

  options.onState('connecting');
  connect();

  return {
    close() {
      stop();
      socket?.close();
    },
  };
}
