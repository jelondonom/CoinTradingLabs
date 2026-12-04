import {
  SYMBOLS,
  WS_MARKET_PATH,
  type CandleInterval,
  type MarketServerMessage,
  type Tick,
} from '@coin/shared';
import { useMarketStore } from '../../stores/market-store.js';
import { CandleBuffer } from './candle-buffer.js';
import { createMarketSocket, type MarketSocket } from './market-socket.js';

/** Los ticks se agrupan y llegan a React como mucho cuatro veces por segundo. */
const TICK_FLUSH_MS = 250;
/** Cada cuánto avanza el reloj sin conexión: basta para notar un umbral de 30 s. */
export const OFFLINE_CLOCK_MS = 1_000;

/** Velas en vivo de la temporalidad activa. La gráfica las lee sin pasar por React. */
export const candleBuffer = new CandleBuffer('1m');

let socket: MarketSocket | undefined;

/** Atiende un mensaje del servidor. Los ticks quedan en `pending` hasta el próximo lote. */
export function handleMarketMessage(
  message: MarketServerMessage,
  pending: Map<Tick['symbol'], Tick>,
): void {
  switch (message.type) {
    case 'tick':
      pending.set(message.data.symbol, message.data);
      return;
    case 'candle':
      candleBuffer.push(message.data);
      return;
    case 'status':
      useMarketStore.getState().setStatus(message.data);
      return;
    default:
      return;
  }
}

/**
 * Reloj que mueve `clock` del store cada `OFFLINE_CLOCK_MS` solo mientras no hay conexión, para que
 * un símbolo pase a `stale` cuando su último tick supera `staleAfterMs` (D-29). Con conexión no
 * corre: el estado lo decide el `status` del servidor.
 */
export function createOfflineClock(
  setClock: (now: number) => void,
  now: () => number = Date.now,
): { update: (connected: boolean) => void; stop: () => void } {
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };
  return {
    update(connected) {
      if (connected) {
        stop();
        return;
      }
      if (timer !== undefined) return;
      setClock(now());
      timer = setInterval(() => setClock(now()), OFFLINE_CLOCK_MS);
    },
    stop,
  };
}

/** Abre la conexión de mercado y la mantiene. Devuelve la función que la cierra. */
export function startMarketFeed(): () => void {
  const pending = new Map<Tick['symbol'], Tick>();
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const offlineClock = createOfflineClock(useMarketStore.getState().setClock);

  const current = createMarketSocket({
    url: `${protocol}://${window.location.host}${WS_MARKET_PATH}`,
    onMessage: (message) => handleMarketMessage(message, pending),
    onState: (state) => {
      useMarketStore.getState().setConnection(state === 'open' ? 'live' : state);
      offlineClock.update(state === 'open');
    },
  });
  socket = current;
  current.subscribe(SYMBOLS, candleBuffer.getInterval());

  const flushTimer = window.setInterval(() => {
    if (pending.size === 0) return;
    useMarketStore.getState().applyTicks([...pending.values()]);
    pending.clear();
  }, TICK_FLUSH_MS);

  return () => {
    window.clearInterval(flushTimer);
    offlineClock.stop();
    current.close();
    if (socket === current) socket = undefined;
  };
}

/** Cambia la temporalidad de las velas que envía el servidor. */
export function setCandleInterval(interval: CandleInterval): void {
  if (candleBuffer.setInterval(interval)) socket?.subscribe(SYMBOLS, interval);
}
