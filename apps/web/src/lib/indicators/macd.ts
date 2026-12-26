import { createCalculator, type Calculator } from './calculator.js';
import { defineIndicator, periodParam } from './indicator.js';
import { emaWeight, exponentialAverage, settlingBars } from './smoothing.js';

/** No cuenta los primeros `bars` datos. */
function skip<Input, Output>(
  bars: number,
  calculator: Calculator<Input, Output>,
): Calculator<Input, Output> {
  let skipped = 0;
  return createCalculator((mode, input) => {
    if (skipped >= bars) return calculator[mode](input);
    if (mode === 'next') skipped += 1;
    return null;
  });
}

/**
 * Convergencia y divergencia de medias (MACD): la EMA rápida menos la EMA lenta. La señal es la EMA
 * de esa línea, y el histograma, la línea menos la señal.
 *
 * Como en TA-Lib (D-40), las dos EMA empiezan en la misma vela, las tres líneas salen juntas cuando
 * ya hay señal, y si la rápida es más larga que la lenta se intercambian.
 *
 * Fuente: StockCharts, "MACD (Moving Average Convergence/Divergence) Oscillator".
 * https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/macd-moving-average-convergence-divergence-oscillator
 */
export const macd = defineIndicator({
  place: 'pane',
  params: { fast: periodParam(12), slow: periodParam(26), signal: periodParam(9, 50) },
  lines: ['macd', 'signal', 'histogram'],
  settledBar: ({ fast, slow, signal }) => {
    const longest = Math.max(fast, slow);
    return longest + settlingBars(emaWeight(longest), exponentialAverage(signal));
  },
  create: ({ fast, slow, signal }) => {
    const shortest = Math.min(fast, slow);
    const longest = Math.max(fast, slow);
    const fastAverage = skip(longest - shortest, exponentialAverage(shortest));
    const slowAverage = exponentialAverage(longest);
    const signalAverage = exponentialAverage(signal);
    return createCalculator((mode, { close }) => {
      const fastValue = fastAverage[mode](close);
      const slowValue = slowAverage[mode](close);
      if (fastValue === null || slowValue === null) return null;
      const line = fastValue - slowValue;
      const signalValue = signalAverage[mode](line);
      if (signalValue === null) return null;
      return { macd: line, signal: signalValue, histogram: line - signalValue };
    });
  },
});
