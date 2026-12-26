import { createCalculator } from './calculator.js';
import { defineIndicator, periodParam } from './indicator.js';
import { emaWeight, exponentialAverage, settlingBars } from './smoothing.js';

/**
 * Media móvil exponencial (EMA): cada cierre nuevo pesa 2 / (period + 1). Arranca con el promedio
 * simple de los primeros `period` cierres.
 *
 * Fuente: StockCharts, "Moving Averages - Simple and Exponential".
 * https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-overlays/moving-averages-simple-and-exponential
 */
export const ema = defineIndicator({
  place: 'price',
  params: { period: periodParam(20) },
  lines: ['value'],
  settledBar: ({ period }) => period + settlingBars(emaWeight(period)),
  create: ({ period }) => {
    const average = exponentialAverage(period);
    return createCalculator((mode, candle) => {
      const value = average[mode](candle.close);
      return value === null ? null : { value };
    });
  },
});
