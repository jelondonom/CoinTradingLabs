import { CANDLE_INTERVAL_MS, type Candle } from '@coin/shared';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgCandleStore } from '../candles/pg-candle-store.js';
import { createPool } from '../db/pool.js';
import { prepareTestDatabase } from '../testing/test-database.js';
import { repairCandles } from './candle-repair.js';

/** La reparación contra Postgres real, con las migraciones del Backend. */
const databaseUrl = await prepareTestDatabase('coin_md_test_repair');

const INSERT_INSTRUMENT = `
INSERT INTO instruments (symbol, name, asset_class, price_precision, quantity_precision, min_quantity)
VALUES ('BTCUSD', 'Bitcoin', 'crypto', 2, 5, 0.00001)
ON CONFLICT (symbol) DO NOTHING`;

const DAY = Date.UTC(2027, 0, 15);
const at = (i: number) => DAY + i * CANDLE_INTERVAL_MS['1m'];

const candle = (openTime: number, overrides: Partial<Candle> = {}): Candle => ({
  symbol: 'BTCUSD',
  interval: '1m',
  openTime,
  open: 60_000.12,
  high: 60_100.5,
  low: 59_900.01,
  close: 60_050.99,
  volume: 0,
  ...overrides,
});

describe.skipIf(!databaseUrl)('repairCandles contra Postgres', () => {
  let pool: pg.Pool;
  const silent = { error: () => {}, warn: () => {}, info: () => {} };

  beforeAll(async () => {
    pool = createPool(databaseUrl as string, { error: () => {} });
    await pool.query(INSERT_INSTRUMENT);
  });
  afterAll(async () => {
    await pool?.end();
  });

  it('cambia solo el volumen de las que están en 0, agrega las que faltan y se puede repetir', async () => {
    const store = new PgCandleStore({ db: pool, logger: silent });
    const liveOhlc = candle(at(0));
    const withVolume = candle(at(2), { volume: 5 });
    await store.addClosed([liveOhlc, withVolume]);
    await store.close();

    const binance = [0, 1, 2, 3].map((i) =>
      candle(at(i), { open: 1, high: 4, low: 1, close: 2, volume: 0.12345678 + i }),
    );
    const client = {
      fetch: async ({ startTime }: { startTime?: number }) => ({
        closed: binance.filter((kline) => kline.openTime >= startTime!),
        rejected: 0,
      }),
    };
    const run = () =>
      repairCandles({
        db: pool,
        client,
        symbols: ['BTCUSD'],
        intervals: ['1m'],
        now: () => at(4) + 30_000,
      });

    const report = await run();

    expect(report).toMatchObject({ unavailable: 0, failed: 0 });
    expect(report.added['1m']).toBe(2);
    expect(report.fixed['1m']).toBe(1);
    const saved = await new PgCandleStore({ db: pool, logger: silent }).query({
      symbol: 'BTCUSD',
      interval: '1m',
      limit: 10,
    });
    expect(saved).toEqual([
      { ...liveOhlc, volume: 0.12345678 },
      binance[1],
      withVolume,
      binance[3],
    ]);

    const again = await run();
    expect(again.added['1m']).toBe(0);
    expect(again.fixed['1m']).toBe(0);
  });
});
