import { createCalculator, type Calculator } from './calculator.js';
import { defineIndicator, periodParam, type IndicatorCandle } from './indicator.js';
import { settlingBars, wilderAverage, wilderWeight } from './smoothing.js';
import { trueRange } from './true-range.js';

/**
 * Suma de Wilder como la empieza TA-Lib (D-40): junta `period - 1` datos y, desde el siguiente,
 * cada vela descuenta 1 / period y agrega lo suyo.
 */
function wilderSum(period: number): Calculator<number, number> {
  let sum = 0;
  let closed = 0;
  return createCalculator((mode, value) => {
    const ready = closed >= period - 1;
    const updated = (ready ? sum - sum / period : sum) + value;
    if (mode === 'next') {
      sum = updated;
      closed += 1;
    }
    return ready ? updated : null;
  });
}

/** Qué porcentaje de `total` es `part`. Si no hubo nada, 0. */
const percent = (part: number, total: number): number => (total === 0 ? 0 : 100 * (part / total));

/**
 * Índice direccional medio (ADX), de J. Welles Wilder: qué tan fuerte es la tendencia, sin decir
 * hacia dónde. +DI y −DI dicen qué parte del rango verdadero fue hacia arriba y hacia abajo. En cada
 * vela cuenta solo el mayor de los dos movimientos; si empatan, ninguno.
 *
 * Fuente: StockCharts, "Average Directional Index (ADX)".
 * https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/average-directional-index-adx
 */
export const adx = defineIndicator({
  place: 'pane',
  params: { period: periodParam(14, 50) },
  lines: ['adx', 'plusDi', 'minusDi'],
  // El primer movimiento sale de la segunda vela, y el ADX es un promedio de otro promedio.
  settledBar: ({ period }) =>
    period + 1 + settlingBars(wilderWeight(period), wilderAverage(period)),
  create: ({ period }) => {
    const ups = wilderSum(period);
    const downs = wilderSum(period);
    const ranges = wilderSum(period);
    const average = wilderAverage(period);
    let previous: IndicatorCandle | null = null;
    return createCalculator((mode, candle) => {
      const before = previous;
      if (mode === 'next') previous = candle;
      if (before === null) return null;
      const rise = Math.max(candle.high - before.high, 0);
      const fall = Math.max(before.low - candle.low, 0);
      const up = ups[mode](rise > fall ? rise : 0);
      const down = downs[mode](fall > rise ? fall : 0);
      const range = ranges[mode](trueRange(candle, before.close));
      if (up === null || down === null || range === null) return null;
      const plusDi = percent(up, range);
      const minusDi = percent(down, range);
      const strength = percent(Math.abs(plusDi - minusDi), plusDi + minusDi);
      return { adx: average[mode](strength), plusDi, minusDi };
    });
  },
});
