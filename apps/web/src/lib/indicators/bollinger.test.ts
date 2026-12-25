import { describe, expect, it } from 'vitest';
import { calculate } from './catalog.js';
import { fromCloses } from './test-candles.js';

describe('Bandas de Bollinger', () => {
  // El promedio es 5 y las distancias al cuadrado suman 32: √(32 / 8) = 2.
  const closes = [2, 4, 4, 4, 5, 5, 7, 9];

  it('pone las bandas a 2 desviaciones, dividiendo entre N', () => {
    const points = calculate('bollinger', { period: 8 }, fromCloses(closes));
    expect(points.slice(0, 7)).toEqual(Array(7).fill(null));
    expect(points[7]).toEqual({ upper: 9, middle: 5, lower: 1 });
  });

  it('usa el multiplicador y corre la ventana con cada vela', () => {
    const params = { period: 8, multiplier: 1.5 };
    const points = calculate('bollinger', params, fromCloses([...closes, 10]));
    expect(points[7]).toEqual({ upper: 8, middle: 5, lower: 2 });
    // Sale el 2 y entra el 10: el promedio es 6 y las distancias al cuadrado suman 40.
    expect(points[8]?.middle).toBe(6);
    expect(points[8]?.upper).toBeCloseTo(6 + 1.5 * Math.sqrt(5), 12);
    expect(points[8]?.lower).toBeCloseTo(6 - 1.5 * Math.sqrt(5), 12);
  });

  it('con el precio quieto las tres líneas son ese precio', () => {
    const points = calculate('bollinger', {}, fromCloses(Array(50).fill(1.17)));
    expect(points.slice(19)).toEqual(Array(31).fill({ upper: 1.17, middle: 1.17, lower: 1.17 }));
  });
});
