import {
  CANDLE_INTERVAL_MS,
  type Candle,
  type CandleInterval,
  type InstrumentSymbol,
  type Tick,
} from '@coin/shared';
import {
  DERIVED_INTERVALS,
  addMinute,
  deriveFromMinutes,
  periodStart,
  startDerived,
  type DerivedCandle,
} from './candles/derive.js';

export type CandleUpdate = {
  /** Vela en curso de cada intervalo tras el tick, empezando por la de 1m. */
  candles: Candle[];
  /** Velas que el tick dio por terminadas: la de 1m y las mayores que cambiaron de período. */
  closed: Candle[];
};

const MINUTE_MS = CANDLE_INTERVAL_MS['1m'];

const key = (symbol: InstrumentSymbol, interval: CandleInterval) => `${symbol}|${interval}`;

const sameOhlc = (a: Candle, b: Candle) =>
  a.open === b.open && a.high === b.high && a.low === b.low && a.close === b.close;

/**
 * Construye en memoria la vela en curso de cada símbolo e intervalo. Los ticks arman la de 1m; la
 * de 1m arma las de 5m, 15m, 1h, 4h y 1d (paso 3), así que todas salen de la misma fuente.
 */
export class CandleAggregator {
  /** Vela de 1m en curso por símbolo. */
  private readonly minutes = new Map<InstrumentSymbol, Candle>();
  /** Vela mayor en curso por símbolo e intervalo. */
  private readonly derived = new Map<string, DerivedCandle>();
  /** Última vela mayor terminada aquí: el historial de una reconexión todavía puede completarla. */
  private readonly lastClosed = new Map<string, DerivedCandle>();

  update(tick: Tick): CandleUpdate {
    const openTime = periodStart('1m', tick.ts);
    const previous = this.minutes.get(tick.symbol);

    // Un tick de un minuto ya terminado (reloj que retrocede) no reabre ni pisa una vela guardada:
    // las velas en curso siguen igual.
    if (previous && openTime < previous.openTime) {
      return { candles: this.currentCandles(tick.symbol), closed: [] };
    }

    const closed: Candle[] = [];
    let minute: Candle;
    if (previous && previous.openTime === openTime) {
      minute = {
        ...previous,
        high: Math.max(previous.high, tick.last),
        low: Math.min(previous.low, tick.last),
        close: tick.last,
      };
    } else {
      minute = {
        symbol: tick.symbol,
        interval: '1m',
        openTime,
        open: tick.last,
        high: tick.last,
        low: tick.last,
        close: tick.last,
        // Sin volumen en vivo en V0.1 (D-28).
        volume: 0,
      };
      if (previous) closed.push(previous);
    }
    this.minutes.set(tick.symbol, minute);
    closed.push(...this.addLiveMinute(minute));
    return { candles: this.currentCandles(tick.symbol), closed };
  }

  /**
   * Suma el historial de 1m de una reconexión (velas terminadas de un símbolo, en orden) a las velas
   * mayores y devuelve las mayores terminadas que cambió o completó. Solo toca la vela mayor en
   * curso, la última terminada aquí si el historial empalma con ella, y los períodos que el
   * historial cubre enteros entre las dos. Nunca una vela mayor más vieja: esa ya está completa o
   * vino directo de Binance.
   */
  foldHistory(minutes: readonly Candle[]): Candle[] {
    const ordered = minutes
      .filter((minute) => minute.interval === '1m')
      .sort((a, b) => a.openTime - b.openTime);
    const first = ordered[0];
    if (!first) return [];
    const historyStart = first.openTime;
    const closed: Candle[] = [];

    for (const interval of DERIVED_INTERVALS) {
      const k = key(first.symbol, interval);
      let current = this.derived.get(k);
      // Sin vela en curso no hay nada que completar: la arman los ticks o la semilla de Binance.
      if (!current) continue;
      let last = this.lastClosed.get(k);
      // Una vela se completa con el historial solo si este empieza donde ella se quedó.
      const joins = (derived: DerivedCandle) => historyStart <= derived.lastMinute + MINUTE_MS;
      const continuesLast = last !== undefined && joins(last);
      let lastChanged = false;
      // ¿La vela en curso quedará completa si el historial la termina? Si no, no se guarda: tras
      // una caída larga, la versión entera llega directo de Binance (P2).
      let currentComplete = joins(current);
      const gap: Candle[] = [];

      for (const minute of ordered) {
        if (minute.symbol !== first.symbol) continue;
        const period = periodStart(interval, minute.openTime);
        if (period === current.candle.openTime) {
          current = addMinute(current, minute);
        } else if (period > current.candle.openTime) {
          // Historial más nuevo que los ticks: la vela en curso termina aquí.
          if (lastChanged && last) closed.push(last.candle);
          lastChanged = false;
          if (currentComplete) {
            closed.push(current.candle);
            last = current;
          }
          current = startDerived(interval, minute);
          currentComplete = period >= historyStart;
        } else if (last && period === last.candle.openTime) {
          if (continuesLast) {
            const merged = addMinute(last, minute);
            // Solo se vuelve a guardar si el historial la cambió.
            if (!sameOhlc(merged.candle, last.candle)) lastChanged = true;
            last = merged;
          }
        } else if (last && period > last.candle.openTime && period >= historyStart) {
          gap.push(minute);
        }
      }

      this.derived.set(k, current);
      if (lastChanged && last) closed.push(last.candle);
      const gapCandles = deriveFromMinutes(interval, gap);
      closed.push(...gapCandles.map((derived) => derived.candle));
      const newestGap = gapCandles.at(-1);
      const newest =
        newestGap && (!last || newestGap.candle.openTime > last.candle.openTime) ? newestGap : last;
      if (newest) this.lastClosed.set(k, newest);
    }
    return closed;
  }

  /**
   * Siembra la vela en curso con la de Binance (paso 2), para que la vela del arranque o de después
   * de una caída tenga su open, high y low reales. Más nueva que la actual: la reemplaza sin darla
   * por terminada (la versión terminada llega con el mismo historial). Misma vela: open de
   * Binance, high y low extremos de las dos, close del último tick. Más vieja: se ignora. El
   * volumen sigue en 0 (D-28). Una vela de 1m sembrada también se suma a las mayores: devuelve las
   * mayores que eso dio por terminadas.
   */
  seed(candle: Candle): Candle[] {
    if (candle.interval === '1m') {
      const current = this.minutes.get(candle.symbol);
      if (current && candle.openTime < current.openTime) return [];
      this.minutes.set(
        candle.symbol,
        !current || candle.openTime > current.openTime
          ? { ...candle, volume: 0 }
          : {
              ...current,
              open: candle.open,
              high: Math.max(current.high, candle.high, candle.open),
              low: Math.min(current.low, candle.low, candle.open),
            },
      );
      return this.addLiveMinute(this.minutes.get(candle.symbol)!);
    }

    const k = key(candle.symbol, candle.interval);
    const current = this.derived.get(k);
    if (!current || candle.openTime > current.candle.openTime) {
      // El open de Binance es el del período entero: ningún minuto lo cambia después.
      this.derived.set(k, {
        candle: { ...candle, volume: 0 },
        firstMinute: Number.NEGATIVE_INFINITY,
        lastMinute: candle.openTime,
      });
      return [];
    }
    if (candle.openTime < current.candle.openTime) return [];
    this.derived.set(k, {
      candle: {
        ...current.candle,
        open: candle.open,
        high: Math.max(current.candle.high, candle.high, candle.open),
        low: Math.min(current.candle.low, candle.low, candle.open),
      },
      firstMinute: Number.NEGATIVE_INFINITY,
      lastMinute: current.lastMinute,
    });
    return [];
  }

  /**
   * Velas mayores terminadas que llegaron directo de Binance: mandan sobre las derivadas. Si la
   * última terminada aquí ya está entre ellas, el historial de 1m deja de tocarla.
   */
  acceptClosed(candles: readonly Candle[]): void {
    for (const candle of candles) {
      if (candle.interval === '1m') continue;
      const k = key(candle.symbol, candle.interval);
      const last = this.lastClosed.get(k);
      if (last && last.candle.openTime <= candle.openTime) this.lastClosed.delete(k);
    }
  }

  /** Vela en curso del símbolo e intervalo, si ya hubo ticks o semilla. */
  currentCandle(symbol: InstrumentSymbol, interval: CandleInterval): Candle | undefined {
    if (interval === '1m') return this.minutes.get(symbol);
    return this.derived.get(key(symbol, interval))?.candle;
  }

  private currentCandles(symbol: InstrumentSymbol): Candle[] {
    const minute = this.minutes.get(symbol);
    const derived = DERIVED_INTERVALS.flatMap((interval) => {
      const current = this.derived.get(key(symbol, interval));
      return current ? [current.candle] : [];
    });
    return minute ? [minute, ...derived] : derived;
  }

  /** Suma la vela de 1m en curso a las mayores y devuelve las que cambiaron de período. */
  private addLiveMinute(minute: Candle): Candle[] {
    const closed: Candle[] = [];
    for (const interval of DERIVED_INTERVALS) {
      const k = key(minute.symbol, interval);
      const current = this.derived.get(k);
      const period = periodStart(interval, minute.openTime);
      if (current && period === current.candle.openTime) {
        this.derived.set(k, addMinute(current, minute));
      } else if (!current || period > current.candle.openTime) {
        if (current) {
          closed.push(current.candle);
          this.lastClosed.set(k, current);
        }
        this.derived.set(k, startDerived(interval, minute));
      }
      // Un minuto de un período ya terminado no reabre la vela mayor.
    }
    return closed;
  }
}
