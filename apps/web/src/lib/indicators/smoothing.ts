import { createCalculator, type Calculator } from './calculator.js';

/**
 * Cuánto puede pesar todavía el arranque de un promedio cuando la línea empieza a verse en un
 * historial recortado. Con 0,1 %, el error medido en velas reales no llega a un píxel con los
 * parámetros por defecto; con otros, tampoco en el 95 % de los casos.
 */
const START_WEIGHT = 0.001;

/** Cuánto pesa cada dato nuevo en una EMA. */
export const emaWeight = (period: number): number => 2 / (period + 1);

/** Cuánto pesa cada dato nuevo en el suavizado de Wilder, el que usan RSI y ADX. */
export const wilderWeight = (period: number): number => 1 / period;

/**
 * Promedio que arrastra todo su pasado. Arranca con el promedio simple de los primeros `period`
 * datos, igual que TA-Lib (D-40), y después cada dato nuevo pesa `weight`.
 */
function smoothed(period: number, weight: number): Calculator<number, number> {
  let average = 0;
  let closed = 0;
  return createCalculator((mode, value) => {
    const count = closed + 1;
    // Hasta `period`, cada dato pesa 1 / count: así se arma el promedio simple del arranque.
    const updated = average + (value - average) * (count > period ? weight : 1 / count);
    if (mode === 'next') {
      average = updated;
      closed = count;
    }
    return count >= period ? updated : null;
  });
}

export const exponentialAverage = (period: number): Calculator<number, number> =>
  smoothed(period, emaWeight(period));

export const wilderAverage = (period: number): Calculator<number, number> =>
  smoothed(period, wilderWeight(period));

/**
 * Velas que pasan, desde la primera de un promedio, hasta que su arranque deja de notarse. Si la
 * línea que se ve es un segundo promedio, calculado sobre el primero, va en `over`.
 */
export function settlingBars(weight: number, over?: Calculator<number, number>): number {
  let bars = 0;
  // `start` es lo que pesa el arranque en el primer promedio: cada vela le quita `weight`.
  for (let start = 1; ; start *= 1 - weight) {
    const left = over ? over.next(start) : start;
    if (left !== null && left <= START_WEIGHT) return bars;
    bars += 1;
  }
}
