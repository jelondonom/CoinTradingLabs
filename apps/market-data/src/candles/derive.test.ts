import { candleSchema, type Candle } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import {
  DERIVED_INTERVALS,
  addMinute,
  deriveFromMinutes,
  periodStart,
  startDerived,
} from './derive.js';

const minute = 60_000;
const ten = Date.UTC(2026, 11, 5, 10);

function oneMinute(openTime: number, open: number, high: number, low: number, close: number) {
  return {
    symbol: 'ETHUSD',
    interval: '1m',
    openTime,
    open,
    high,
    low,
    close,
    volume: 3,
  } satisfies Candle;
}

describe('derive', () => {
  it('los intervalos derivados son todos menos 1m', () => {
    expect(DERIVED_INTERVALS).toEqual(['5m', '15m', '1h', '4h', '1d']);
  });

  it('periodStart alinea a la época UTC', () => {
    const t = Date.UTC(2026, 11, 5, 23, 59, 59);
    expect(periodStart('5m', t)).toBe(Date.UTC(2026, 11, 5, 23, 55));
    expect(periodStart('4h', t)).toBe(Date.UTC(2026, 11, 5, 20));
    expect(periodStart('1d', t)).toBe(Date.UTC(2026, 11, 5));
  });

  it('60 minutos en desorden dan una vela de 1h exacta y con volumen 0', () => {
    const minutes = Array.from({ length: 60 }, (_, i) =>
      oneMinute(ten + i * minute, 100 + i, 110 + i, 90 - i, 101 + i),
    ).reverse();

    const [hour, ...rest] = deriveFromMinutes('1h', minutes);
    expect(rest).toEqual([]);
    expect(hour?.candle).toEqual({
      symbol: 'ETHUSD',
      interval: '1h',
      openTime: ten,
      open: 100,
      high: 169,
      low: 31,
      close: 160,
      volume: 0,
    });
    expect(candleSchema.safeParse(hour?.candle).success).toBe(true);
  });

  it('un período sin minutos no da vela: no se inventan precios (G2)', () => {
    const candles = deriveFromMinutes('5m', [
      oneMinute(ten, 100, 101, 99, 100),
      oneMinute(ten + 12 * minute, 120, 121, 119, 120),
    ]);
    expect(candles.map((d) => (d.candle.openTime - ten) / minute)).toEqual([0, 10]);
  });

  it('sumar dos veces el mismo minuto, o una versión corregida, no rompe la vela', () => {
    const first = oneMinute(ten, 100, 105, 95, 102);
    const derived = addMinute(
      startDerived('15m', first),
      oneMinute(ten + minute, 102, 103, 101, 103),
    );

    expect(addMinute(derived, first).candle).toEqual(derived.candle);
    const corrected = addMinute(derived, { ...first, open: 98 });
    expect(corrected.candle).toMatchObject({ open: 98, close: 103 });
  });
});
