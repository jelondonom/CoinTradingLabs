import { describe, expect, it } from 'vitest';
import { INDICATORS, calculate } from './catalog.js';
import { fromCloses, randomCandles } from './test-candles.js';

describe('RSI', () => {
  it('compara lo que sube con lo que baja, con el suavizado de Wilder', () => {
    // Cambios: +2, −1 y +3. Al empezar, sube 1 y baja 0,5 en promedio: 100 × 1 / 1,5.
    // Después, sube 1 + (3 − 1) / 2 = 2 y baja 0,5 + (0 − 0,5) / 2 = 0,25: 100 × 2 / 2,25.
    expect(calculate('rsi', { period: 2 }, fromCloses([10, 12, 11, 14]))).toEqual([
      null,
      null,
      { value: expect.closeTo(200 / 3, 10) },
      { value: expect.closeTo(800 / 9, 10) },
    ]);
  });

  it.each([
    ['solo sube', 0.3, 100],
    ['solo baja', -0.3, 0],
    ['no se mueve', 0, 50],
  ])('si el precio %s, da el valor exacto', (_name, step, value) => {
    const closes = Array.from({ length: 40 }, (_, i) => 50 + step * i);
    expect(calculate('rsi', {}, fromCloses(closes)).slice(14)).toEqual(Array(26).fill({ value }));
  });

  it('con el historial recortado empieza en la vela 109', () => {
    const calculator = INDICATORS.rsi.create({}, { truncated: true });
    const points = randomCandles(300).map((candle) => calculator.next(candle));
    expect(points.findIndex((point) => point !== null)).toBe(108);
  });
});
