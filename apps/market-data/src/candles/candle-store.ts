import type { Candle, CandleInterval, InstrumentSymbol } from '@coin/shared';

export type CandleQuery = {
  symbol: InstrumentSymbol;
  interval: CandleInterval;
  /** `openTime` mínimo, incluido. Sin valor, sin límite inferior. */
  from?: number | undefined;
  /** `openTime` máximo, incluido. Sin valor, sin límite superior. */
  to?: number | undefined;
  /** Se devuelven las últimas `limit` velas del rango. */
  limit: number;
};

/**
 * Velas terminadas. La vela en curso vive en `CandleAggregator`, nunca aquí. Asíncrono porque el
 * almacén de Postgres (paso 4 del plan) lo es.
 */
export interface CandleStore {
  /**
   * Guarda velas terminadas. Una vela con el mismo símbolo, intervalo y `openTime` reemplaza a la
   * anterior.
   */
  addClosed(candles: readonly Candle[]): Promise<void>;
  /** Velas del rango en orden ascendente por `openTime`, sin repetir. */
  query(query: CandleQuery): Promise<Candle[]>;
}
