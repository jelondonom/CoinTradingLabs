import {
  SYMBOLS,
  WS_MARKET_PATH,
  type CandleInterval,
  type InstrumentSymbol,
  type MarketServerMessage,
  type Tick,
} from '@coin/shared';
import { useMarketStore } from '../../stores/market-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { CandleBuffer } from './candle-buffer.js';
import { createMarketSocket, type MarketSocket } from './market-socket.js';

/** Los ticks se agrupan y llegan a React como mucho cuatro veces por segundo. */
const TICK_FLUSH_MS = 250;
/** Cada cuánto avanza el reloj sin conexión: basta para notar un umbral de 30 s. */
export const OFFLINE_CLOCK_MS = 1_000;

/** Velas en vivo de la gráfica (símbolo y temporalidad activos). La gráfica las lee sin React. */
export const candleBuffer = new CandleBuffer('1m');

let socket: MarketSocket | undefined;
/** Símbolo de la gráfica. Antes de que la gráfica lo fije, el de la interfaz. */
let chartSymbol: InstrumentSymbol | undefined;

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
  chartSymbol ??= useUiStore.getState().symbol;
  current.subscribe(SYMBOLS, candleBuffer.getInterval(), [chartSymbol]);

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

/**
 * Fija de qué símbolo y temporalidad llegan velas (contrato 2.1): solo las del símbolo de la
 * gráfica. Los ticks siguen llegando de los 31 símbolos. Al cambiar, se descartan las velas en
 * vivo anteriores: el historial nuevo llega por REST.
 */
export function setChartSubscription(symbol: InstrumentSymbol, interval: CandleInterval): void {
  if (symbol === chartSymbol && interval === candleBuffer.getInterval()) return;
  chartSymbol = symbol;
  candleBuffer.reset(interval);
  socket?.subscribe(SYMBOLS, interval, [symbol]);
}
