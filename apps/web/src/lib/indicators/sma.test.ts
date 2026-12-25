import { describe, expect, it } from 'vitest';
import { calculate } from './catalog.js';
import { fromCloses } from './test-candles.js';

describe('SMA', () => {
  it('promedia los últimos cierres', () => {
    // (2 + 4 + 9) / 3 = 5 · (4 + 9 + 5) / 3 = 6 · (9 + 5 + 1) / 3 = 5
    expect(calculate('sma', { period: 3 }, fromCloses([2, 4, 9, 5, 1]))).toEqual([
      null,
      null,
      { value: 5 },
      { value: 6 },
      { value: 5 },
    ]);
  });

  it('con el precio quieto da ese mismo precio, sin decimales de más', () => {
    const points = calculate('sma', { period: 20 }, fromCloses(Array(50).fill(1.17)));
    expect(points.slice(19)).toEqual(Array(31).fill({ value: 1.17 }));
  });
});
