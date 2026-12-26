import { CANDLES_MAX_LIMIT } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { INDICATORS, calculate, type IndicatorId } from './catalog.js';
import { fromCloses, randomCandles } from './test-candles.js';

const ids = Object.keys(INDICATORS) as IndicatorId[];
const candles = randomCandles(300);

// Vale para todo el catálogo: un indicador nuevo queda probado con solo agregarlo.
describe.each(ids)('indicador %s', (id) => {
  const indicator = INDICATORS[id];

  it('da una posición por vela, vacía mientras falta historial y con las líneas que anuncia', () => {
    const points = calculate(id, {}, candles);
    expect(points).toHaveLength(candles.length);
    // Con una sola vela solo hay volumen: es el único sin parámetros. Los demás piden historial.
    expect(points[0] === null).toBe(Object.keys(indicator.params).length > 0);
    const first = points.findIndex((point) => point !== null);
    for (const point of points.slice(first)) {
      expect(Object.keys(point ?? {})).toEqual(expect.arrayContaining([...indicator.lines]));
    }
    expect(calculate(id, {}, [])).toEqual([]);
  });

  it.each([false, true])('en vivo da lo mismo que el historial (recortado: %s)', (truncated) => {
    const live = indicator.create({}, { truncated });
    const history = indicator.create({}, { truncated });
    for (const candle of candles) {
      // Precios por los que pasó la vela antes de cerrar: no pueden dejar rastro.
      live.peek({ ...candle, close: candle.high });
      live.peek({ ...candle, close: candle.low });
      const current = live.peek(candle);
      expect(live.next(candle)).toEqual(current);
      expect(history.next(candle)).toEqual(current);
    }
  });

  it('con el precio quieto nunca da NaN ni infinito', () => {
    const points = calculate(id, {}, fromCloses(Array(300).fill(1.17)));
    const values = points.flatMap((point) => Object.values(point ?? {}));
    expect(values.length).toBeGreaterThan(0);
    expect(values.every((value) => value === null || Number.isFinite(value))).toBe(true);
  });

  it('con sus parámetros al máximo todavía se ve con las velas que da el servidor', () => {
    const longest = Object.fromEntries(
      Object.entries(indicator.params).map(([name, { max }]) => [name, max]),
    );
    const calculator = indicator.create(longest, { truncated: true });
    const points = randomCandles(CANDLES_MAX_LIMIT).map((candle) => calculator.next(candle));
    expect(points.at(-1)).not.toBeNull();
  });
});

describe('parámetros', () => {
  it('toma el valor por defecto de lo que falta', () => {
    expect(calculate('bollinger', { multiplier: 2 }, candles)).toEqual(
      calculate('bollinger', { period: 20, multiplier: 2 }, candles),
    );
  });

  it.each([
    [{ period: 1 }, 'period debe ser un entero de 2 a 200 (vale 1).'],
    [{ period: 201 }, 'period debe ser un entero de 2 a 200 (vale 201).'],
    [{ period: 2.5 }, 'period debe ser un entero de 2 a 200 (vale 2.5).'],
    [{ period: NaN }, 'period debe ser un entero de 2 a 200 (vale NaN).'],
    [{ multiplier: 0 }, 'multiplier debe ser un número de 0.5 a 5 (vale 0).'],
    [{ periodo: 20 }, 'Parámetro desconocido: periodo.'],
  ])('rechaza %o', (params, message) => {
    expect(() => INDICATORS.bollinger.create(params)).toThrow(new RangeError(message));
  });
});
