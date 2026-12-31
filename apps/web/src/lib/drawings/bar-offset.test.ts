import { describe, expect, it } from 'vitest';
import { barOffset, timeOfBar } from './bar-offset.js';

const HOUR = 3_600_000;
const at = (time: string) => Date.parse(`2026-12-31T${time}Z`);
const barsAt = (...times: string[]) => times.map((time) => ({ openTime: at(time) }));

const hours = barsAt('08:00', '09:00', '10:00', '11:00');
/** Faltan velas después de la primera y antes de la última. */
const withGaps = barsAt('08:00', '10:00', '11:00', '14:00');

describe('en qué vela cae una hora', () => {
  it.each([
    ['11:00', 0],
    ['10:00', -1],
    ['08:00', -3],
  ])('las %s, que es cuando abre una', (time, offset) => {
    expect(barOffset(hours, HOUR, at(time))).toBe(offset);
  });

  it.each([
    ['11:59', 0],
    ['09:37', -2],
    ['08:01', -3],
  ])('las %s, marcadas en 1m: en la vela de 1h que las contiene', (time, offset) => {
    expect(barOffset(hours, HOUR, at(time))).toBe(offset);
  });

  it.each([
    ['12:00', 1],
    ['14:20', 3],
    ['07:59', -4],
    ['05:00', -6],
  ])('las %s, donde no hay velas: donde iría', (time, offset) => {
    expect(barOffset(hours, HOUR, at(time))).toBe(offset);
  });

  it('en un hueco, en la vela de antes: la gráfica no le deja espacio', () => {
    const offsets = ['08:00', '09:30', '10:00', '11:00', '13:30', '14:00'].map((time) =>
      barOffset(withGaps, HOUR, at(time)),
    );
    expect(offsets).toEqual([-3, -3, -2, -1, -1, 0]);
  });

  it('no cambia al olvidar las velas más viejas', () => {
    for (let time = at('04:00'); time < at('16:00'); time += HOUR / 4) {
      expect(barOffset(hours.slice(2), HOUR, time)).toBe(barOffset(hours, HOUR, time));
    }
  });
});

describe('a qué hora abre una vela', () => {
  it.each([
    [0, '11:00'],
    [-3, '08:00'],
    [2, '13:00'],
    [-5, '06:00'],
  ])('la que está a %i de la última', (offset, time) => {
    expect(timeOfBar(hours, HOUR, offset)).toBe(at(time));
  });

  it('con huecos, la hora de cada vela que hay', () => {
    const times = [-4, -3, -2, -1, 0, 1].map((offset) => timeOfBar(withGaps, HOUR, offset));
    expect(times).toEqual(['07:00', '08:00', '10:00', '11:00', '14:00', '15:00'].map(at));
  });

  it.each([
    ['varias velas', hours],
    ['huecos', withGaps],
    ['una sola vela', barsAt('11:00')],
  ])('con %s, cada hora vuelve a su misma vela', (_case, bars) => {
    for (let offset = -8; offset <= 8; offset++) {
      expect(barOffset(bars, HOUR, timeOfBar(bars, HOUR, offset))).toBe(offset);
    }
  });
});
