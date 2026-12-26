/**
 * Fórmulas de control de QA, escritas desde la definición de cada indicador (D-40,
 * `docs/qa/indicadores-referencia.md`) y sin código de terceros. Son lentas a propósito: casi todo
 * sale de su ventana completa, para no repetir un error de la versión rápida de `apps/web`.
 */
import type { Line, ReferenceCandle } from './ta-lib.js';

type Candles = readonly ReferenceCandle[];

const closesOf = (candles: Candles): number[] => candles.map((candle) => candle.close);
const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);
const mean = (values: readonly number[]): number => sum(values) / values.length;

/** Aplica `measure` a los `size` valores que terminan en cada vela. */
const rolling = (
  values: readonly number[],
  size: number,
  measure: (window: number[]) => number,
): Line => values.map((_, i) => (i < size - 1 ? null : measure(values.slice(i - size + 1, i + 1))));

/** Une dos líneas vela a vela: donde falta una, no hay valor. */
const join = (a: Line, b: Line, merge: (x: number, y: number) => number): Line =>
  a.map((x, i) => {
    const y = b[i] ?? null;
    return x === null || y === null ? null : merge(x, y);
  });

/** Corre una línea `by` velas hacia adelante, hasta completar `length`. */
const delay = (line: Line, by: number, length: number): Line =>
  Array.from({ length }, (_, i) => line[i - by] ?? null);

/** EMA que empieza en `seedAt`, con el promedio simple de los `period` valores que terminan ahí. */
function emaOf(values: readonly number[], period: number, seedAt = period - 1): Line {
  const weight = 2 / (period + 1);
  let current: number | null = null;
  return values.map((value, i) => {
    if (i < seedAt) return null;
    current =
      current === null
        ? mean(values.slice(i - period + 1, i + 1))
        : current + weight * (value - current);
    return current;
  });
}

/** Suma de Wilder: empieza con los primeros `period` valores; luego cada uno descuenta 1/period. */
function wilderSum(values: readonly number[], period: number): Line {
  let current: number | null = null;
  return values.map((value, i) => {
    if (i < period - 1) return null;
    current = current === null ? sum(values.slice(0, period)) : current - current / period + value;
    return current;
  });
}

/** Desviación estándar entre N, no entre N − 1. */
function deviation(window: number[]): number {
  const center = mean(window);
  return Math.sqrt(mean(window.map((value) => (value - center) ** 2)));
}

/** Recta de mínimos cuadrados de la ventana, leída en su última vela. */
function regressionEnd(window: number[]): number {
  const middle = (window.length - 1) / 2;
  const slope =
    sum(window.map((value, x) => (x - middle) * value)) /
    sum(window.map((_, x) => (x - middle) ** 2));
  return mean(window) + slope * middle;
}

/** Rango verdadero: cuenta el salto desde el cierre anterior. */
const trueRanges = (candles: Candles): number[] =>
  candles.map(({ high, low }, i) => {
    const previous = candles[i - 1]?.close ?? low;
    return Math.max(high, previous) - Math.min(low, previous);
  });

export const sma = (candles: Candles, { period }: { period: number }) => ({
  sma: rolling(closesOf(candles), period, mean),
});

export const ema = (candles: Candles, { period }: { period: number }) => ({
  ema: emaOf(closesOf(candles), period),
});

export function bollinger(candles: Candles, { period, width }: { period: number; width: number }) {
  const middle = rolling(closesOf(candles), period, mean);
  const spread = rolling(closesOf(candles), period, deviation);
  return {
    upper: join(middle, spread, (center, unit) => center + width * unit),
    middle,
    lower: join(middle, spread, (center, unit) => center - width * unit),
  };
}

export function rsi(candles: Candles, { period }: { period: number }) {
  const closes = closesOf(candles);
  const changes = closes.slice(1).map((close, i) => close - closes[i]!);
  const gains = wilderSum(
    changes.map((change) => Math.max(change, 0)),
    period,
  );
  const losses = wilderSum(
    changes.map((change) => Math.max(-change, 0)),
    period,
  );
  // Sin ningún movimiento no hay fuerza hacia ningún lado: 50.
  const strength = join(gains, losses, (gain, loss) =>
    gain + loss === 0 ? 50 : 100 * (gain / (gain + loss)),
  );
  return { rsi: delay(strength, 1, candles.length) };
}

export function macd(
  candles: Candles,
  { fast, slow, signal: signalPeriod }: { fast: number; slow: number; signal: number },
) {
  const closes = closesOf(candles);
  // Como en TA-Lib, la lenta es siempre la más larga, aunque vengan al revés.
  const [short, long] = [Math.min(fast, slow), Math.max(fast, slow)];
  // Las dos EMA empiezan en la misma vela: la primera que tiene la lenta.
  const line = join(emaOf(closes, short, long - 1), emaOf(closes, long), (a, b) => a - b);
  const signal = delay(
    emaOf(
      line.filter((value) => value !== null),
      signalPeriod,
    ),
    long - 1,
    candles.length,
  );
  return {
    // La línea se publica desde que hay señal, no antes.
    macd: join(line, signal, (value) => value),
    signal,
    histogram: join(line, signal, (value, average) => value - average),
  };
}

export function adx(candles: Candles, { period }: { period: number }) {
  // La primera vela no tiene con qué compararse: suma 0. Por eso la suma de las primeras `period`
  // velas junta `period - 1` movimientos, y se publica desde la siguiente.
  const moves = candles.map((candle, i) => {
    const previous = candles[i - 1];
    if (!previous) return { up: 0, down: 0 };
    const up = Math.max(candle.high - previous.high, 0);
    const down = Math.max(previous.low - candle.low, 0);
    return { up: up > down ? up : 0, down: down > up ? down : 0 };
  });
  const range = wilderSum(
    trueRanges(candles).map((value, i) => (i === 0 ? 0 : value)),
    period,
  );
  const share = (values: number[]): Line =>
    join(wilderSum(values, period), range, (part, total) =>
      total === 0 ? 0 : 100 * (part / total),
    ).map((value, i) => (i < period ? null : value));
  const plusDi = share(moves.map((move) => move.up));
  const minusDi = share(moves.map((move) => move.down));
  const strength = join(plusDi, minusDi, (plus, minus) =>
    plus + minus === 0 ? 0 : 100 * (Math.abs(plus - minus) / (plus + minus)),
  ).filter((value) => value !== null);
  const average = wilderSum(strength, period).map((total) =>
    total === null ? null : total / period,
  );
  return { adx: delay(average, period, candles.length), plusDi, minusDi };
}

export function squeeze(
  candles: Candles,
  { period, bands, channel }: { period: number; bands: number; channel: number },
) {
  const closes = closesOf(candles);
  const average = rolling(closes, period, mean);
  const highest = rolling(
    candles.map((candle) => candle.high),
    period,
    (window) => Math.max(...window),
  );
  const lowest = rolling(
    candles.map((candle) => candle.low),
    period,
    (window) => Math.min(...window),
  );
  const center = join(
    join(highest, lowest, (high, low) => (high + low) / 2),
    average,
    (middle, simple) => (middle + simple) / 2,
  );
  const distance = join(closes, center, (close, middle) => close - middle).filter(
    (value) => value !== null,
  );
  const momentum = delay(rolling(distance, period, regressionEnd), period - 1, candles.length);
  // Bollinger y Keltner tienen el mismo centro: una cabe dentro del otro si es más angosta.
  const inside = join(
    rolling(closes, period, deviation),
    rolling(trueRanges(candles), period, mean),
    (unit, range) => (bands * unit < channel * range ? 1 : 0),
  );
  return {
    momentum,
    /** 1 = en compresión, 0 = sin compresión. */
    on: join(inside, momentum, (value) => value),
  };
}
