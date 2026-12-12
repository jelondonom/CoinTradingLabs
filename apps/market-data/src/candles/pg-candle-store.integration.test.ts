import { CANDLE_INTERVAL_MS, type Candle } from '@coin/shared';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool } from '../db/pool.js';
import { prepareTestDatabase } from '../testing/test-database.js';
import { PgCandleStore } from './pg-candle-store.js';

/** Tabla `candles` (D-18) contra Postgres real, con las migraciones del Backend en orden. */
const databaseUrl = await prepareTestDatabase('coin_md_test_candles');

/** Mismo SQL que `apps/api/prisma/README.md` ("Tests de base de market-data"). ETHUSD no se carga. */
const INSERT_INSTRUMENT = `
INSERT INTO instruments (symbol, name, asset_class, price_precision, quantity_precision, min_quantity)
VALUES ('BTCUSD', 'Bitcoin', 'crypto', 2, 5, 0.00001)
ON CONFLICT (symbol) DO NOTHING`;

/** 2027-01-15 00:00 UTC: inicio de una vela en los seis intervalos. */
const DAY = Date.UTC(2027, 0, 15);
const minute = CANDLE_INTERVAL_MS['1m'];

function candle(openTime: number, overrides: Partial<Candle> = {}): Candle {
  return {
    symbol: 'BTCUSD',
    interval: '1m',
    openTime,
    open: 60_000.12,
    high: 60_100.5,
    low: 59_900.01,
    close: 60_050.99,
    volume: 0,
    ...overrides,
  };
}

describe.skipIf(!databaseUrl)('PgCandleStore contra Postgres (paso 4b)', () => {
  let pool: pg.Pool;
  const logs: Array<{ level: string; message: string; details: object }> = [];
  const newStore = () =>
    new PgCandleStore({
      db: pool,
      logger: {
        error: (details, message) => logs.push({ level: 'error', message, details }),
        warn: (details, message) => logs.push({ level: 'warn', message, details }),
        info: (details, message) => logs.push({ level: 'info', message, details }),
      },
    });

  beforeAll(async () => {
    pool = createPool(databaseUrl as string, { error: () => {} });
    await pool.query(INSERT_INSTRUMENT);
  });
  afterAll(async () => {
    await pool?.end();
  });

  it('guarda un lote y otro almacén (un reinicio) lo lee igual, con los precios exactos', async () => {
    const candles = [0, 1, 2].map((i) =>
      candle(DAY + i * minute, { close: 60_050.12345678 + i, high: 60_100.5 + i }),
    );
    const store = newStore();
    await store.addClosed(candles);
    await store.close();

    const restarted = newStore();
    expect(await restarted.query({ symbol: 'BTCUSD', interval: '1m', limit: 1000 })).toEqual(
      candles,
    );
  });

  it('el upsert pisa la vela del hueco con la versión nueva, solo en OHLCV', async () => {
    const store = newStore();
    await store.addClosed([candle(DAY, { close: 60_000.5, volume: 0 })]);
    await store.idle();
    await store.addClosed([candle(DAY, { close: 60_090.25, volume: 12.5 })]);
    await store.idle();
    const [row] = await store.query({
      symbol: 'BTCUSD',
      interval: '1m',
      from: DAY,
      to: DAY,
      limit: 10,
    });
    expect(row).toMatchObject({ openTime: DAY, close: 60_090.25, volume: 12.5 });
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM candles WHERE symbol = 'BTCUSD' AND interval = '1m' AND open_time = $1`,
      [new Date(DAY)],
    );
    expect(rows[0].n).toBe(1);
  });

  it('una vela repetida en el mismo pedido no rompe el lote: queda la última', async () => {
    const store = newStore();
    const openTime = DAY + 10 * minute;
    await store.addClosed([
      candle(openTime, { close: 60_001 }),
      candle(openTime, { close: 60_002 }),
    ]);
    await store.close();
    const [row] = await newStore().query({
      symbol: 'BTCUSD',
      interval: '1m',
      from: openTime,
      to: openTime,
      limit: 1,
    });
    expect(row?.close).toBe(60_002);
    expect(logs.filter((l) => l.level === 'error')).toEqual([]);
  });

  it('lee el rango y las últimas `limit`, en orden ascendente', async () => {
    const store = newStore();
    const base = DAY + 100 * minute;
    await store.addClosed(Array.from({ length: 6 }, (_, i) => candle(base + i * minute)));
    await store.close();
    const result = await newStore().query({
      symbol: 'BTCUSD',
      interval: '1m',
      from: base + minute,
      to: base + 4 * minute,
      limit: 2,
    });
    expect(result.map((c) => c.openTime)).toEqual([base + 3 * minute, base + 4 * minute]);
  });

  it('una vela que viola una regla CHECK o la llave foránea se registra y las demás se guardan', async () => {
    logs.length = 0;
    const store = newStore();
    const base = DAY + 200 * minute;
    const misaligned = candle(base + 1, { interval: '1m' });
    const highBelowClose = candle(base + minute, { high: 59_000 });
    const unknownSymbol = candle(base + 2 * minute, { symbol: 'ETHUSD' });
    const good = candle(base + 3 * minute);
    await store.addClosed([misaligned, highBelowClose, unknownSymbol, good]);
    await store.close();

    const rejected = logs.filter((l) => l.message.startsWith('vela rechazada'));
    expect(rejected.map((l) => (l.details as { candle: Candle }).candle)).toEqual([
      misaligned,
      highBelowClose,
    ]);
    // Llave foránea: un solo registro por símbolo, con cuántas velas se descartaron.
    expect(
      logs.filter((l) => l.message.startsWith('símbolo sin fila')).map((l) => l.details),
    ).toEqual([{ symbol: 'ETHUSD', dropped: 1 }]);
    const saved = await newStore().query({
      symbol: 'BTCUSD',
      interval: '1m',
      from: base,
      to: base + 3 * minute,
      limit: 10,
    });
    expect(saved.map((c) => c.openTime)).toEqual([good.openTime]);
  });
});
