import {
  CANDLES_MAX_LIMIT,
  type Candle,
  type CandleInterval,
  type CandlesResponse,
  type InstrumentSymbol,
} from '@coin/shared';
import type { ApiResult } from '../../lib/api/api-client.js';
import type { CandlesRequest } from '../../lib/api/coin-api.js';
import type { ConnectionStatus } from '../../stores/market-store.js';

/** Retraso máximo del nuevo pedido al reconectar: 450 celulares no piden a la vez (Gerente). */
export const RECONNECT_JITTER_MS = 3_000;

/** El WebSocket de mercado volvió después de caerse (no la primera conexión). */
export function isReconnect(previous: ConnectionStatus, next: ConnectionStatus): boolean {
  return previous === 'reconnecting' && next === 'live';
}

export type HistoryLoaderOptions = {
  symbol: InstrumentSymbol;
  interval: CandleInterval;
  /** `api.getCandles` de `coin-api.ts`. */
  getCandles: (
    request: CandlesRequest,
    signal?: AbortSignal,
  ) => Promise<ApiResult<CandlesResponse>>;
  /** Llega solo con el historial del símbolo y la temporalidad pedidos, y si nadie lo canceló. */
  onHistory: (candles: readonly Candle[]) => void;
  random?: () => number;
};

export type HistoryLoader = {
  /**
   * Pide ya las últimas `CANDLES_MAX_LIMIT` velas o, con `from`, solo desde ese `openTime`, incluido.
   * Cancela el pedido anterior si sigue en curso.
   */
  load: (from?: number) => void;
  /** Lo mismo que `load`, después de un retraso aleatorio de 0 a `RECONNECT_JITTER_MS`. */
  reloadAfterReconnect: (from?: number) => void;
  /** Cancela el pedido en curso y el programado. Una respuesta tardía se ignora. */
  stop: () => void;
};

/**
 * Historial de velas de la gráfica (`GET /market/candles`). Si el pedido falla (sin red, 5xx o
 * respuesta inválida), la gráfica sigue solo con las velas en vivo: no hay datos inventados.
 */
export function createHistoryLoader(options: HistoryLoaderOptions): HistoryLoader {
  const random = options.random ?? Math.random;
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  function cancelTimer(): void {
    clearTimeout(timer);
    timer = undefined;
  }

  function load(from?: number): void {
    if (stopped) return;
    cancelTimer();
    controller?.abort();
    const current = new AbortController();
    controller = current;
    void options
      .getCandles(
        { symbol: options.symbol, interval: options.interval, from, limit: CANDLES_MAX_LIMIT },
        current.signal,
      )
      .then((result) => {
        if (stopped || controller !== current || !result.ok) return;
        const { symbol, interval, candles } = result.data;
        if (symbol !== options.symbol || interval !== options.interval) return;
        options.onHistory(candles);
      });
  }

  return {
    load,
    reloadAfterReconnect(from) {
      if (stopped) return;
      cancelTimer();
      timer = setTimeout(() => load(from), Math.floor(random() * RECONNECT_JITTER_MS));
    },
    stop() {
      stopped = true;
      cancelTimer();
      controller?.abort();
    },
  };
}
