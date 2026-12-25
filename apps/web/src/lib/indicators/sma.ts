import { createCalculator } from './calculator.js';
import { defineIndicator, periodParam } from './indicator.js';
import { mean, rolling } from './rolling.js';

/**
 * Media móvil simple (SMA): el promedio de los últimos `period` cierres.
 *
 * Fuente: StockCharts, "Moving Averages - Simple and Exponential".
 * https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-overlays/moving-averages-simple-and-exponential
 */
export const sma = defineIndicator({
  place: 'price',
  params: { period: periodParam(20) },
  lines: ['value'],
  create: ({ period }) => {
    const average = rolling(period, (window) => ({ value: mean(window) }));
    return createCalculator((mode, candle) => average[mode](candle.close));
  },
});
