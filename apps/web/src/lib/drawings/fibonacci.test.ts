import { describe, expect, it } from 'vitest';
import { FIBONACCI_RATIOS, retracement } from './fibonacci.js';

describe('retroceso de Fibonacci', () => {
  it('cada nivel sale de su definición', () => {
    // Cuatro números seguidos de la serie: 4181 + 6765 = 10946 y 6765 + 10946 = 17711.
    const golden = 4181 / 6765;
    const ratios = [0, 4181 / 17711, 4181 / 10946, 1 / 2, golden, Math.sqrt(golden), 1];
    expect(FIBONACCI_RATIOS).toEqual(ratios.map((ratio) => Number(ratio.toFixed(3))));
  });

  it.each([
    ['una subida de 100 a 200', 100, 200, [200, 176.4, 161.8, 150, 138.2, 121.4, 100]],
    ['una bajada de 200 a 100', 200, 100, [100, 123.6, 138.2, 150, 161.8, 178.6, 200]],
  ])('en %s, el 0 % queda donde terminó', (_case, start, end, expected) => {
    const prices = FIBONACCI_RATIOS.map((ratio) => retracement(start, end, ratio));
    prices.forEach((price, i) => expect(price).toBeCloseTo(expected[i]!, 10));
  });
});
