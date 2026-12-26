import { describe, expect, it } from 'vitest';
import { INDICATORS, calculate } from './catalog.js';
import { fromCloses, fromHighLowClose, randomCandles } from './test-candles.js';

describe('ADX', () => {
  it('compara lo que subió y lo que bajó con el rango verdadero', () => {
    const candles = fromHighLowClose([
      [10, 8, 9],
      // Sube 2, con rango 3. Es el único movimiento con el que empiezan las sumas.
      [12, 9, 11],
      // Sube 1 y baja 2: cuenta solo la bajada. Sumas: sube 2/2, baja 2, rango 3/2 + 6 = 7,5.
      [13, 7, 8],
      // Abre lejos del cierre: sube 1 y el rango es 6. Sumas: sube 1,5, baja 1, rango 9,75.
      [14, 12, 13],
      // Sube 2 y baja 2: empate, no cuenta ninguno. Sumas: sube 0,75, baja 0,5, rango 10,875.
      [16, 10, 11],
    ]);
    // La fuerza de cada vela es 100/3, 20 y 20. El ADX empieza con el promedio de las dos primeras.
    expect(calculate('adx', { period: 2 }, candles)).toEqual([
      null,
      null,
      { adx: null, plusDi: expect.closeTo(40 / 3, 10), minusDi: expect.closeTo(80 / 3, 10) },
      {
        adx: expect.closeTo(80 / 3, 10),
        plusDi: expect.closeTo(200 / 13, 10),
        minusDi: expect.closeTo(400 / 39, 10),
      },
      {
        adx: expect.closeTo(70 / 3, 10),
        plusDi: expect.closeTo(200 / 29, 10),
        minusDi: expect.closeTo(400 / 87, 10),
      },
    ]);
  });

  it.each([
    ['solo sube', 0.3, { adx: 100, plusDi: 100, minusDi: 0 }],
    ['solo baja', -0.3, { adx: 100, plusDi: 0, minusDi: 100 }],
    ['no se mueve', 0, { adx: 0, plusDi: 0, minusDi: 0 }],
  ])('si el precio %s, da el valor exacto', (_name, step, point) => {
    const closes = Array.from({ length: 40 }, (_, i) => 50 + step * i);
    expect(calculate('adx', {}, fromCloses(closes)).slice(27)).toEqual(Array(13).fill(point));
  });

  it('con el historial recortado empieza cuando se borró el arranque de los dos promedios', () => {
    const calculator = INDICATORS.adx.create({}, { truncated: true });
    const points = randomCandles(300).map((candle) => calculator.next(candle));
    expect(points.findIndex((point) => point !== null)).toBe(138);
  });
});
