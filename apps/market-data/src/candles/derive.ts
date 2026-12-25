import {
  CANDLE_INTERVALS,
  CANDLE_INTERVAL_MS,
  type Candle,
  type CandleInterval,
} from '@coin/shared';

/** Intervalos que salen de las velas de 1m (paso 3). */
export type DerivedInterval = Exclude<CandleInterval, '1m'>;

export const DERIVED_INTERVALS: readonly DerivedInterval[] = CANDLE_INTERVALS.filter(
  (interval): interval is DerivedInterval => interval !== '1m',
);

/**
 * Vela mayor en armado y los minutos que ya cubre: el open lo pone el minuto más antiguo y el close
 * el más nuevo, aunque lleguen en otro orden (historial de una reconexión).
 */
export type DerivedCandle = {
  candle: Candle;
  /**
   * `openTime` del minuto más antiguo sumado. `-Infinity` si el open vino de Binance para el
   * período entero (semilla): ningún minuto lo cambia.
   */
  firstMinute: number;
  /** `openTime` del minuto más nuevo sumado. */
  lastMinute: number;
};

/** Inicio del período que contiene `time`. Épocas UTC: 4h empieza a las 00, 04, 08… y 1d a las 00. */
export function periodStart(interval: CandleInterval, time: number): number {
  const intervalMs = CANDLE_INTERVAL_MS[interval];
  return Math.floor(time / intervalMs) * intervalMs;
}

/**
 * Vela mayor que empieza con un minuto. Aquí solo se arma el OHLC: el volumen lo pone
 * `CandleAggregator` sumando los minutos (`VolumeLedger`).
 */
export function startDerived(interval: DerivedInterval, minute: Candle): DerivedCandle {
  return {
    candle: {
      symbol: minute.symbol,
      interval,
      openTime: periodStart(interval, minute.openTime),
      open: minute.open,
      high: minute.high,
      low: minute.low,
      close: minute.close,
      volume: 0,
    },
    firstMinute: minute.openTime,
    lastMinute: minute.openTime,
  };
}

/**
 * Suma un minuto del mismo período: high máximo, low mínimo, open del minuto más antiguo y close
 * del más nuevo. Sumar otra vez el mismo minuto, o una versión corregida de él, no rompe nada.
 */
export function addMinute(derived: DerivedCandle, minute: Candle): DerivedCandle {
  const { candle } = derived;
  return {
    candle: {
      ...candle,
      open: minute.openTime <= derived.firstMinute ? minute.open : candle.open,
      high: Math.max(candle.high, minute.high),
      low: Math.min(candle.low, minute.low),
      close: minute.openTime >= derived.lastMinute ? minute.close : candle.close,
    },
    firstMinute: Math.min(derived.firstMinute, minute.openTime),
    lastMinute: Math.max(derived.lastMinute, minute.openTime),
  };
}

/**
 * Velas de `interval` armadas solo con los minutos dados, de un símbolo y en cualquier orden. Un
 * período sin minutos no da vela: no se inventan precios.
 */
export function deriveFromMinutes(
  interval: DerivedInterval,
  minutes: readonly Candle[],
): DerivedCandle[] {
  const byPeriod = new Map<number, DerivedCandle>();
  for (const minute of minutes) {
    const period = periodStart(interval, minute.openTime);
    const derived = byPeriod.get(period);
    byPeriod.set(period, derived ? addMinute(derived, minute) : startDerived(interval, minute));
  }
  return [...byPeriod.values()].sort((a, b) => a.candle.openTime - b.candle.openTime);
}
