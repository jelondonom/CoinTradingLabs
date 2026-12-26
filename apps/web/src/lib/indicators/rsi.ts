import { createCalculator } from './calculator.js';
import { defineIndicator, periodParam } from './indicator.js';
import { settlingBars, wilderAverage, wilderWeight } from './smoothing.js';

/**
 * Índice de fuerza relativa (RSI), de J. Welles Wilder: qué parte del movimiento reciente fue de
 * subida. Es 100 × subidas / (subidas + bajadas), con el suavizado de Wilder en las dos.
 *
 * Fuente: StockCharts, "Relative Strength Index (RSI)".
 * https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/relative-strength-index-rsi
 */
export const rsi = defineIndicator({
  place: 'pane',
  params: { period: periodParam(14, 100) },
  lines: ['value'],
  // El primer cambio de precio sale de la segunda vela: todo va una vela más tarde.
  settledBar: ({ period }) => period + 1 + settlingBars(wilderWeight(period)),
  create: ({ period }) => {
    const gains = wilderAverage(period);
    const losses = wilderAverage(period);
    let previous: number | null = null;
    return createCalculator((mode, { close }) => {
      const change = previous === null ? null : close - previous;
      if (mode === 'next') previous = close;
      if (change === null) return null;
      const gain = gains[mode](Math.max(change, 0));
      const loss = losses[mode](Math.max(-change, 0));
      if (gain === null || loss === null) return null;
      // Si el precio no se ha movido nunca, no hay fuerza hacia ningún lado: 50.
      return { value: gain + loss === 0 ? 50 : 100 * (gain / (gain + loss)) };
    });
  },
});
