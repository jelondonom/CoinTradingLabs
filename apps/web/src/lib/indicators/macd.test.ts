import { describe, expect, it } from 'vitest';
import { INDICATORS, calculate, type IndicatorId } from './catalog.js';
import { fromCloses, randomCandles } from './test-candles.js';

describe('MACD', () => {
  it('resta las dos EMA, que empiezan en la misma vela', () => {
    // Vela 3: rápida (4 + 6) / 2 = 5, lenta (5 + 4 + 6) / 3 = 5. La línea es 0 y aún no hay señal.
    // Vela 4: rápida 5 + 2/3 × 6 = 9, lenta 5 + 6 / 2 = 8. La línea es 1 y la señal, (0 + 1) / 2.
    // Vela 5: rápida 9 − 2/3 × 6 = 5, lenta 8 − 5 / 2 = 5,5. La línea es −1/2.
    // Su señal es 1/2 − 2/3 × 1 = −1/6.
    const params = { fast: 2, slow: 3, signal: 2 };
    expect(calculate('macd', params, fromCloses([5, 4, 6, 11, 3]))).toEqual([
      null,
      null,
      null,
      {
        macd: expect.closeTo(1, 10),
        signal: expect.closeTo(1 / 2, 10),
        histogram: expect.closeTo(1 / 2, 10),
      },
      {
        macd: expect.closeTo(-1 / 2, 10),
        signal: expect.closeTo(-1 / 6, 10),
        histogram: expect.closeTo(-1 / 3, 10),
      },
    ]);
  });

  it('si la rápida es más larga que la lenta, las intercambia', () => {
    const candles = randomCandles(100);
    expect(calculate('macd', { fast: 26, slow: 12 }, candles)).toEqual(
      calculate('macd', { fast: 12, slow: 26 }, candles),
    );
  });

  it('con el precio quieto las tres líneas son 0', () => {
    const points = calculate('macd', {}, fromCloses(Array(60).fill(1.17)));
    expect(points.slice(33)).toEqual(Array(27).fill({ macd: 0, signal: 0, histogram: 0 }));
  });

  it('con el historial recortado empieza cuando su arranque pesa menos del 0,1 %', () => {
    const candles = randomCandles(300);
    const late = candles.slice(100);
    const calculator = INDICATORS.macd.create({}, { truncated: true });
    const points = late.map((candle) => calculator.next(candle));
    expect(points.findIndex((point) => point !== null)).toBe(120);

    /** Cuánto cambia el valor de una vela si la cuenta empieza 100 velas más tarde. */
    const gap = (id: IndicatorId, params: Record<string, number>, line: string, bar: number) => {
      const value = calculate(id, params, late)[bar - 1]?.[line] ?? NaN;
      return Math.abs(value - (calculate(id, params, candles)[bar + 99]?.[line] ?? NaN));
    };
    const start = gap('ema', { period: 26 }, 'value', 26);
    expect(gap('macd', {}, 'signal', 121)).toBeLessThan(start * 0.001);
    expect(gap('macd', {}, 'signal', 119)).toBeGreaterThan(start * 0.001);
  });
});
