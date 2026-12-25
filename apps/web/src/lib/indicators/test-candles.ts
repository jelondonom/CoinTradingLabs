import type { IndicatorCandle } from './indicator.js';

/** Solo para tests. Velas sin mechas ni volumen, una por cierre. */
export function fromCloses(closes: readonly number[]): IndicatorCandle[] {
  return closes.map((close) => ({ high: close, low: close, close, volume: 0 }));
}

/** Solo para tests. Precio al azar con semilla fija: cada corrida usa las mismas velas. */
export function randomCandles(count: number): IndicatorCandle[] {
  let seed = 20_270_101;
  const random = () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed / 2_147_483_647;
  };
  let close = 100;
  return Array.from({ length: count }, () => {
    const open = close;
    close = open * (0.98 + 0.04 * random());
    return {
      high: Math.max(open, close) * (1 + 0.01 * random()),
      low: Math.min(open, close) * (1 - 0.01 * random()),
      close,
      volume: 1000 * random(),
    };
  });
}
