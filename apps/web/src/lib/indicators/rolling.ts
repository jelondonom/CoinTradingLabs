import { createCalculator, type Calculator } from './calculator.js';

/** Aplica `fold` a los últimos `period` datos, del más viejo al más nuevo. */
export function rolling<Output>(
  period: number,
  fold: (window: Float64Array) => Output,
): Calculator<number, Output> {
  // El último puesto es el de la vela en curso: cada llamada lo reescribe. Solo `next` corre la
  // ventana.
  const window = new Float64Array(period);
  let closed = 0;
  return createCalculator((mode, value) => {
    window[period - 1] = value;
    const output = closed + 1 >= period ? fold(window) : null;
    if (mode === 'next') {
      window.copyWithin(0, 1);
      closed += 1;
    }
    return output;
  });
}

/**
 * Promedio simple. Suma la distancia al primer dato y no el dato: con el precio quieto da ese mismo
 * precio, sin decimales de más.
 */
export function mean(window: Float64Array): number {
  const base = window[0] ?? 0;
  let sum = 0;
  for (const value of window) sum += value - base;
  return base + sum / window.length;
}

/** Desviación estándar de la población: divide entre N, no entre N − 1. */
export function deviation(window: Float64Array): number {
  const center = mean(window);
  let sum = 0;
  for (const value of window) sum += (value - center) ** 2;
  return Math.sqrt(sum / window.length);
}

/** Recta de mínimos cuadrados que pasa entre los datos, leída en el último. */
export function regressionEnd(window: Float64Array): number {
  const bars = window.length;
  let sum = 0;
  // Ese valor es un promedio en el que cada dato pesa (6i + 4 − 2N) / (N(N + 1)).
  for (const [i, value] of window.entries()) sum += value * (6 * i + 4 - 2 * bars);
  return sum / (bars * (bars + 1));
}
