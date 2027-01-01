import {
  marketServerMessageSchema,
  parseWsMessage,
  type CandleInterval,
  type InstrumentSymbol,
  type MarketClientMessage,
  type MarketServerMessage,
} from '@coin/shared';
import { createLiveSocket, type LiveSocketOptions } from './live-socket.js';

export type MarketSocketOptions = Pick<
  LiveSocketOptions,
  'url' | 'onState' | 'createSocket' | 'random'
> & { onMessage: (message: MarketServerMessage) => void };

export type MarketSocket = {
  /**
   * Fija la suscripción deseada. Se reenvía sola después de cada reconexión. Con `candleSymbols`
   * (contrato 2.1) llegan velas solo de esos símbolos; deben estar en `symbols`.
   */
  subscribe: (
    symbols: readonly InstrumentSymbol[],
    candleInterval: CandleInterval,
    candleSymbols?: readonly InstrumentSymbol[],
  ) => void;
  close: () => void;
};

/** WebSocket público de precios (`/ws/market`). */
export function createMarketSocket({ onMessage, ...options }: MarketSocketOptions): MarketSocket {
  let subscription: MarketClientMessage | undefined;

  const live = createLiveSocket({
    ...options,
    onOpen: () => {
      if (subscription) live.send(subscription);
    },
    onMessage: (text) => {
      const message = parseWsMessage(marketServerMessageSchema, text);
      if (message) onMessage(message);
    },
  });

  return {
    subscribe(symbols, candleInterval, candleSymbols) {
      subscription = {
        type: 'subscribe',
        symbols: [...symbols],
        candleInterval,
        ...(candleSymbols ? { candleSymbols: [...candleSymbols] } : {}),
      };
      live.send(subscription);
    },
    close: live.close,
  };
}
