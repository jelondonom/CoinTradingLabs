import { createCalculator, type Calculator } from './calculator.js';
import { defineIndicator, periodParam } from './indicator.js';

/**
 * Cuánto puede pesar todavía el arranque cuando la línea empieza a verse en un historial recortado.
 * Con 0,1 %, el error medido en velas reales no llega a un píxel.
 */
const START_WEIGHT = 0.001;

/** Promedio exponencial de una serie de números. Ver `ema`. */
export function exponentialAverage(period: number): Calculator<number, number> {
  const weight = 2 / (period + 1);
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

/**
 * Media móvil exponencial (EMA): cada cierre nuevo pesa 2 / (period + 1). Arranca con el promedio
 * simple de los primeros `period` cierres, igual que TA-Lib (D-40).
 *
 * Fuente: StockCharts, "Moving Averages - Simple and Exponential".
 * https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-overlays/moving-averages-simple-and-exponential
 */
export const ema = defineIndicator({
  place: 'price',
  params: { period: periodParam(20) },
  lines: ['value'],
  // Cada vela multiplica el peso del arranque por 1 − 2 / (period + 1).
  settledBar: ({ period }) =>
    period + Math.ceil(Math.log(START_WEIGHT) / Math.log(1 - 2 / (period + 1))),
  create: ({ period }) => {
    const average = exponentialAverage(period);
    return createCalculator((mode, candle) => {
      const value = average[mode](candle.close);
      return value === null ? null : { value };
    });
  },
});
