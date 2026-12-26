import { describe, expect, it } from 'vitest';
import { expectLines } from '../../../../../tests/indicators/checks.js';
import { readTaLib, type Line } from '../../../../../tests/indicators/ta-lib.js';
import { INDICATORS, calculate, type IndicatorId } from './catalog.js';
import type { IndicatorParams } from './indicator.js';

/** Valores publicados por TA-Lib 0.8.4, la definición oficial (D-40). Los guarda y los lee QA. */
const published: [IndicatorId, IndicatorParams, Record<string, Line>][] = [
  ['sma', { period: 30 }, { value: readTaLib('sma').output('outReal') }],
  ['ema', { period: 30 }, { value: readTaLib('ema').output('outReal') }],
  [
    'bollinger',
    { period: 20, multiplier: 2 },
    {
      upper: readTaLib('bbands').output('outRealUpperBand'),
      middle: readTaLib('bbands').output('outRealMiddleBand'),
      lower: readTaLib('bbands').output('outRealLowerBand'),
    },
  ],
  ['rsi', { period: 14 }, { value: readTaLib('rsi').output('outReal') }],
  [
    'macd',
    { fast: 12, slow: 26, signal: 9 },
    {
      macd: readTaLib('macd').output('outMACD'),
      signal: readTaLib('macd').output('outMACDSignal'),
      histogram: readTaLib('macd').output('outMACDHist'),
    },
  ],
  [
    'adx',
    { period: 14 },
    {
      adx: readTaLib('adx').output('outReal'),
      plusDi: readTaLib('plus_di').output('outReal'),
      minusDi: readTaLib('minus_di').output('outReal'),
    },
  ],
  [
    'squeeze',
    { period: 20, bands: 2, channel: 1.5 },
    { momentum: readTaLib('sqzmom').output('outMomentum') },
  ],
  // El volumen no se calcula: es el de cada vela.
  ['volume', {}, { value: readTaLib('sma').output('volume') }],
];

describe('valores de TA-Lib 0.8.4', () => {
  // Los archivos traen todos la misma serie de velas.
  const { candles } = readTaLib('sma');

  it.each(published)('%s %o', (id, params, expected) => {
    const points = calculate(id, params, candles);
    const lines = INDICATORS[id].lines.map((name): [string, Line] => [
      name,
      points.map((point) => point?.[name] ?? null),
    ]);
    expect(Object.keys(expected)).toEqual(INDICATORS[id].lines);
    expectLines(Object.fromEntries(lines), expected);
  });

  it('Squeeze está en compresión en las mismas velas', () => {
    const points = calculate('squeeze', {}, candles);
    // TA-Lib da un nivel: −1 sin compresión, 1 si cabe en Keltner 2 y 2 si también cabe en 1,5.
    const levels = readTaLib('sqzmom').output('outSqueeze');
    expect(points.map((point) => (point === null ? null : point.squeeze === 1))).toEqual(
      levels.map((level) => (level === null ? null : level >= 2)),
    );
  });

  it('están los de todo el catálogo', () => {
    expect(published.map(([id]) => id)).toEqual(Object.keys(INDICATORS));
  });
});
