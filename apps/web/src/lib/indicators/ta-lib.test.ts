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

  it('están los de todo el catálogo', () => {
    expect(published.map(([id]) => id)).toEqual(Object.keys(INDICATORS));
  });
});
