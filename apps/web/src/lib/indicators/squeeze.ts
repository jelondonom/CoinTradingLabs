import { createCalculator } from './calculator.js';
import { defineIndicator, periodParam } from './indicator.js';
import { deviation, mean, regressionEnd, rolling } from './rolling.js';
import { trueRange } from './true-range.js';

/**
 * Squeeze Momentum, a partir del TTM Squeeze de John Carter. Da dos cosas:
 *
 * - `momentum`: hacia dónde y con qué fuerza se aleja el cierre del centro del canal. El centro es el
 *   promedio entre la media simple y el punto medio del máximo y el mínimo. Es la recta de mínimos
 *   cuadrados de esas distancias, leída en la última vela.
 * - `squeeze`: 1 si hay compresión, porque Bollinger cabe dentro de Keltner; −1 si no cabe; 0 si
 *   miden lo mismo, como con el precio quieto.
 *
 * Como en TA-Lib (D-40), Keltner usa el promedio simple del rango verdadero y el mismo centro que
 * Bollinger: para saber cuál cabe en cuál basta comparar los anchos.
 *
 * Fuente: StockCharts, "TTM Squeeze".
 * https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/ttm-squeeze
 */
export const squeeze = defineIndicator({
  place: 'pane',
  params: {
    period: periodParam(20),
    /** Ancho de Bollinger, en desviaciones. */
    bands: { default: 2, min: 0.5, max: 5, step: 0.1 },
    /** Ancho de Keltner, en rangos verdaderos. */
    channel: { default: 1.5, min: 0.5, max: 5, step: 0.1 },
  },
  lines: ['momentum'],
  create: ({ period, bands, channel }) => {
    const closes = rolling(period, (window) => ({ mean: mean(window), unit: deviation(window) }));
    const highest = rolling(period, (window) => window.reduce((a, b) => Math.max(a, b)));
    const lowest = rolling(period, (window) => window.reduce((a, b) => Math.min(a, b)));
    const ranges = rolling(period, mean);
    const distances = rolling(period, regressionEnd);
    let previousClose: number | null = null;
    return createCalculator((mode, candle) => {
      const { close } = candle;
      const range = ranges[mode](trueRange(candle, previousClose ?? close));
      if (mode === 'next') previousClose = close;
      const average = closes[mode](close);
      const top = highest[mode](candle.high);
      const bottom = lowest[mode](candle.low);
      if (range === null || average === null || top === null || bottom === null) return null;
      const center = ((top + bottom) / 2 + average.mean) / 2;
      const momentum = distances[mode](close - center);
      if (momentum === null) return null;
      return { momentum, squeeze: Math.sign(channel * range - bands * average.unit) };
    });
  },
});
