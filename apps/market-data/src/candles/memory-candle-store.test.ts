import { CANDLE_INTERVAL_MS, type Candle } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { MemoryCandleStore } from './memory-candle-store.js';

const minute = CANDLE_INTERVAL_MS['1m'];
const start = 30_000_000 * minute;

function candle(index: number, close = 100, symbol: Candle['symbol'] = 'BTCUSD'): Candle {
  return {
    symbol,
    interval: '1m',
    openTime: start + index * minute,
    open: 100,
    high: Math.max(100, close),
    low: Math.min(100, close),
    close,
    volume: 0,
  };
}

const openTimes = (candles: Candle[]) => candles.map((c) => (c.openTime - start) / minute);

describe('MemoryCandleStore', () => {
  it('devuelve las velas del rango, ambos extremos incluidos, en orden ascendente', async () => {
    const store = new MemoryCandleStore();
    await store.addClosed([0, 1, 2, 3, 4].map((i) => candle(i)));

    const result = await store.query({
      symbol: 'BTCUSD',
      interval: '1m',
      from: start + minute,
      to: start + 3 * minute,
      limit: 500,
    });
    expect(openTimes(result)).toEqual([1, 2, 3]);
  });

  it('con limit devuelve las últimas velas del rango', async () => {
    const store = new MemoryCandleStore();
    await store.addClosed([0, 1, 2, 3, 4].map((i) => candle(i)));

    const result = await store.query({ symbol: 'BTCUSD', interval: '1m', limit: 2 });
    expect(openTimes(result)).toEqual([3, 4]);
  });

  it('una vela con el mismo openTime reemplaza a la anterior y una vieja entra en orden', async () => {
    const store = new MemoryCandleStore();
    await store.addClosed([candle(0), candle(2)]);
    await store.addClosed([candle(2, 120), candle(1)]);

    const result = await store.query({ symbol: 'BTCUSD', interval: '1m', limit: 500 });
    expect(openTimes(result)).toEqual([0, 1, 2]);
    expect(result[2]?.close).toBe(120);
  });

  it('separa símbolos e intervalos', async () => {
    const store = new MemoryCandleStore();
    await store.addClosed([candle(0), candle(0, 100, 'ETHUSD')]);

    expect(await store.query({ symbol: 'ETHUSD', interval: '1m', limit: 500 })).toHaveLength(1);
    expect(await store.query({ symbol: 'BTCUSD', interval: '5m', limit: 500 })).toEqual([]);
  });

  it('respeta el tope por símbolo e intervalo y borra las más viejas', async () => {
    const store = new MemoryCandleStore(3);
    await store.addClosed([0, 1, 2, 3, 4].map((i) => candle(i)));

    const result = await store.query({ symbol: 'BTCUSD', interval: '1m', limit: 500 });
    expect(openTimes(result)).toEqual([2, 3, 4]);
  });
});
