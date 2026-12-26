/**
 * Los indicadores de `apps/web` pasan las mismas pruebas que las fórmulas de control de QA, y se
 * comparan con ellas en lo que solo hace la web: la vela en curso y el historial recortado.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { INDICATORS, calculate } from '../../apps/web/src/lib/indicators/catalog.js';
import { RUNS, candlesArb, checkBollinger, checkEma, checkSma, expectLines } from './checks.js';
import * as control from './control.js';
import { readTaLib, type Line, type ReferenceCandle } from './ta-lib.js';

type Id = 'sma' | 'ema' | 'bollinger';
type Points = ReturnType<typeof calculate>;

/** De un valor por vela, como los da la web, a una línea por nombre, como las compara la batería. */
const lineOf = (points: Points, name: string): Line =>
  points.map((point) => (point === null ? null : (point[name] ?? null)));

const bandsOf = (points: Points) => ({
  upper: lineOf(points, 'upper'),
  middle: lineOf(points, 'middle'),
  lower: lineOf(points, 'lower'),
});

checkSma('web', (candles, { period }) => ({
  sma: lineOf(calculate('sma', { period }, candles), 'value'),
}));
checkEma('web', (candles, { period }) => ({
  ema: lineOf(calculate('ema', { period }, candles), 'value'),
}));
checkBollinger('web', (candles, { period, width }) =>
  bandsOf(calculate('bollinger', { period, multiplier: width }, candles)),
);

const { candles: ibm, output } = readTaLib('bbands');

/** Los valores cuando faltan las primeras `cut` velas, como con el historial que da el servidor. */
function truncated(id: Id, params: Record<string, number>, cut: number): Points {
  const calculator = INDICATORS[id].create(params, { truncated: true });
  return ibm.slice(cut).map((candle) => calculator.next(candle));
}

const cutArb = fc.record({
  cut: fc.integer({ min: 1, max: 100 }),
  period: fc.integer({ min: 2, max: 20 }),
});

describe('lo que solo hace la web', () => {
  it('Bollinger sin parámetros es 20 y 2 (D-40)', () => {
    expectLines(bandsOf(calculate('bollinger', {}, ibm)), {
      upper: output('outRealUpperBand'),
      middle: output('outRealMiddleBand'),
      lower: output('outRealLowerBand'),
    });
  });

  it.each<Id>(['sma', 'ema', 'bollinger'])(
    '%s: la vela en curso da lo mismo que al cerrarse y no deja rastro',
    (id) => {
      const periodArb = fc.integer({ min: 2, max: 40 });
      fc.assert(
        fc.property(candlesArb, periodArb, (candles, period) => {
          const live = INDICATORS[id].create({ period });
          const points = candles.map((candle: ReferenceCandle) => {
            live.peek({ ...candle, close: candle.close * 3 });
            const current = live.peek(candle);
            expect(live.next(candle)).toEqual(current);
            return current;
          });
          expect(points).toEqual(calculate(id, { period }, candles));
        }),
        RUNS,
      );
    },
  );

  it('con el historial recortado, SMA y Bollinger dan lo mismo que con la serie completa', () => {
    fc.assert(
      fc.property(cutArb, ({ cut, period }) => {
        /** La línea completa, sin las velas que faltan ni las que todavía no juntan `period`. */
        const rest = (line: Line): Line =>
          line.slice(cut).map((value, i) => (i < period - 1 ? null : value));
        const sma = control.sma(ibm, { period }).sma;
        expectLines(
          { sma: lineOf(truncated('sma', { period }, cut), 'value') },
          { sma: rest(sma) },
        );
        const bands = control.bollinger(ibm, { period, width: 2 });
        expectLines(bandsOf(truncated('bollinger', { period }, cut)), {
          upper: rest(bands.upper),
          middle: rest(bands.middle),
          lower: rest(bands.lower),
        });
      }),
      RUNS,
    );
  });

  it('con el historial recortado, la EMA solo se ve cuando ya no importa dónde empezó', () => {
    fc.assert(
      fc.property(cutArb, ({ cut, period }) => {
        const shown = lineOf(truncated('ema', { period }, cut), 'value');
        const whole = control.ema(ibm, { period }).ema.slice(cut);
        const short = control.ema(ibm.slice(cut), { period }).ema;
        // Lo que se aparta al arrancar. Cuando la línea se ve, queda menos del 0,1 % de eso.
        const start = period - 1;
        const allowed = Math.abs((short[start] ?? NaN) - (whole[start] ?? NaN));
        const wrong = shown.flatMap((value, i) =>
          value === null || Math.abs(value - (whole[i] ?? NaN)) <= allowed * 0.001 + 1e-9
            ? []
            : [`vela ${i + 1}: ${value} en vez de ${whole[i]}`],
        );
        expect(wrong).toEqual([]);
        // Una vez que se ve, ya no se apaga, y llega a verse.
        const first = shown.findIndex((value) => value !== null);
        expect(first).toBeGreaterThanOrEqual(start);
        expect(shown.slice(first)).not.toContain(null);
      }),
      RUNS,
    );
  });
});
