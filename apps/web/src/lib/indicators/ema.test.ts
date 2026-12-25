import { describe, expect, it } from 'vitest';
import { INDICATORS, calculate } from './catalog.js';
import { fromCloses, randomCandles } from './test-candles.js';

describe('EMA', () => {
  it('arranca con el promedio simple y luego pesa más lo nuevo', () => {
    // Con 3 velas, cada cierre pesa 2 / 4 = 1/2.
    // (2 + 4 + 9) / 3 = 5 · 5 + (7 − 5) / 2 = 6 · 6 + (1 − 6) / 2 = 3,5
    expect(calculate('ema', { period: 3 }, fromCloses([2, 4, 9, 7, 1]))).toEqual([
      null,
      null,
      { value: 5 },
      { value: 6 },
      { value: 3.5 },
    ]);
  });

  it('con el precio quieto da ese mismo precio, sin decimales de más', () => {
    const points = calculate('ema', { period: 20 }, fromCloses(Array(50).fill(1.17)));
    expect(points.slice(19)).toEqual(Array(31).fill({ value: 1.17 }));
  });

  describe('con el historial recortado', () => {
    const candles = randomCandles(300);
    const complete = calculate('ema', { period: 20 }, candles).map((point) => point?.value);

    it('empieza en la vela 90 y desde ahí da los mismos valores', () => {
      const calculator = INDICATORS.ema.create({ period: 20 }, { truncated: true });
      const points = candles.map((candle) => calculator.next(candle)?.value);
      expect(points.slice(0, 89)).toEqual(Array(89).fill(undefined));
      expect(points.slice(89)).toEqual(complete.slice(89));
    });

    it('cuando se ve, el arranque pesa menos del 0,1 %', () => {
      // Sin las primeras 100 velas, la cuenta empieza en otro valor. La diferencia se va borrando.
      const late = calculate('ema', { period: 20 }, candles.slice(100)).map(
        (point) => point?.value,
      );
      const gap = (bar: number) => Math.abs((late[bar - 1] ?? NaN) - (complete[bar + 99] ?? NaN));
      expect(gap(20)).toBeGreaterThan(0);
      expect(gap(90)).toBeLessThan(gap(20) * 0.001);
      expect(gap(88)).toBeGreaterThan(gap(20) * 0.001);
    });
  });
});
