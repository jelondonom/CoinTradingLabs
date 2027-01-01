import {
  WS_CLOSE_UNAUTHORIZED,
  accountServerMessageSchema,
  parseWsMessage,
  type AccountServerMessage,
} from '@coin/shared';
import { createLiveSocket, type LiveSocket, type LiveSocketOptions } from './live-socket.js';

export type AccountSocketOptions = Pick<
  LiveSocketOptions,
  'url' | 'onState' | 'createSocket' | 'random'
> & {
  onMessage: (message: AccountServerMessage) => void;
  /** La sesión no vale (cierre 4401 o `error` `unauthorized`). Ya no se reintenta. */
  onUnauthorized: () => void;
};

export type AccountSocket = Pick<LiveSocket, 'check' | 'close'>;

/**
 * WebSocket privado de cuenta (`/ws/account`, D-04). Se autentica con la cookie que el navegador
 * envía al abrir; no hay mensaje `auth`. Tras cada (re)conexión el servidor manda
 * `account.snapshot`. Un 403 por `Origin` llega como un cierre sin código: es un problema de
 * conexión y se reintenta (B2).
 */
export function createAccountSocket({
  onMessage,
  onUnauthorized,
  ...options
}: AccountSocketOptions): AccountSocket {
  function unauthorized(): void {
    live.close();
    onUnauthorized();
  }

  const live = createLiveSocket({
    ...options,
    onMessage: (text) => {
      const message = parseWsMessage(accountServerMessageSchema, text);
      if (!message) return;
      if (message.type === 'error' && message.code === 'unauthorized') unauthorized();
      else onMessage(message);
    },
    onClose: (code) => {
      if (code === WS_CLOSE_UNAUTHORIZED) unauthorized();
    },
  });
  return live;
}
