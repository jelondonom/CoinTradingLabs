/**
 * Los indicadores de `apps/web` pasan las mismas pruebas que las fórmulas de control de QA, y se
 * comparan con ellas en lo que solo hace la web: la vela en curso y el historial recortado.
 */
import { CANDLES_MAX_LIMIT } from '@coin/shared';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  INDICATORS,
  calculate,
  type IndicatorId,
} from '../../apps/web/src/lib/indicators/catalog.js';
import {
  RUNS,
  candlesArb,
  checkAdx,
  checkBollinger,
  checkEma,
  checkMacd,
  checkRsi,
  checkSma,
  checkSqueeze,
  expectLines,
  fromCloses,
  macdArb,
  periodArb,
  squeezeArb,
  type Lines,
} from './checks.js';
import * as control from './control.js';
import { readTaLib, type Line } from './ta-lib.js';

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

const adxOf = (points: Points) => ({
  adx: lineOf(points, 'adx'),
  plusDi: lineOf(points, 'plusDi'),
  minusDi: lineOf(points, 'minusDi'),
});

const squeezeOf = (points: Points) => ({
  momentum: lineOf(points, 'momentum'),
  // La web separa "no hay compresión" (−1) de "los dos canales miden lo mismo" (0).
  on: lineOf(points, 'squeeze').map((state) => (state === -1 ? 0 : state)),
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
checkAdx('web', (candles, params) => adxOf(calculate('adx', params, candles)));
checkSqueeze('web', (candles, params) => squeezeOf(calculate('squeeze', params, candles)));

const { candles: ibm } = readTaLib('sma');
const volumes = ibm.map((candle) => candle.volume);

describe('Volumen: web', () => {
  it('es el de cada vela', () => {
    expect(lineOf(calculate('volume', {}, ibm), 'value')).toEqual(volumes);
  });
});

/** Los valores cuando faltan las primeras `cut` velas, como con el historial que da el servidor. */
function truncated(id: IndicatorId, params: Params, cut: number, candles = ibm): Points {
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
  it.each<[IndicatorId, Params]>([
    ['bollinger', { period: 20, multiplier: 2 }],
    ['rsi', { period: 14 }],
    ['macd', { fast: 12, slow: 26, signal: 9 }],
    ['adx', { period: 14 }],
    ['squeeze', { period: 20, bands: 2, channel: 1.5 }],
  ])('%s: sin parámetros es %o', (id, params) => {
    expect(calculate(id, {}, ibm)).toEqual(calculate(id, params, ibm));
  });

  it('Squeeze: 1 es compresión, −1 es que no la hay y 0 es que los dos canales miden lo mismo', () => {
    // TA-Lib da el nivel: desde 2, Bollinger cabe dentro de Keltner 1,5.
    const levels = readTaLib('sqzmom').output('outSqueeze');
    expect(lineOf(calculate('squeeze', {}, ibm), 'squeeze')).toEqual(
      levels.map((level) => (level === null ? null : level >= 2 ? 1 : -1)),
    );
    const still = fromCloses(Array.from({ length: 39 }, () => 0.1));
    expect(lineOf(calculate('squeeze', {}, still), 'squeeze').at(-1)).toBe(0);
  });

  it.each<[IndicatorId, fc.Arbitrary<Params>]>([
    ['sma', periodArb],
    ['ema', periodArb],
    ['bollinger', periodArb],
    ['rsi', periodArb],
    ['macd', macdArb],
    ['adx', periodArb],
    ['squeeze', squeezeArb],
    ['volume', fc.constant({})],
  ])('%s: la vela en curso da lo mismo que al cerrarse y no deja rastro', (id, paramsArb) => {
    fc.assert(
      fc.property(candlesArb, paramsArb, optionsArb, (candles, params, options) => {
        const live = INDICATORS[id].create(params, options);
        const history = INDICATORS[id].create(params, options);
        for (const candle of candles) {
          live.peek({
            high: candle.high * 3,
            low: candle.low / 3,
            close: candle.close * 3,
            volume: candle.volume + 9,
          });
          const current = live.peek(candle);
          expect(live.next(candle)).toEqual(current);
          expect(history.next(candle)).toEqual(current);
        }
      }),
      RUNS,
    );
  });

  it('con el historial recortado, los que no arrastran su pasado dan lo mismo que con la serie completa', () => {
    fc.assert(
      fc.property(cutArb, ({ cut, period }) => {
        /** Las líneas completas, vacías hasta que pasan `wait` velas de las que sí llegaron. */
        const after = (wait: number, whole: Lines): Lines =>
          Object.fromEntries(
            Object.entries(whole).map(([name, line]) => [
              name,
              line.map((value, i) => (i < cut + wait ? null : value)),
            ]),
          );
        expectLines(
          { sma: lineOf(truncated('sma', { period }, cut), 'value') },
          after(period - 1, control.sma(ibm, { period })),
        );
        expectLines(
          bandsOf(truncated('bollinger', { period }, cut)),
          after(period - 1, control.bollinger(ibm, { period, width: 2 })),
        );
        const squeeze = { period, bands: 2, channel: 1.5 };
        expectLines(
          squeezeOf(truncated('squeeze', squeeze, cut)),
          after(2 * period - 2, control.squeeze(ibm, squeeze)),
        );
        expectLines(
          { volume: lineOf(truncated('volume', {}, cut), 'value') },
          after(0, { volume: volumes }),
        );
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

  it('con el historial recortado, el ADX solo se ve cuando su arranque pesa menos del 0,1 %', () => {
    const { min, max } = INDICATORS.adx.params.period!;
    for (let period = min; period <= max; period += 1) {
      // Al arrancar, el precio sube y baja con la misma fuerza; después solo baja, siempre lo mismo.
      // Con toda la historia el ADX sería 100: lo que le falta es, en %, lo que aún pesa el arranque.
      const step = (2 * (period - 1)) / period;
      const closes = Array.from({ length: CANDLES_MAX_LIMIT }, (_, i) => {
        const rise = i === 0 ? 0 : period;
        const fall = i < period ? 0 : period - 1 + step * (i - period);
        return 2 * CANDLES_MAX_LIMIT + rise - fall;
      });
      const always = (value: number): Line => closes.map(() => value);
      expectShown(
        adxOf(truncated('adx', { period }, 0, fromCloses(closes))),
        { adx: always(100), plusDi: always(0), minusDi: always(100) },
        0.1,
      );
    }
  });

  it('con el historial recortado, lo que se ve de RSI, MACD y ADX es lo de la serie completa', () => {
    const caseArb = fc.record({
      cut: fc.integer({ min: 1, max: 40 }),
      period: fc.integer({ min: 2, max: 20 }),
      params: macdArb,
    });
    fc.assert(
      fc.property(caseArb, ({ cut, period, params }) => {
        // Con un margen que no se nota: el 1 % de la altura del panel. RSI y ADX van de 0 a 100.
        const rsi = lineOf(truncated('rsi', { period }, cut), 'value');
        expectShown({ rsi }, control.rsi(ibm, { period }), 1);
        expectShown(adxOf(truncated('adx', { period }, cut)), control.adx(ibm, { period }), 1);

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
