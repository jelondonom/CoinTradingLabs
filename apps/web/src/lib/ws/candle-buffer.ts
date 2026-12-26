import {
  CANDLES_MAX_LIMIT,
  CANDLE_INTERVAL_MS,
  type Candle,
  type CandleInterval,
  type InstrumentSymbol,
} from '@coin/shared';

type Listener = (candle: Candle) => void;

/**
 * Guarda las velas en vivo de todos los símbolos para una sola temporalidad.
 * Vive fuera de React: la gráfica se suscribe y actualiza su serie sin re-renderizar.
 */
export class CandleBuffer {
  private readonly bySymbol = new Map<InstrumentSymbol, Candle[]>();
  private readonly listeners = new Set<Listener>();
  private interval: CandleInterval;

  constructor(interval: CandleInterval) {
    this.interval = interval;
  }

  getInterval(): CandleInterval {
    return this.interval;
  }

  /** Fija la temporalidad y descarta todas las velas guardadas. */
  reset(interval: CandleInterval): void {
    this.interval = interval;
    this.bySymbol.clear();
  }

  /**
   * Junta el historial de `GET /market/candles` con las velas en vivo ya guardadas. Antes de la
   * última vela del historial manda el historial: llena los huecos de una reconexión. En la última
   * vela del historial gana la de mayor volumen (el volumen solo crece) y, si empatan, la del
   * WebSocket. Las velas en vivo posteriores se conservan. No avisa a los suscriptores: quien
   * pidió el historial vuelve a leer `get()`.
   */
  replaceHistory(symbol: InstrumentSymbol, history: readonly Candle[]): void {
    const valid = history.filter(
      (candle) => candle.symbol === symbol && candle.interval === this.interval,
    );
    const lastHistory = valid.at(-1);
    if (!lastHistory) return;
    const byTime = new Map<number, Candle>(valid.map((candle) => [candle.openTime, candle]));
    for (const live of this.bySymbol.get(symbol) ?? []) {
      if (live.openTime < lastHistory.openTime) {
        if (!byTime.has(live.openTime)) byTime.set(live.openTime, live);
      } else if (live.openTime > lastHistory.openTime || live.volume >= lastHistory.volume) {
        byTime.set(live.openTime, live);
      }
    }
    const merged = [...byTime.values()].sort((a, b) => a.openTime - b.openTime);
    this.bySymbol.set(symbol, merged.slice(-CANDLES_MAX_LIMIT));
  }

  /** Agrega o actualiza una vela. Ignora otras temporalidades y velas anteriores a la última. */
  push(candle: Candle): boolean {
    if (candle.interval !== this.interval) return false;
    let list = this.bySymbol.get(candle.symbol);
    if (!list) {
      list = [];
      this.bySymbol.set(candle.symbol, list);
    }
    const last = list.at(-1);
    if (last && candle.openTime < last.openTime) return false;
    if (last && candle.openTime === last.openTime) {
      list[list.length - 1] = candle;
    } else {
      list.push(candle);
      if (list.length > CANDLES_MAX_LIMIT) list.shift();
    }
    for (const listener of this.listeners) listener(candle);
    return true;
  }

  get(symbol: InstrumentSymbol): readonly Candle[] {
    return this.bySymbol.get(symbol) ?? [];
  }

  /**
   * `openTime` de la vela anterior al primer hueco o, sin huecos, de la última. Desde ahí, incluida,
   * hay que pedir velas después de una caída: la última pudo quedar a medias.
   */
  lastBeforeGap(symbol: InstrumentSymbol): number | undefined {
    const candles = this.get(symbol);
    const step = CANDLE_INTERVAL_MS[this.interval];
    const gap = candles.findIndex((candle, index) => {
      const next = candles[index + 1];
      return next !== undefined && next.openTime - candle.openTime > step;
    });
    // Sin huecos, `gap` es -1 y `at` da la última vela.
    return candles.at(gap)?.openTime;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
