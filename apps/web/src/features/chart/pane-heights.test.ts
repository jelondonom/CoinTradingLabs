import { describe, expect, it } from 'vitest';
import { legendRoom, moveDivider } from './pane-heights.js';

/** Precio de 300 px y dos paneles de 100. Mínimos: 80 px el del precio y 56 los otros. */
const size = { total: 500, rem: 16 };
const start = [3, 1, 1];

/** Los altos que quedan, en píxeles. */
const heights = (pane: number, delta: number, weights = start, given = size) => {
  const moved = moveDivider(weights, pane, delta, given);
  const sum = moved.reduce((total, weight) => total + weight, 0);
  return moved.map((weight) => Math.round((weight * given.total) / sum));
};

describe('moveDivider', () => {
  it('cambia solo los dos paneles que separa', () => {
    expect(heights(1, 0)).toEqual([300, 100, 100]);
    expect(heights(1, -40)).toEqual([260, 140, 100]);
    expect(heights(1, 20)).toEqual([320, 80, 100]);
    expect(heights(2, -30)).toEqual([300, 70, 130]);
  });

  it('ninguno baja de su mínimo', () => {
    expect(heights(1, -1000)).toEqual([80, 320, 100]);
    expect(heights(1, 1000)).toEqual([344, 56, 100]);
    expect(heights(2, -1000)).toEqual([300, 56, 144]);
    expect(heights(2, Infinity)).toEqual([300, 144, 56]);
    expect(heights(1, -Infinity)).toEqual([80, 320, 100]);
  });

  it('con la letra más grande, los mínimos crecen', () => {
    expect(heights(1, 1000, start, { total: 500, rem: 20 })).toEqual([330, 70, 100]);
  });

  it('si no caben los dos mínimos, cada uno conserva el 40 % de lo que comparten', () => {
    const low = { total: 250, rem: 16 };
    expect(heights(2, 1000, start, low)).toEqual([150, 60, 40]);
    expect(heights(2, -1000, start, low)).toEqual([150, 40, 60]);
  });

  it('ida y vuelta, los demás paneles no se mueven ni un poco', () => {
    const moved = moveDivider([3, 1, 1, 1], 2, 17, size);
    expect([moved[0], moved[3]]).toEqual([3, 1]);
    expect(moved[1]! + moved[2]!).toBeCloseTo(2, 12);
  });
});

describe('legendRoom', () => {
  it.each([
    ['en escritorio, lo que mide un renglón', 100, 16, true, 26.4],
    ['en un panel bajo, solo una parte', 60, 16, true, 18],
    ['en celular el nombre baja más, porque se toca', 80, 16, false, 40],
    ['y en un panel bajo, otra vez una parte', 79, 16, false, 23.7],
    ['crece con la letra', 100, 20, false, 50],
  ])('%s', (_name, height, rem, isDesktop, room) => {
    expect(legendRoom(height, rem, isDesktop)).toBeCloseTo(room, 10);
  });
});
