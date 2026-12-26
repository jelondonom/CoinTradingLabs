import {
  CANDLE_INTERVAL_MS,
  MARKET_SUMMARY_MAX_CLOSES,
  SYMBOLS,
  apiErrorSchema,
  marketSummaryResponseSchema,
  type Candle,
  type InstrumentSymbol,
} from '@coin/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { CandleQuery, CandleStore } from '../candles/candle-store.js';
import { MemoryCandleStore } from '../candles/memory-candle-store.js';
import { SUMMARY_CACHE_MS, registerSummaryRoute } from './summary-route.js';

const QUARTER = CANDLE_INTERVAL_MS['15m'];
/** Inicio de la vela en curso: `now` cae 5 min después. */
const current = 2_000_000 * QUARTER;
const now = current + 5 * 60_000;
/** Vela de hace 24 h: la más vieja que entra. */
const oldest = current - 96 * QUARTER;

function candle(
  openTime: number,
  values: Partial<Candle> = {},
  symbol: InstrumentSymbol = 'BTCUSD',
): Candle {
  return {
    symbol,
    interval: '15m',
    openTime,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 1,
    ...values,
  };
}

/** Almacén en memoria que cuenta las consultas y puede fallar. */
class SpyStore implements CandleStore {
  private readonly memory = new MemoryCandleStore();
  queries: CandleQuery[] = [];
  failing = false;
  addClosed = (candles: readonly Candle[]) => this.memory.addClosed(candles);
  async query(query: CandleQuery): Promise<Candle[]> {
    this.queries.push(query);
    if (this.failing) throw new Error('base caída');
    return this.memory.query(query);
  }
}

let server: FastifyInstance | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function setup(closed: Candle[] = [], live: Candle[] = []) {
  const store = new SpyStore();
  await store.addClosed(closed);
  const clock = { now };
  server = Fastify();
  registerSummaryRoute(server, {
    store,
    currentCandle: (symbol, interval) =>
      live.find((item) => item.symbol === symbol && item.interval === interval),
    now: () => clock.now,
  });
  const target = server;
  const get = async () => {
    const response = await target.inject({ method: 'GET', url: '/summary' });
    return { status: response.statusCode, body: response.json() as unknown };
  };
  const summary = async () => {
    const { status, body } = await get();
    expect(status).toBe(200);
    return marketSummaryResponseSchema.parse(body);
  };
  return { store, clock, live, get, summary };
}

describe('GET /summary', () => {
  it('resume las velas de 15 min: apertura, extremos, volumen en USD y cierres en orden', async () => {
    const { summary } = await setup(
      [
        candle(oldest, { open: 90, high: 95, low: 80, close: 92, volume: 2 }),
        candle(oldest + QUARTER, { open: 92, high: 130, low: 91, close: 120, volume: 0.5 }),
      ],
      [candle(current, { open: 120, high: 121, low: 110, close: 115, volume: 0.1 })],
    );

    expect(await summary()).toEqual({
      ts: now,
      symbols: [
        {
          symbol: 'BTCUSD',
          open24h: 90,
          high24h: 130,
          low24h: 80,
          // 2 × 92 + 0,5 × 120 + 0,1 × 115
          volumeUsd24h: 255.5,
          closes: [92, 120, 115],
        },
      ],
    });
  });

  it('solo entran las velas desde la de hace 24 h: 96 terminadas más la vela en curso', async () => {
    const before = candle(oldest - QUARTER, { open: 500, high: 600, low: 1, close: 500 });
    const closed = Array.from({ length: 96 }, (_, i) => candle(oldest + i * QUARTER));
    const { summary } = await setup([before, ...closed], [candle(current, { close: 100.5 })]);

    const [btc] = (await summary()).symbols;
    expect(btc?.closes).toHaveLength(MARKET_SUMMARY_MAX_CLOSES);
    expect(btc?.closes.at(-1)).toBe(100.5);
    expect(btc).toMatchObject({ open24h: 100, high24h: 101, low24h: 99 });
  });

  it('no repite la vela en curso si ya está guardada, y una vieja de más de 24 h no cuenta', async () => {
    const live = [
      candle(current, { close: 100.5 }),
      candle(oldest - QUARTER, { close: 100.7 }, 'ETHUSD'),
    ];
    const { summary } = await setup([candle(current - QUARTER), candle(current)], live);

    expect((await summary()).symbols).toMatchObject([{ symbol: 'BTCUSD', closes: [100, 100.5] }]);
  });

  it('un símbolo sin velas no viene; sin ninguna, la lista va vacía', async () => {
    const { summary, live, clock } = await setup();

    expect((await summary()).symbols).toEqual([]);

    live.push(candle(current, {}, 'XAUUSD'));
    clock.now += SUMMARY_CACHE_MS;
    expect((await summary()).symbols.map((item) => item.symbol)).toEqual(['XAUUSD']);
  });

  it('reusa el cálculo 10 s: las demás peticiones no consultan la base', async () => {
    const { store, clock, live, summary } = await setup([], [candle(current)]);

    const [first, second] = await Promise.all([summary(), summary()]);
    expect(store.queries).toHaveLength(SYMBOLS.length);
    expect(second).toEqual(first);

    live[0] = candle(current, { close: 100.9 });
    clock.now += SUMMARY_CACHE_MS - 1;
    expect(await summary()).toEqual(first);
    expect(store.queries).toHaveLength(SYMBOLS.length);

    clock.now += 1;
    const next = await summary();
    expect(next.ts).toBe(now + SUMMARY_CACHE_MS);
    expect(next.symbols[0]?.closes).toEqual([100.9]);
    expect(store.queries).toHaveLength(2 * SYMBOLS.length);
  });

  it('si el reloj del servidor retrocede, vuelve a calcular', async () => {
    const { clock, summary } = await setup([], [candle(current)]);
    await summary();

    clock.now -= 60_000;
    expect((await summary()).ts).toBe(now - 60_000);
  });

  it('con la base caída responde el error del contrato y reintenta pasados 10 s', async () => {
    const { store, clock, get } = await setup([], [candle(current)]);
    store.failing = true;

    const failed = await get();
    expect(failed.status).toBe(500);
    expect(apiErrorSchema.parse(failed.body).error.code).toBe('internal');
    expect((await get()).status).toBe(500);
    expect(store.queries).toHaveLength(1);

    store.failing = false;
    clock.now += SUMMARY_CACHE_MS;
    expect((await get()).status).toBe(200);
  });
});
