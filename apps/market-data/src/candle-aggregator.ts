import {
  CANDLE_INTERVAL_MS,
  type Candle,
  type CandleInterval,
  type InstrumentSymbol,
  type Tick,
} from '@coin/shared';

export type CandleUpdate = {
  /** Vela en curso tras el tick. */
  candle: Candle;
  /** Vela que el tick dio por terminada, al empezar un intervalo nuevo. */
  closed?: Candle;
};

const key = (symbol: InstrumentSymbol, interval: CandleInterval) => `${symbol}|${interval}`;

/** Construye en memoria la vela en curso de cada símbolo e intervalo a partir de los ticks. */
export class CandleAggregator {
  private readonly current = new Map<string, Candle>();

  update(tick: Tick, interval: CandleInterval): CandleUpdate {
    const intervalMs = CANDLE_INTERVAL_MS[interval];
    const openTime = Math.floor(tick.ts / intervalMs) * intervalMs;
    const previous = this.current.get(key(tick.symbol, interval));

    // Un tick de un intervalo ya terminado (reloj que retrocede) no reabre ni pisa una vela
    // guardada: la vela en curso sigue igual.
    if (previous && openTime < previous.openTime) return { candle: previous };

    if (previous && previous.openTime === openTime) {
      const candle: Candle = {
        ...previous,
        high: Math.max(previous.high, tick.last),
        low: Math.min(previous.low, tick.last),
        close: tick.last,
      };
      this.current.set(key(tick.symbol, interval), candle);
      return { candle };
    }

    const candle: Candle = {
      symbol: tick.symbol,
      interval,
      openTime,
      open: tick.last,
      high: tick.last,
      low: tick.last,
      close: tick.last,
      // Sin volumen en vivo en V0.1 (D-28).
      volume: 0,
    };
    this.current.set(key(tick.symbol, interval), candle);
    return previous ? { candle, closed: previous } : { candle };
  }

  /**
   * Siembra la vela en curso con la de Binance (paso 2), para que la vela del arranque o de después
   * de una caída tenga su open, high y low reales. Más nueva que la actual: la reemplaza sin darla
   * por terminada (la versión terminada llega con el mismo historial). Misma vela: open de
   * Binance, high y low extremos de las dos, close del último tick. Más vieja: se ignora. El
   * volumen sigue en 0 (D-28).
   */
  seed(candle: Candle): void {
    const k = key(candle.symbol, candle.interval);
    const current = this.current.get(k);
    if (!current || candle.openTime > current.openTime) {
      this.current.set(k, { ...candle, volume: 0 });
      return;
    }
    if (candle.openTime < current.openTime) return;
    this.current.set(k, {
      ...current,
      open: candle.open,
      high: Math.max(current.high, candle.high, candle.open),
      low: Math.min(current.low, candle.low, candle.open),
    });
  }

  /** Vela en curso del símbolo e intervalo, si ya hubo ticks. */
  currentCandle(symbol: InstrumentSymbol, interval: CandleInterval): Candle | undefined {
    return this.current.get(key(symbol, interval));
  }
}
