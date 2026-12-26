import { describe, expect, it } from 'vitest';
import { calculate } from './catalog.js';
import { fromCloses, fromHighLowClose } from './test-candles.js';

const candles = fromHighLowClose([
  [11, 9, 10],
  [13, 10, 12],
  [12, 10, 11],
  // Abre lejos del cierre anterior, 11: el rango verdadero es 4 y no 3.
  [15, 12, 14],
  [15, 12, 13],
]);

describe('Squeeze Momentum', () => {
  it('el momentum es la recta de las distancias al centro, leída en la última vela', () => {
    // Centros: 11, 149/12 y 151/12. Distancias: 0, 19/12 y 5/12. Su promedio es 2/3 y la recta sube
    // 5/24 por vela: en la última vale 2/3 + 5/24.
    const points = calculate('squeeze', { period: 3 }, candles);
    expect(points.slice(0, 4)).toEqual([null, null, null, null]);
    expect(points[4]?.momentum).toBeCloseTo(7 / 8, 10);
  });

  it('hay compresión si Bollinger es más angosto que Keltner', () => {
    // En la última vela, la desviación es √14 / 3 = 1,247 y el rango promedio, (2 + 4 + 3) / 3.
    const last = (bands: number, channel: number) =>
      calculate('squeeze', { period: 3, bands, channel }, candles)[4]?.squeeze;
    expect(last(2, 0.9)).toBe(1); // 2,49 contra 2,7
    expect(last(2, 0.8)).toBe(-1); // 2,49 contra 2,4
    expect(last(2.2, 0.9)).toBe(-1); // 2,74 contra 2,7
  });

  it('con el precio quieto no hay momentum, y los dos canales miden lo mismo', () => {
    const points = calculate('squeeze', {}, fromCloses(Array(60).fill(1.17)));
    expect(points.slice(38)).toEqual(Array(22).fill({ momentum: 0, squeeze: 0 }));
  });
});
