import { createCalculator } from './calculator.js';
import { defineIndicator, periodParam } from './indicator.js';
import { deviation, mean, rolling } from './rolling.js';

/**
 * Bandas de Bollinger: la media simple de los últimos `period` cierres y, a cada lado, `multiplier`
 * desviaciones estándar de esos mismos cierres. La desviación divide entre N (D-40).
 *
 * Fuentes: reglas de John Bollinger (20 velas y 2 desviaciones por defecto) y Wikipedia (entre N).
 * https://www.bollingerbands.com/bollinger-band-rules
 * https://en.wikipedia.org/wiki/Bollinger_Bands
 */
export const bollinger = defineIndicator({
  place: 'price',
  params: {
    period: periodParam(20),
    multiplier: { default: 2, min: 0.5, max: 5, step: 0.1 },
  },
  lines: ['upper', 'middle', 'lower'],
  create: ({ period, multiplier }) => {
    const bands = rolling(period, (window) => {
      const middle = mean(window);
      const width = multiplier * deviation(window);
      return { upper: middle + width, middle, lower: middle - width };
    });
    return createCalculator((mode, candle) => bands[mode](candle.close));
  },
});
