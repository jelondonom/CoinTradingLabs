/**
 * Los indicadores de `apps/web` pasan las mismas pruebas que las fórmulas de control de QA, y se
 * comparan con ellas en lo que solo hace la web: la vela en curso y el historial recortado.
 */
import { CANDLES_MAX_LIMIT } from '@coin/shared';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { INDICATORS, calculate } from '../../apps/web/src/lib/indicators/catalog.js';
import {
  RUNS,
  candlesArb,
  checkBollinger,
  checkEma,
  checkMacd,
  checkRsi,
  checkSma,
  expectLines,
  fromCloses,
  macdArb,
  periodArb,
  type Lines,
} from './checks.js';
import * as control from './control.js';
import { readTaLib, type Line } from './ta-lib.js';

type Id = 'sma' | 'ema' | 'bollinger' | 'rsi' | 'macd';
type Params = Record<string, number>;
type Points = ReturnType<typeof calculate>;

/** De un valor por vela, como los da la web, a una línea por nombre, como las compara la batería. */
const lineOf = (points: Points, name: string): Line =>
  points.map((point) => (point === null ? null : (point[name] ?? null)));

const bandsOf = (points: Points) => ({
  upper: lineOf(points, 'upper'),
  middle: lineOf(points, 'middle'),
  lower: lineOf(points, 'lower'),
});

const macdOf = (points: Points) => ({
  macd: lineOf(points, 'macd'),
  signal: lineOf(points, 'signal'),
  histogram: lineOf(points, 'histogram'),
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
checkRsi('web', (candles, { period }) => ({
  rsi: lineOf(calculate('rsi', { period }, candles), 'value'),
}));
checkMacd('web', (candles, params) => macdOf(calculate('macd', params, candles)));

const { candles: ibm } = readTaLib('sma');

/** Los valores cuando faltan las primeras `cut` velas, como con el historial que da el servidor. */
function truncated(id: Id, params: Params, cut: number, candles = ibm): Points {
  const calculator = INDICATORS[id].create(params, { truncated: true });
  return candles.map((candle, i) => (i < cut ? null : calculator.next(candle)));
}

/** Cada línea llega a verse, y desde ahí es la de `whole`, con `margin` de diferencia. */
function expectShown(lines: Lines, whole: Lines, margin: number): void {
  const visible = Object.entries(whole).map(([name, line]): [string, Line] => {
    const first = (lines[name] ?? []).findIndex((value) => value !== null);
    expect(first, `${name}: primera vela que se ve`).toBeGreaterThan(0);
    return [name, line.map((value, i) => (i < first ? null : value))];
  });
  expectLines(lines, Object.fromEntries(visible), margin);
}

const cutArb = fc.record({
  cut: fc.integer({ min: 1, max: 100 }),
  period: fc.integer({ min: 2, max: 20 }),
});
const optionsArb = fc.record({ truncated: fc.boolean() });

describe('lo que solo hace la web', () => {
  it.each<[Id, Params]>([
    ['bollinger', { period: 20, multiplier: 2 }],
    ['rsi', { period: 14 }],
    ['macd', { fast: 12, slow: 26, signal: 9 }],
  ])('%s: sin parámetros es %o', (id, params) => {
    expect(calculate(id, {}, ibm)).toEqual(calculate(id, params, ibm));
  });

  it.each<[Id, fc.Arbitrary<Params>]>([
    ['sma', periodArb],
    ['ema', periodArb],
    ['bollinger', periodArb],
    ['rsi', periodArb],
    ['macd', macdArb],
  ])('%s: la vela en curso da lo mismo que al cerrarse y no deja rastro', (id, paramsArb) => {
    fc.assert(
      fc.property(candlesArb, paramsArb, optionsArb, (candles, params, options) => {
        const live = INDICATORS[id].create(params, options);
        const history = INDICATORS[id].create(params, options);
        for (const candle of candles) {
          live.peek({ ...candle, close: candle.close * 3 });
          const current = live.peek(candle);
          expect(live.next(candle)).toEqual(current);
          expect(history.next(candle)).toEqual(current);
        }
      }),
      RUNS,
    );
  });

  it('con el historial recortado, SMA y Bollinger dan lo mismo que con la serie completa', () => {
    fc.assert(
      fc.property(cutArb, ({ cut, period }) => {
        /** La línea completa, sin las velas que faltan ni las que todavía no juntan `period`. */
        const rest = (line: Line): Line =>
          line.map((value, i) => (i < cut + period - 1 ? null : value));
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
        const whole = control.ema(ibm, { period });
        const short = control.ema(ibm.slice(cut), { period });
        // Lo que se aparta al arrancar. Cuando la línea se ve, queda menos del 0,1 % de eso.
        const start = period - 1;
        const gap = Math.abs((short.ema[start] ?? NaN) - (whole.ema[cut + start] ?? NaN));
        const shown = { ema: lineOf(truncated('ema', { period }, cut), 'value') };
        expectShown(shown, whole, gap * 0.001 + 1e-9);
      }),
      RUNS,
    );
  });

  it('con el historial recortado, el RSI solo se ve cuando su arranque pesa menos del 0,1 %', () => {
    const { min, max } = INDICATORS.rsi.params.period!;
    for (let period = min; period <= max; period += 1) {
      // Al arrancar, el precio solo sube; después solo baja. Con toda la historia el RSI sería 0: lo
      // que pase de ahí es, en %, lo que todavía pesa el arranque.
      const closes = Array.from(
        { length: CANDLES_MAX_LIMIT },
        (_, i) => CANDLES_MAX_LIMIT + Math.min(i, 2 * period - i),
      );
      const shown = lineOf(truncated('rsi', { period }, 0, fromCloses(closes)), 'value');
      expectShown({ rsi: shown }, { rsi: closes.map(() => 0) }, 0.1);
    }
  });

  it('con el historial recortado, el MACD solo se ve cuando su arranque pesa menos del 0,1 %', () => {
    const { fast, slow, signal } = INDICATORS.macd.params;
    const paramsArb = fc.record({
      fast: fc.integer(fast),
      slow: fc.integer(slow),
      signal: fc.integer(signal),
    });
    fc.assert(
      fc.property(paramsArb, (params) => {
        // Al arrancar, el precio está 1 más arriba; después se queda quieto. Con toda la historia
        // las tres líneas serían 0: lo que pase de ahí es lo que todavía queda de ese 1.
        const seed = Math.max(params.fast, params.slow);
        const closes = Array.from({ length: CANDLES_MAX_LIMIT }, (_, i) => (i < seed ? 101 : 100));
        const still = closes.map(() => 0);
        expectShown(
          macdOf(truncated('macd', params, 0, fromCloses(closes))),
          { macd: still, signal: still, histogram: still },
          0.001,
        );
      }),
      RUNS,
    );
  });

  it('con el historial recortado, lo que se ve del RSI y del MACD es lo de la serie completa', () => {
    const caseArb = fc.record({
      cut: fc.integer({ min: 1, max: 40 }),
      period: fc.integer({ min: 2, max: 20 }),
      params: macdArb,
    });
    fc.assert(
      fc.property(caseArb, ({ cut, period, params }) => {
        // Con un margen que no se nota: el 1 % de la altura del panel. El RSI va de 0 a 100.
        const rsi = lineOf(truncated('rsi', { period }, cut), 'value');
        expectShown({ rsi }, control.rsi(ibm, { period }), 1);

        const whole = control.macd(ibm, params);
        const values = Object.values(whole)
          .flat()
          .filter((value) => value !== null);
        const height = Math.max(...values) - Math.min(...values);
        expectShown(macdOf(truncated('macd', params, cut)), whole, height * 0.01);
      }),
      RUNS,
    );
  });
});
