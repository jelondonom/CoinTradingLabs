import type { IndicatorCandle } from './indicator.js';

/** Rango verdadero de una vela: de su mínimo a su máximo, con el salto desde el cierre anterior. */
export function trueRange(
  { high, low }: Pick<IndicatorCandle, 'high' | 'low'>,
  previousClose: number,
): number {
  return Math.max(high, previousClose) - Math.min(low, previousClose);
}
