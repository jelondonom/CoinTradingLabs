import {
  CANDLES_DEFAULT_LIMIT,
  CANDLE_INTERVAL_MS,
  apiErrorSchema,
  candlesResponseSchema,
  type Candle,
} from '@coin/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { CandleStore } from '../candles/candle-store.js';
import { MemoryCandleStore } from '../candles/memory-candle-store.js';
import { registerCandlesRoute } from './candles-route.js';

const minute = CANDLE_INTERVAL_MS['1m'];
const start = 30_000_000 * minute;

function candle(index: number, close = 100): Candle {
  return {
    symbol: 'BTCUSD',
    interval: '1m',
    openTime: start + index * minute,
    open: 100,
    high: Math.max(100, close),
    low: Math.min(100, close),
    close,
    volume: 0,
  };
}

let server: FastifyInstance | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function setup(
  closed: Candle[],
  current?: Candle,
  store: CandleStore = new MemoryCandleStore(),
) {
  await store.addClosed(closed);
  server = Fastify();
  registerCandlesRoute(server, {
    store,
    currentCandle: (symbol, interval) =>
      current && current.symbol === symbol && current.interval === interval ? current : undefined,
  });
  const target = server;
  return async (query: string) => {
    const response = await target.inject({ method: 'GET', url: `/candles?${query}` });
    return { status: response.statusCode, body: response.json() as unknown };
  };
}

const openTimes = (body: unknown) =>
  candlesResponseSchema.parse(body).candles.map((c) => (c.openTime - start) / minute);

describe('GET /candles', () => {
  it('devuelve las velas del rango según el contrato, en orden ascendente', async () => {
    const get = await setup([0, 1, 2, 3].map((i) => candle(i)));

    const { status, body } = await get(
      `symbol=BTCUSD&interval=1m&from=${start + minute}&to=${start + 2 * minute}`,
    );
    expect(status).toBe(200);
    expect(candlesResponseSchema.parse(body)).toMatchObject({ symbol: 'BTCUSD', interval: '1m' });
    expect(openTimes(body)).toEqual([1, 2]);
  });

  it('sin from ni to devuelve todas, hasta el límite por defecto', async () => {
    const closed = Array.from({ length: CANDLES_DEFAULT_LIMIT + 5 }, (_, i) => candle(i));
    const get = await setup(closed);

    const { status, body } = await get('symbol=BTCUSD&interval=1m');
    expect(status).toBe(200);
    const times = openTimes(body);
    expect(times).toHaveLength(CANDLES_DEFAULT_LIMIT);
    expect(times.at(-1)).toBe(CANDLES_DEFAULT_LIMIT + 4);
  });

  it('un limit vacío usa el valor por defecto y un limit dado devuelve las últimas', async () => {
    const get = await setup([0, 1, 2, 3].map((i) => candle(i)));

    expect(openTimes((await get('symbol=BTCUSD&interval=1m&limit=')).body)).toEqual([0, 1, 2, 3]);
    expect(openTimes((await get('symbol=BTCUSD&interval=1m&limit=2')).body)).toEqual([2, 3]);
  });

  it.each([
    ['from mayor que to', `symbol=BTCUSD&interval=1m&from=${start + minute}&to=${start}`],
    ['símbolo fuera del catálogo', 'symbol=JPM&interval=1m'],
    ['intervalo inválido', 'symbol=BTCUSD&interval=2m'],
    ['limit mayor que 1000', 'symbol=BTCUSD&interval=1m&limit=1001'],
    ['sin símbolo', 'interval=1m'],
  ])('%s responde 400 validation_error', async (_, query) => {
    const get = await setup([]);

    const { status, body } = await get(query);
    expect(status).toBe(400);
    expect(apiErrorSchema.parse(body).error.code).toBe('validation_error');
  });

  it('la vela en curso va al final, sin repetir una guardada con su openTime', async () => {
    const get = await setup([candle(0), candle(1), candle(2)], candle(2, 130));

    const { body } = await get('symbol=BTCUSD&interval=1m');
    const parsed = candlesResponseSchema.parse(body);
    expect(openTimes(body)).toEqual([0, 1, 2]);
    expect(parsed.candles.at(-1)?.close).toBe(130);
  });

  it('la vela en curso respeta el rango y el limit', async () => {
    const get = await setup([candle(0), candle(1)], candle(2));

    expect(openTimes((await get(`symbol=BTCUSD&interval=1m&to=${start + minute}`)).body)).toEqual([
      0, 1,
    ]);
    expect(openTimes((await get('symbol=BTCUSD&interval=1m&limit=2')).body)).toEqual([1, 2]);
  });

  it('un símbolo sin velas devuelve una lista vacía', async () => {
    const get = await setup([]);

    const { status, body } = await get('symbol=ETHUSD&interval=1d');
    expect(status).toBe(200);
    expect(candlesResponseSchema.parse(body)).toEqual({
      symbol: 'ETHUSD',
      interval: '1d',
      candles: [],
    });
  });

  it('si el almacén falla (base caída) responde 500 `internal` según el contrato', async () => {
    const failing: CandleStore = {
      addClosed: async () => undefined,
      query: async () => {
        throw new Error('connect ECONNREFUSED');
      },
    };
    const get = await setup([], undefined, failing);
    const response = await get('symbol=BTCUSD&interval=1m');
    expect(response.status).toBe(500);
    expect(apiErrorSchema.parse(response.body).error.code).toBe('internal');
  });
});
