import { describe, expect, it } from 'vitest';
import { createDrawingScale } from './drawing-scale.js';
import { fakeChart } from './fake-chart.js';

const MINUTE = 60_000;

const open = (...args: Parameters<typeof fakeChart>) =>
  createDrawingScale(fakeChart(...args).options);

describe('createDrawingScale', () => {
  it('cuenta las velas desde la última, también donde falta alguna o todavía no hay', () => {
    // Las velas 5, 6 y 7: falta la del minuto 102.
    const { width, toX, toY } = open([100, 101, 103]).getScale()!;
    expect(width).toBe(400);
    expect([100, 101, 103, 105].map((minute) => toX(minute * MINUTE))).toEqual([50, 60, 70, 90]);
    expect(toY(50)).toBe(250);
  });

  it('un lugar es la hora de su vela y su precio', () => {
    const { pointAt } = open([100, 101, 103]);
    expect(pointAt({ x: 62, y: 250 })).toEqual({ time: 101 * MINUTE, price: 50 });
    expect(pointAt({ x: 91, y: 250 })).toEqual({ time: 105 * MINUTE, price: 50 });
    expect(pointAt({ x: 40, y: 250 })).toEqual({ time: 99 * MINUTE, price: 50 });
  });

  it('el precio lleva los decimales del símbolo, y nunca es cero ni menos', () => {
    const { pointAt } = open([100]);
    expect(pointAt({ x: 50, y: 249.98765 })?.price).toBe(50.01);
    expect(pointAt({ x: 50, y: 300 })?.price).toBe(0.01);
    expect(pointAt({ x: 50, y: 360 })?.price).toBe(0.01);
  });

  it.each([
    ['sin velas', open([])],
    ['con el precio oculto', open([100], { visible: false })],
  ])('%s no hay dónde dibujar', (_case, { getScale, pointAt }) => {
    expect(getScale()).toBeUndefined();
    expect(pointAt({ x: 50, y: 250 })).toBeUndefined();
  });
});
